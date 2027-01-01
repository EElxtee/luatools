/* LuaTools overlay for the Steam client.
 * Injected into every Steam CEF page; keep it defensive, every selector
 * optional, and never throw on a page journey.
 */
(function () {
  var VERSION = "2.5";
  if (window.__luatoolsOverlay && window.__luatoolsOverlay.version === VERSION) return;
  window.__luatoolsOverlay = { version: VERSION };

  var API = "http://127.0.0.1:6767";
  var BAR_ID = "luatools-bar";
  var T = {
    it: {
      restart: "Riavvia Steam",
      add: "Aggiungi tramite LuaTools",
      adding: "Aggiungo…",
      added: "Aggiunto via LUA",
      fail: "Non riuscito",
      offline: "LuaTools non raggiungibile",
      removal: "Rimuovi da LuaTools",
      removing: "Rimuovo…",
      removed: "Rimosso dalla libreria",
      sure: "Sicuro?",
      restarting: "Riavvio Steam…",
    },
    en: {
      restart: "Restart Steam",
      add: "Add via LuaTools",
      adding: "Adding…",
      added: "Added via LUA",
      fail: "Failed",
      offline: "LuaTools unreachable",
      removal: "Remove from LuaTools",
      removing: "Removing…",
      removed: "Removed from the library",
      sure: "Sure?",
      restarting: "Restarting Steam…",
    },
  };
  var lang =
    (navigator.language || "en").toLowerCase().indexOf("it") === 0 ? "it" : "en";
  var L = T[lang];

  // ---------------------------------------------------------------- bridge --
  // Millennium exposes a server-side relay; a direct loopback fetch is the
  // path for the loader that injects without Millennium. Both return JSON.
  //
  // Store and community pages ship a CSP whose connect-src blocks 127.0.0.1,
  // so those pages hand the call to the app on a DOM attribute and read the
  // answer from another one. The app routes it exactly like the HTTP server.
  var RELAY = /(^|\.)(steampowered|steamcommunity)\.com$/i.test(location.hostname);
  var ROUTES = {
    HasLuaToolsForApp: ["GET", "/has/"],
    StartLuaToolsAdd: ["POST", "/add/"],
    GetLuaToolsAddStatus: ["GET", "/add-status/"],
    CancelAddViaLuaTools: ["POST", "/cancel/"],
    DeleteLuaToolsForApp: ["POST", "/remove/"],
    RestartSteam: ["POST", "/restart-steam"],
    CheckApisForApp: ["POST", "/check-sources/"],
    CurrentApp: ["GET", "/current-app"],
    AppSize: ["GET", "/size/"],
  };

  var relaySeq = 0;
  var relayPending = new Map();
  // Counters the desk can read from the page when something upstream stalls.
  var relayStats = (window.__luatoolsRelay = { sent: 0, answered: 0, timedOut: 0 });

  function relay(method, path) {
    return new Promise(function (resolve) {
      var id = (++relaySeq).toString(36) + "-" + Date.now().toString(36);
      relayPending.set(id, resolve);
      relayStats.sent++;
      var root = document.documentElement;
      var queue = [];
      try {
        queue = JSON.parse(root.dataset.luatoolsIn || "[]");
      } catch (e) {
        queue = [];
      }
      queue.push({ id: id, method: method, path: path });
      root.dataset.luatoolsIn = JSON.stringify(queue);
      setTimeout(function () {
        if (relayPending.delete(id)) {
          relayStats.timedOut++;
          resolve(null);
        }
      }, 4000);
    });
  }

  function drainRelay() {
    var root = document.documentElement;
    var raw = root.dataset.luatoolsOut;
    if (!raw) return;
    root.dataset.luatoolsOut = "";
    var list = [];
    try {
      list = JSON.parse(raw);
    } catch (e) {
      return;
    }
    list.forEach(function (item) {
      var done = relayPending.get(item.id);
      if (done) {
        relayPending.delete(item.id);
        relayStats.answered++;
        done(parse(item.body));
      }
    });
  }

  // Polled, not observed: Steam's store page replaces large parts of the DOM
  // while it hydrates, and a MutationObserver on the root can stop delivering.
  setInterval(drainRelay, 150);

  function rpc(method, args) {
    var payload = args || [];
    var route = ROUTES[method];
    if (!route) return Promise.resolve(null);
    var path = route[1] + (route[1].endsWith("/") ? payload[0] : "");
    if (RELAY) return relay(route[0], path);
    return fetch(API + path, { method: route[0] })
      .then(function (r) {
        return r.text();
      })
      .then(parse)
      .catch(function () {
        return null;
      });
  }

  function parse(value) {
    if (!value) return null;
    if (typeof value === "object") return value;
    try {
      return JSON.parse(value);
    } catch (e) {
      return null;
    }
  }

  // ------------------------------------------------------------- app sizes --
  // Steam's new library asks SteamClient.Apps for app details, and for a
  // Lua-added app the engine reports lDiskSpaceRequiredBytes 0. Steam's own
  // "Spazio richiesto" stat then renders nothing. Fill the field on the
  // details object before the store keeps it, so the native stat appears and
  // every other reader of the details gets the real size.
  function installSizeHook() {
    var apps = window.SteamClient && window.SteamClient.Apps;
    if (!apps || typeof apps.RegisterForAppDetails !== "function") return;
    if (apps.RegisterForAppDetails.__luatoolsSizeHook) return;
    var prev = apps.RegisterForAppDetails;
    var cache = {};
    var wrapped = function (appid, cb) {
      var id = Number(appid) || appid;
      var fetched = false;
      var apply = function (details) {
        if (!details || details.bHasAnyLocalContent) return;
        if (details.lDiskSpaceRequiredBytes > 0) return;
        var size = cache[id] || 0;
        if (size > 0) {
          try {
            details.lDiskSpaceRequiredBytes = size;
          } catch (e) {
            /* details frozen by the client */
          }
        }
      };
      var listener = function (details) {
        apply(details);
        var result = cb(details);
        // Details already carry a real size (store/native app) or the app is
        // installed: never touch those.
        if (
          details &&
          !details.bHasAnyLocalContent &&
          !details.lDiskSpaceRequiredBytes &&
          !fetched
        ) {
          fetched = true;
          rpc("AppSize", [id]).then(function (res) {
            var size =
              res && String(res.appid) === String(id) ? Number(res.size) || 0 : 0;
            cache[id] = size;
            if (
              size > 0 &&
              !details.bHasAnyLocalContent &&
              !details.lDiskSpaceRequiredBytes
            ) {
              try {
                details.lDiskSpaceRequiredBytes = size;
                // Re-deliver the patched details so the store notifies the
                // mounted app page and Steam renders the native stat row.
                cb(details);
              } catch (e) {
                /* app page unregistered while the size was in flight */
              }
            }
          });
        }
        return result;
      };
      return prev.call(this, appid, listener);
    };
    wrapped.__luatoolsSizeHook = true;
    apps.RegisterForAppDetails = wrapped;
  }
  installSizeHook();

  // ---------------------------------------------------------------- appids --
  var remoteAppid = null;

  function fiberAppid(node) {
    if (!node) return null;
    var fiber = null;
    for (var i = 0; i < Object.keys(node).length; i++) {
      var key = Object.keys(node)[i];
      if (key.indexOf("__reactFiber") === 0) {
        fiber = node[key];
        break;
      }
    }
    var cur = fiber;
    for (var depth = 0; depth < 14 && cur; depth++) {
      try {
        var props = cur.memoizedProps;
        if (props) {
          if (props.appid && /^\d+$/.test(String(props.appid))) return String(props.appid);
          if (props.details && props.details.unAppID && /^\d+$/.test(String(props.details.unAppID))) {
            return String(props.details.unAppID);
          }
          if (props.overview && props.overview.appid && /^\d+$/.test(String(props.overview.appid))) {
            return String(props.overview.appid);
          }
        }
      } catch (e) {
        /* fiber not readable */
      }
      cur = cur.return;
    }
    return null;
  }

  // Only the store's /app/<id> page gets the add bar.
  function storeAppid() {
    if (!/(^|\.)steampowered\.com$/i.test(location.hostname)) return null;
    var match = String(location.pathname || "/").match(/^\/app\/(\d+)(?:\/|$)/);
    return match ? match[1] : null;
  }

  function isShell() {
    return /(^|\.)steamloopback\.host$/i.test(location.hostname);
  }

  // -------------------------------------------------------------- has cache --
  var hasCache = new Map();
  var hasPending = new Set();

  function cachedHas(appid) {
    var entry = hasCache.get(String(appid));
    return entry ? entry.value : null;
  }

  function rememberHas(appid, value) {
    var id = String(appid);
    hasCache.set(id, { value: value, at: Date.now() });
  }

  function requestHas(appid, ttl) {
    var id = String(appid);
    if (!id || hasPending.has(id)) return;
    var entry = hasCache.get(id);
    var now = Date.now();
    if (entry && now - entry.at < (ttl || 15000)) return;
    hasPending.add(id);
    rpc("HasLuaToolsForApp", [id]).then(function (res) {
      hasPending.delete(id);
      var value = !!(res && (res.has || res.exists));
      var prev = hasCache.get(id);
      hasCache.set(id, { value: value, at: Date.now() });
      if (!prev || prev.value !== value) schedule();
    });
  }

  function invalidateHas(appid, value) {
    rememberHas(appid, value);
    schedule();
  }

  // ---------------------------------------------------------------- markup --
  var ICONS = {
    restart:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.7-6"/><path d="M20 4v5h-5"/></svg>',
    add:
      '<svg class="luatools-ico-plus" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>' +
      '<svg class="luatools-ico-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    remove:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
  };
  var BRAND_ICON =
    '<svg class="luatools-mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 4.5A8.2 8.2 0 1 0 19.5 15 6.6 6.6 0 0 1 15.5 4.5Z"/></svg>';

  function buildBar(appid) {
    var bar = document.createElement("div");
    bar.id = BAR_ID;
    bar.className = "luatools-bar";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "LuaTools");
    bar.dataset.appid = appid;

    // One group: the controls read as a single Steam-native slab.
    var group = document.createElement("div");
    group.className = "luatools-group";
    bar.appendChild(group);

    group.appendChild(
      button(
        L.restart,
        "restart",
        function (el) {
          setStatus(el, L.restarting, "busy");
          rpc("RestartSteam").then(function () {
            setStatus(el, L.restarting, "busy");
            setTimeout(clearStatus, 4000, el);
          });
        },
        true
      )
    );

    var add = button(L.add, "add", function (el) {
      startAdd(el, appid);
    });
    group.appendChild(add);

    // Only games that came from a lua get the trash: removing an owned game
    // would delete its appmanifest, which is not something a click should do.
    var remove = button(
      L.removal,
      "remove",
      function (el) {
        startRemove(el, appid, bar);
      },
      true
    );
    remove.classList.add("is-hidden");
    group.appendChild(remove);

    var state = document.createElement("div");
    state.className = "luatools-state";
    bar.appendChild(state);

    applyHas(bar, appid, cachedHas(appid));
    return bar;
  }

  function applyHas(bar, appid, has) {
    if (!bar) return;
    var added = has === true;
    var add = bar.querySelector(".luatools-btn--add");
    var remove = bar.querySelector(".luatools-btn--remove");
    if (add) {
      add.classList.toggle("is-done", added);
      add.dataset.label = added ? L.added : L.add;
      if (!add.classList.contains("is-busy")) setLabel(add, added ? L.added : L.add);
    }
    if (remove) remove.classList.toggle("is-hidden", !added);
  }

  /** Text lives in its own span so the icon survives every label change. */
  function setLabel(el, text) {
    var label = el.querySelector(".luatools-lbl");
    if (label) {
      if (label.textContent !== text) label.textContent = text;
    } else if (el.textContent !== text) {
      el.textContent = text;
    }
  }

  function button(label, kind, handler, iconOnly) {
    var el = document.createElement("button");
    el.type = "button";
    el.className = "luatools-btn luatools-btn--" + kind;
    el.dataset.label = label;
    if (iconOnly) {
      el.classList.add("luatools-btn--icon");
      el.title = label;
      el.setAttribute("aria-label", label);
    }
    if (ICONS[kind]) {
      var ico = document.createElement("span");
      ico.className = "luatools-ico";
      ico.innerHTML = ICONS[kind];
      el.appendChild(ico);
    }
    if (!iconOnly) {
      var text = document.createElement("span");
      text.className = "luatools-lbl";
      text.textContent = label;
      el.appendChild(text);
    }
    el.addEventListener("click", function (event) {
      event.stopPropagation();
      handler(el);
    });
    return el;
  }

  function setStatus(el, text, tone) {
    var bar = el && el.closest ? el.closest(".luatools-bar") : null;
    if (!bar) return;
    var state = bar.querySelector(".luatools-state");
    if (!state) return;
    if (state.textContent !== (text || "")) state.textContent = text || "";
    state.className = "luatools-state" + (tone ? " is-" + tone : "");
  }

  function clearStatus(el) {
    var bar = el && el.closest ? el.closest(".luatools-bar") : null;
    var state = bar && bar.querySelector(".luatools-state");
    if (state && state.textContent) {
      state.textContent = "";
      state.className = "luatools-state";
    }
  }

  // ----------------------------------------------------------------- remove --
  // Two presses: the trash lives on a lua-added game and takes its appmanifest
  // with it, so one stray click should not cost a whole re-import.
  function startRemove(el, appid, bar) {
    if (el.classList.contains("is-busy")) return;
    if (el.dataset.armed !== "1") {
      el.dataset.armed = "1";
      el.classList.add("is-armed");
      setStatus(el, L.sure, "bad");
      setTimeout(function () {
        if (el.dataset.armed === "1") {
          delete el.dataset.armed;
          el.classList.remove("is-armed");
          clearStatus(el);
        }
      }, 4000);
      return;
    }
    delete el.dataset.armed;
    el.classList.remove("is-armed");
    el.classList.add("is-busy");
    setStatus(el, L.removing, "busy");
    rpc("DeleteLuaToolsForApp", [appid]).then(function (res) {
      el.classList.remove("is-busy");
      if (res && res.success) {
        invalidateHas(appid, false);
        applyHas(bar, appid, false);
        setStatus(el, L.removed, "ok");
        setTimeout(clearStatus, 6000, el);
      } else {
        setStatus(el, (res && res.error) || L.fail, "bad");
      }
    });
  }

  // ------------------------------------------------------------------- add --
  var polling = null;

  function startAdd(el, appid) {
    if (el.classList.contains("is-busy")) return;
    // Once added, the green badge is status; the trash is the way back out.
    if (el.classList.contains("is-done")) return;
    el.classList.add("is-busy");
    setLabel(el, L.adding);
    setStatus(el, L.adding, "busy");
    rpc("StartLuaToolsAdd", [appid]);

    if (polling) clearInterval(polling);
    var ticks = 0;
    var misses = 0;
    polling = setInterval(function () {
      ticks += 1;
      rpc("GetLuaToolsAddStatus", [appid]).then(function (res) {
        if (!res) {
          // App closed or unreachable: fail after ~3s instead of spinning.
          misses += 1;
          if (misses >= 4) {
            clearInterval(polling);
            polling = null;
            el.classList.remove("is-busy");
            setLabel(el, L.add);
            setStatus(el, L.offline, "bad");
          }
          return;
        }
        misses = 0;
        if (res.state === "done") {
          clearInterval(polling);
          polling = null;
          el.classList.remove("is-busy");
          el.classList.add("is-done");
          setLabel(el, L.added);
          invalidateHas(appid, true);
          var bar = el.closest(".luatools-bar");
          if (bar) applyHas(bar, appid, true);
          setStatus(el, res.message || L.added, "ok");
          setTimeout(clearStatus, 6000, el);
        } else if (res.state === "failed" || res.state === "cancelled") {
          clearInterval(polling);
          polling = null;
          el.classList.remove("is-busy");
          setLabel(el, L.add);
          setStatus(el, res.message || L.fail, "bad");
        } else if (res.message) {
          setStatus(el, res.message, "busy");
        }
      });
      if (ticks > 180) {
        clearInterval(polling);
        polling = null;
        el.classList.remove("is-busy");
        setLabel(el, L.add);
        setStatus(el, L.fail, "bad");
      }
    }, 700);
  }

  // ------------------------------------------------------------------ store --
  function anchor() {
    return (
      document.querySelector("#appHub") ||
      document.querySelector("#game_page_background") ||
      document.querySelector(".apphub_HomeHeaderContent") ||
      document.querySelector("#application_root") ||
      document.body
    );
  }

  function isVisible(el) {
    var cur = el;
    while (cur && cur !== document.documentElement) {
      var cs = getComputedStyle(cur);
      if (
        cs.display === "none" ||
        cs.visibility === "hidden" ||
        parseFloat(cs.opacity) === 0
      ) {
        return false;
      }
      cur = cur.parentElement;
    }
    var rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function titleNode() {
    var known = document.querySelector(
      "#appHubAppName, .apphub_AppName, #appHub .apphub_AppName"
    );
    if (known && isVisible(known)) return known;
    return null;
  }

  // Steam paints the app name with its own node; the bar rides on that line,
  // right after the text, instead of pushing the page down. The text is moved
  // into its own span so a long title ellipsizes instead of wrapping the bar
  // onto a second line.
  function prepareTitle(title) {
    var span = title.querySelector(":scope > .luatools-title-text");
    if (!span) {
      span = document.createElement("span");
      span.className = "luatools-title-text";
      // Steam may re-render this node; never swallow the bar if it is already in.
      var nodes = [].slice.call(title.childNodes);
      nodes.forEach(function (node) {
        if (node.id !== BAR_ID) span.appendChild(node);
      });
      span.title = (span.textContent || "").trim();
      title.insertBefore(span, title.firstChild);
    }
    if (!title.classList.contains("luatools-title-row")) {
      title.classList.add("luatools-title-row");
    }
    return span;
  }

  function syncStore() {
    var appid = storeAppid();
    if (!appid) return false;
    if (document.readyState === "loading") return true;
    var existing = document.getElementById(BAR_ID);
    if (existing && existing.dataset.appid !== appid) existing.remove();
    requestHas(appid, 4000);
    var has = cachedHas(appid);
    var title = titleNode();
    var current = document.getElementById(BAR_ID);
    if (current && current.dataset.appid === appid) {
      if (title) {
        prepareTitle(title);
        if (!title.contains(current)) {
          current.classList.add("luatools-bar--inline");
          current.classList.remove("luatools-bar--floating");
          title.appendChild(current);
        }
        applyHas(current, appid, has);
        return true;
      }
      if (
        current.classList.contains("luatools-bar--floating") &&
        current.parentElement === document.body
      ) {
        applyHas(current, appid, has);
        return true;
      }
      current.remove();
    }
    var bar = buildBar(appid);
    applyHas(bar, appid, has);
    if (title) {
      prepareTitle(title);
      bar.classList.add("luatools-bar--inline");
      title.appendChild(bar);
    } else {
      bar.classList.add("luatools-bar--floating");
      document.body.appendChild(bar);
    }
    return true;
  }

  // ---------------------------------------------------------------- library --
  var SIZE_RE = /^\s*\d[\d.,\s]*\s*(?:B|KB|MB|GB|TB)\s*$/i;

  function findSizeLeaf() {
    var nodes = document.querySelectorAll("div, span");
    var best = null;
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.children.length) continue;
      if (el.closest(".luatools-bar")) continue;
      if (!SIZE_RE.test(el.textContent || "")) continue;
      var rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      if (rect.left < 200 || rect.top > window.innerHeight) continue;
      if (!isVisible(el)) continue;
      if (!best || rect.top < best.rect.top) best = { el: el, rect: rect };
    }
    return best;
  }

  function playbarFromLeaf(leaf) {
    var row = leaf.el;
    for (var i = 0; i < 10 && row; i++) {
      var rect = row.getBoundingClientRect();
      var cs = getComputedStyle(row);
      if (
        cs.display === "flex" &&
        rect.width > 300 &&
        row.querySelector("[role=button]")
      ) {
        break;
      }
      row = row.parentElement;
    }
    if (!row) return null;
    var right = row.lastElementChild;
    return {
      row: row,
      right: right && right !== row ? right : null,
      appid: fiberAppid(leaf.el) || fiberAppid(row),
    };
  }

  // Games without a known size have no stats leaf; fall back to the visible
  // playbar row: a short flex row with the play button and the action icons.
  function playbarByButtons() {
    var buttons = document.querySelectorAll("[role=button]");
    var best = null;
    for (var i = 0; i < buttons.length; i++) {
      var btn = buttons[i];
      if (btn.closest(".luatools-bar")) continue;
      var bRect = btn.getBoundingClientRect();
      if (bRect.width < 1 || bRect.height < 1) continue;
      if (bRect.left < 200 || bRect.top > window.innerHeight * 0.85) continue;
      if (!isVisible(btn)) continue;
      var cur = btn.parentElement;
      for (var depth = 0; depth < 7 && cur && cur !== document.body; depth++) {
        var rect = cur.getBoundingClientRect();
        var cs = getComputedStyle(cur);
        if (
          cs.display === "flex" &&
          rect.width > 300 &&
          rect.height >= 24 &&
          rect.height <= 56 &&
          cur.querySelectorAll("[role=button]").length >= 2 &&
          cur.children.length >= 2
        ) {
          if (!best || rect.top < best.rect.top) best = { row: cur, rect: rect };
          break;
        }
        cur = cur.parentElement;
      }
    }
    if (!best) return null;
    var right = best.row.lastElementChild;
    return {
      row: best.row,
      right: right && right !== best.row ? right : null,
      appid: fiberAppid(best.row),
    };
  }

  function findPlaybar() {
    var leaf = findSizeLeaf();
    if (leaf) {
      var fromLeaf = playbarFromLeaf(leaf);
      if (fromLeaf) return fromLeaf;
    }
    return playbarByButtons();
  }

  function mountLibraryBadge(pb, appid) {
    var bar = document.getElementById(BAR_ID);
    if (!bar || !bar.classList.contains("luatools-bar--library")) {
      if (bar) bar.remove();
      bar = document.createElement("div");
      bar.id = BAR_ID;
      bar.className = "luatools-bar luatools-bar--library";
      bar.setAttribute("role", "status");
      bar.setAttribute("aria-label", "LuaTools");
      var badge = document.createElement("div");
      badge.className = "luatools-badge";
      var ico = document.createElement("span");
      ico.className = "luatools-ico luatools-ico--mark";
      ico.innerHTML = BRAND_ICON;
      badge.appendChild(ico);
      var lbl = document.createElement("span");
      lbl.className = "luatools-lbl";
      lbl.textContent = L.added;
      badge.appendChild(lbl);
      bar.appendChild(badge);
    }
    bar.dataset.appid = appid;
    var label = bar.querySelector(".luatools-lbl");
    if (label && label.textContent !== L.added) label.textContent = L.added;
    if (bar.parentElement !== pb.row || (pb.right && bar.nextElementSibling !== pb.right)) {
      if (pb.right && pb.right.parentElement === pb.row) pb.row.insertBefore(bar, pb.right);
      else pb.row.appendChild(bar);
    }
  }

  function removeBar() {
    var bar = document.getElementById(BAR_ID);
    if (bar) bar.remove();
  }

  // The library list is virtualized: decorate the rows currently in the DOM,
  // and only mark apps that actually have a lua on disk.
  function sidebarRows() {
    var rows = [];
    var grids = document.querySelectorAll(".ReactVirtualized__Grid__innerScrollContainer");
    for (var i = 0; i < grids.length; i++) {
      var grid = grids[i];
      var rect = grid.getBoundingClientRect();
      if (rect.left > 40 || rect.width > 320) continue;
      for (var j = 0; j < grid.children.length; j++) {
        var cell = grid.children[j];
        if (cell.getAttribute("role") !== "gridcell") continue;
        rows.push(cell);
      }
    }
    return rows;
  }

  function syncSidebar() {
    var rows = sidebarRows();
    for (var i = 0; i < rows.length; i++) {
      var cell = rows[i];
      var span = cell.querySelector("span");
      if (!span || !span.parentElement) continue;
      var appid = null;
      var img = cell.querySelector("img");
      if (img) {
        var m = String(img.getAttribute("src") || "").match(/\/assets\/(\d+)\//);
        if (m) appid = m[1];
      }
      if (!appid) appid = fiberAppid(span);
      if (!appid) continue;
      requestHas(appid, 15000);
      decorateRow(span.parentElement, cachedHas(appid) === true);
    }
  }

  function decorateRow(parent, lua) {
    var tag = parent.querySelector(":scope > .luatools-rowtag");
    if (lua) {
      if (!tag) {
        tag = document.createElement("span");
        tag.className = "luatools-rowtag";
        tag.textContent = "LUA";
        tag.title = L.added;
        tag.setAttribute("aria-label", L.added);
        parent.appendChild(tag);
      }
    } else if (tag) {
      tag.remove();
    }
  }

  function syncShell() {
    var pb = findPlaybar();
    if (pb) {
      var appid = pb.appid || remoteAppid;
      if (appid) {
        requestHas(appid, 4000);
        if (cachedHas(appid) === true) {
          mountLibraryBadge(pb, String(appid));
        } else {
          removeBar();
        }
      } else {
        removeBar();
      }
    } else {
      removeBar();
    }
    syncSidebar();
  }

  // ------------------------------------------------------------------ sync --
  function sync() {
    if (!document.body) return;
    if (storeAppid()) {
      syncStore();
      return;
    }
    if (isShell()) {
      syncShell();
      return;
    }
    removeBar();
  }

  var lastSync = 0;
  var syncTimer = 0;

  function schedule() {
    if (syncTimer) return;
    var wait = Math.max(60, 250 - (Date.now() - lastSync));
    syncTimer = window.setTimeout(function () {
      syncTimer = 0;
      lastSync = Date.now();
      try {
        sync();
      } catch (e) {
        console.warn("[luatools]", e);
      }
    }, wait);
  }

  var observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener("popstate", schedule);
  window.addEventListener("hashchange", schedule);
  setInterval(schedule, 1500);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", schedule);
  } else {
    schedule();
  }

  // Latest selected app from the app's API, refreshed faster than the DOM sync.
  function pollCurrentApp() {
    rpc("CurrentApp", []).then(function (res) {
      var next = res && res.appid ? String(res.appid) : null;
      if (next !== remoteAppid) {
        remoteAppid = next;
        schedule();
      }
    });
  }
  if (isShell()) {
    pollCurrentApp();
    setInterval(pollCurrentApp, 1000);
  }
  console.log("[luatools] overlay injected");
})();

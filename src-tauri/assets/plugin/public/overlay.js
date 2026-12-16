/* LuaTools overlay for the Steam client.
 * Warning: this file is injected into Steam's own webkit context; keep it
 * defensive, every selector optional, and never throw on a page journay.
 */
(function () {
  if (window.__luatoolsOverlay) return;
  window.__luatoolsOverlay = true;

  const API = "http://127.0.0.1:6767";
  const BAR_ID = "luatools-bar";
  const T = {
    it: {
      restart: "Riavvia Steam",
      add: "Aggiungi tramite LuaTools",
      adding: "Aggiungo…",
      done: "Aggiunto",
      fail: "Non riuscito",
      has: "Già aggiunto",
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
      done: "Added",
      fail: "Failed",
      has: "Already added",
      removal: "Remove from LuaTools",
      removing: "Removing…",
      removed: "Removed from the library",
      sure: "Sure?",
      restarting: "Restarting Steam…",
    },
  };
  const lang =
    (navigator.language || "en").toLowerCase().indexOf("it") === 0 ? "it" : "en";
  const L = T[lang];

  // ---------------------------------------------------------------- bridge --
  // Millennium exposes the server-side relay; the direct loopback fetch is the
  // fallback for the loader that injects without Millennium. Both return a
  // JSON string or an object.
  //
  // Store and community pages ship a CSP whose connect-src blocks 127.0.0.1,
  // so those pages hand the call to the app on a DOM attribute and read the
  // answer from another one. The app routes it exactly like the HTTP server.
  const RELAY = /(^|\.)(steampowered|steamcommunity)\.com$/i.test(location.hostname);
  const ROUTES = {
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

  let relaySeq = 0;
  const relayPending = new Map();
  // Counters the desk can read from the page when something upstream stalls.
  const relayStats = (window.__luatoolsRelay = { sent: 0, answered: 0, timedOut: 0 });

  function relay(method, path) {
    return new Promise((resolve) => {
      const id = (++relaySeq).toString(36) + "-" + Date.now().toString(36);
      relayPending.set(id, resolve);
      relayStats.sent++;
      const root = document.documentElement;
      let queue = [];
      try {
        queue = JSON.parse(root.dataset.luatoolsIn || "[]");
      } catch (e) {
        queue = [];
      }
      queue.push({ id: id, method: method, path: path });
      root.dataset.luatoolsIn = JSON.stringify(queue);
      setTimeout(() => {
        if (relayPending.delete(id)) {
          relayStats.timedOut++;
          resolve(null);
        }
      }, 4000);
    });
  }

  function drainRelay() {
    const root = document.documentElement;
    const raw = root.dataset.luatoolsOut;
    if (!raw) return;
    root.dataset.luatoolsOut = "";
    let list = [];
    try {
      list = JSON.parse(raw);
    } catch (e) {
      return;
    }
    list.forEach((item) => {
      const done = relayPending.get(item.id);
      if (done) {
        relayPending.delete(item.id);
        relayStats.answered++;
        done(parse(item.body));
      }
    });
  }

  // Polled, not observed: Steam's store page replaces large parts of the DOM while
  // it hydrates, and a MutationObserver on the root can stop delivering.
  setInterval(drainRelay, 150);

  function rpc(method, args) {
    const payload = args || [];
    const route = ROUTES[method];
    if (!route) return Promise.resolve(null);
    const path = route[1] + (route[1].endsWith("/") ? payload[0] : "");
    if (RELAY) return relay(route[0], path);
    return fetch(API + path, { method: route[0] })
      .then((r) => r.text())
      .then(parse)
      .catch(() => null);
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
  // "Spazio richiesto" stat (pe() in sp.js) then renders nothing. Fill the
  // field on the details object before the store keeps it, so the native stat
  // appears and every other reader of the details gets the real size.
  function installSizeHook() {
    const apps = window.SteamClient && window.SteamClient.Apps;
    if (!apps || typeof apps.RegisterForAppDetails !== "function") return;
    if (apps.RegisterForAppDetails.__luatoolsSizeHook) return;
    const prev = apps.RegisterForAppDetails;
    const cache = {};
    const wrapped = function (appid, cb) {
      const id = Number(appid) || appid;
      let fetched = false;
      const apply = (details) => {
        if (!details || details.bHasAnyLocalContent) return;
        if (details.lDiskSpaceRequiredBytes > 0) return;
        const size = cache[id] || 0;
        if (size > 0) {
          try {
            details.lDiskSpaceRequiredBytes = size;
          } catch (e) {
            /* details frozen by the client */
          }
        }
      };
      const listener = function (details) {
        apply(details);
        const result = cb(details);
        // Details already carry a real size (store/native app) or the app is
        // installed: never touch those.
        if (
          details &&
          !details.bHasAnyLocalContent &&
          !details.lDiskSpaceRequiredBytes &&
          !fetched
        ) {
          fetched = true;
          rpc("AppSize", [id]).then((res) => {
            const size =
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

  // ----------------------------------------------------------------- appid --
  // Steam's new library keeps the selected app on a hidden tracking target, so
  // the app reads it there and the page polls it; the old probes stay as fallback.
  let remoteAppid = null;

  // The visible playbar's React tree carries the real selected appid; the
  // hidden tracking target Steam keeps can lag a navigation behind.
  function visibleAppid() {
    const box = statsBox();
    if (!box) return null;
    let fiber = null;
    for (const key of Object.keys(box)) {
      if (key.indexOf("__reactFiber") === 0) {
        fiber = box[key];
        break;
      }
    }
    let cur = fiber;
    for (let depth = 0; depth < 6 && cur; depth++) {
      try {
        const props = cur.memoizedProps;
        if (props && props.details && props.details.unAppID) {
          return String(props.details.unAppID);
        }
        if (props && props.overview && props.overview.appid) {
          return String(props.overview.appid);
        }
      } catch (e) {
        /* fiber not readable */
      }
      cur = cur.return;
    }
    return null;
  }

  function currentAppid() {
    const local = visibleAppid();
    if (local) return local;
    if (remoteAppid) return remoteAppid;
    const probes = [
      () => window.SteamUIStore && window.SteamUIStore.GetState && window.SteamUIStore.GetState().AppID,
      () => window.App && window.App.GetAppID && window.App.GetAppID(),
      () => (window.__appid ? window.__appid : null),
    ];
    for (const probe of probes) {
      try {
        const value = probe();
        if (value && String(value) !== "0") return String(value);
      } catch (e) {
        /* probe not available on this page */
      }
    }
    const href = window.location.href;
    let match = href.match(/\/app\/(\d+)/);
    if (match) return match[1];
    const node = document.querySelector("[data-appid]");
    if (node) {
      const value = node.getAttribute("data-appid");
      if (value && /^\d+$/.test(value)) return value;
    }
    const link = document.querySelector(
      'a[href*="store.steampowered.com/app/"], a[href*="steamcommunity.com/app/"]'
    );
    if (link) {
      match = link.getAttribute("href").match(/app\/(\d+)/);
      if (match) return match[1];
    }
    return null;
  }

  function anchor() {
    return (
      document.querySelector("#appHub") ||
      document.querySelector("#game_page_background") ||
      document.querySelector(".apphub_HomeHeaderContent") ||
      document.querySelector("#application_root") ||
      document.body
    );
  }

  // ---------------------------------------------------------------- markup --
  const ICONS = {
    restart:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.7-6"/><path d="M20 4v5h-5"/></svg>',
    add: '<svg class="luatools-ico-plus" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>' +
      '<svg class="luatools-ico-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    remove:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
  };

  function build(appid) {
    const bar = document.createElement("div");
    bar.id = BAR_ID;
    bar.className = "luatools-bar";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "LuaTools");
    bar.dataset.appid = appid;

    // One pill, two segments: the pair reads as a single control and the
    // title row only has to make room for one slab.
    const group = document.createElement("div");
    group.className = "luatools-group";
    bar.appendChild(group);

    group.appendChild(
      button(
        L.restart,
        "restart",
        (el) => {
          setStatus(el, L.restarting, "busy");
          rpc("RestartSteam").then(() => {
            setStatus(el, L.done, "ok");
            setTimeout(clearStatus, 4000, el);
          });
        },
        // Icon only next to the title: the add label is the one that has to
        // read, and Steam's own header leaves no room for a second full word.
        true
      )
    );

    const add = button(L.add, "add", (el) => startAdd(el, appid));
    group.appendChild(add);

    // Only games that came from a lua get the trash: removing an owned game
    // would delete its appmanifest, which is not something a click should do.
    const remove = button(L.removal, "remove", (el) => startRemove(el, appid, add), true);
    remove.classList.add("is-hidden");
    group.appendChild(remove);

    const state = document.createElement("div");
    state.className = "luatools-state";
    bar.appendChild(state);

    rpc("HasLuaToolsForApp", [appid]).then((res) => {
      if (res && (res.has || res.exists)) {
        add.classList.add("is-done");
        add.dataset.label = L.done;
        setLabel(add, L.done);
        remove.classList.remove("is-hidden");
      }
    });

    return bar;
  }

  /** Text lives in its own span so the icon survives every label change. */
  function setLabel(el, text) {
    const label = el.querySelector(".luatools-lbl");
    if (label) label.textContent = text;
    else el.textContent = text;
  }

  function button(label, kind, handler, iconOnly) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "luatools-btn luatools-btn--" + kind;
    el.dataset.label = label;
    if (iconOnly) {
      el.classList.add("luatools-btn--icon");
      el.title = label;
      el.setAttribute("aria-label", label);
    }
    if (ICONS[kind]) {
      const ico = document.createElement("span");
      ico.className = "luatools-ico";
      ico.innerHTML = ICONS[kind];
      el.appendChild(ico);
    }
    if (!iconOnly) {
      const text = document.createElement("span");
      text.className = "luatools-lbl";
      text.textContent = label;
      el.appendChild(text);
    }
    el.addEventListener("click", (event) => {
      event.stopPropagation();
      handler(el);
    });
    return el;
  }

  function setStatus(el, text, tone) {
    const bar = el.closest(".luatools-bar");
    if (!bar) return;
    const state = bar.querySelector(".luatools-state");
    if (!state) return;
    state.textContent = text || "";
    state.className = "luatools-state" + (tone ? " is-" + tone : "");
  }

  function clearStatus(el) {
    const bar = el && el.closest ? el.closest(".luatools-bar") : null;
    const state = bar && bar.querySelector(".luatools-state");
    if (state) state.textContent = "";
  }

  // ----------------------------------------------------------------- remove --
  // Two presses: the trash lives on a lua-added game and takes its appmanifest
  // with it, so one stray click should not cost a whole re-import.
  function startRemove(el, appid, add) {
    if (el.classList.contains("is-busy")) return;
    if (el.dataset.armed !== "1") {
      el.dataset.armed = "1";
      el.classList.add("is-armed");
      setStatus(el, L.sure, "bad");
      setTimeout(() => {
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
    rpc("DeleteLuaToolsForApp", [appid]).then((res) => {
      el.classList.remove("is-busy");
      if (res && res.success) {
        el.classList.add("is-hidden");
        add.classList.remove("is-done");
        setLabel(add, L.add);
        setStatus(el, L.removed, "ok");
        setTimeout(clearStatus, 6000, el);
      } else {
        setStatus(el, (res && res.error) || L.fail, "bad");
      }
    });
  }

  // ------------------------------------------------------------------- add --
  let polling = null;

  function startAdd(el, appid) {
    if (el.classList.contains("is-busy")) return;
    if (el.classList.contains("is-done")) {
      // Second press takes it back out.
      rpc("DeleteLuaToolsForApp", [appid]).then((res) => {
        if (res && res.success) {
          el.classList.remove("is-done");
          setLabel(el, L.add);
          setStatus(el, L.removal, "ok");
        }
      });
      return;
    }
    el.classList.add("is-busy");
    setLabel(el, L.adding);
    setStatus(el, L.adding, "busy");
    rpc("StartLuaToolsAdd", [appid]);

    if (polling) clearInterval(polling);
    let ticks = 0;
    let misses = 0;
    polling = setInterval(() => {
      ticks += 1;
      rpc("GetLuaToolsAddStatus", [appid]).then((res) => {
        if (!res) {
          // App closed or unreachable: fail after ~3s instead of spinning.
          misses += 1;
          if (misses >= 4) {
            clearInterval(polling);
            polling = null;
            el.classList.remove("is-busy");
            setLabel(el, L.add);
            setStatus(el, "LuaTools non raggiungibile", "bad");
          }
          return;
        }
        misses = 0;
        if (res.state === "done") {
          clearInterval(polling);
          polling = null;
          el.classList.remove("is-busy");
          el.classList.add("is-done");
          setLabel(el, L.done);
          setStatus(el, res.message || L.done, "ok");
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

  // ------------------------------------------------------------- community --
  // Steam's own "Hub della Comunità" button stays untouched: this overlay only
  // draws on the store app page.

  // ----------------------------------------------------------------- mount --
  let last = "";

  // Steam's new library renders the in-page playbar twice: a hidden copy kept
  // for measurements (opacity 0, z-index -100) and the real one. Only the
  // second one is on screen, so every mount decision filters by real visibility.
  function isVisible(el) {
    let cur = el;
    while (cur && cur !== document.documentElement) {
      const cs = getComputedStyle(cur);
      if (
        cs.display === "none" ||
        cs.visibility === "hidden" ||
        parseFloat(cs.opacity) === 0
      ) {
        return false;
      }
      cur = cur.parentElement;
    }
    return true;
  }

  function statsBox() {
    const boxes = document.querySelectorAll("div._1mDAVT4sTzFRwJtlKCw2Ws");
    for (const box of boxes) {
      const rect = box.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      if (rect.bottom <= 0 || rect.top >= window.innerHeight) continue;
      if (!isVisible(box)) continue;
      return box;
    }
    return null;
  }

  // New library UI: mount the bar in the visible playbar's stats container,
  // next to the native stats (Steam renders the size row there on its own).
  function mountStats(box, appid) {
    const existing = document.getElementById(BAR_ID);
    if (existing && existing.dataset.appid === appid) {
      if (existing.parentElement !== box) {
        existing.classList.remove("luatools-bar--floating");
        existing.classList.add("luatools-bar--inline", "luatools-bar--stats");
        box.appendChild(existing);
      }
      last = appid;
      return;
    }
    if (existing) existing.remove();
    const bar = build(appid);
    bar.classList.add("luatools-bar--inline", "luatools-bar--stats");
    box.appendChild(bar);
    last = appid;
  }

  // The app hub paints the name in its own node; the bar rides on that line,
  // right after the text, instead of pushing it down from above. The name is
  // moved into its own span so a long title ellipsizes instead of wrapping the
  // bar onto a second line.
  function fiberAppid(node) {
    let fiber = null;
    for (const key of Object.keys(node)) {
      if (key.indexOf("__reactFiber") === 0) {
        fiber = node[key];
        break;
      }
    }
    let cur = fiber;
    for (let depth = 0; depth < 12 && cur; depth++) {
      try {
        const props = cur.memoizedProps;
        if (props && props.overview && props.overview.appid) {
          return String(props.overview.appid);
        }
      } catch (e) {
        /* fiber not readable */
      }
      cur = cur.return;
    }
    return null;
  }

  function fiberTitleNode(appid) {
    if (!appid) return null;
    let best = null;
    let bestTop = Infinity;
    for (const span of document.querySelectorAll("span")) {
      if (!span.textContent.trim()) continue;
      if (span.classList.contains("luatools-title-text")) continue;
      if (!span.classList.contains("luatools-title-row") && span.children.length) continue;
      if (span.closest('[role="gridcell"], .luatools-bar')) continue;
      const rect = span.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      if (!isVisible(span)) continue;
      if (fiberAppid(span) !== String(appid)) continue;
      if (rect.top < bestTop) {
        bestTop = rect.top;
        best = span;
      }
    }
    return best;
  }

  function titleNode(appid) {
    const known =
      document.querySelector("#appHubAppName") ||
      document.querySelector(".apphub_AppName") ||
      document.querySelector("#appHub .apphub_AppName");
    if (known) return known;
    if (appid) {
      const wrapped = document.querySelector(
        '.luatools-title-row[data-luatools-appid="' + appid + '"]'
      );
      if (wrapped && isVisible(wrapped)) return wrapped;
    }
    return fiberTitleNode(appid);
  }

  function prepareTitle(title) {
    const current = title.querySelector(":scope > .luatools-title-text");
    if (current) return current;
    const span = document.createElement("span");
    span.className = "luatools-title-text";
    // Steam may re-render this node; never swallow the bar if it is already in.
    [...title.childNodes].forEach((node) => {
      if (node.id !== BAR_ID) span.appendChild(node);
    });
    span.title = (span.textContent || "").trim();
    title.insertBefore(span, title.firstChild);
    title.classList.add("luatools-title-row");
    return span;
  }

  // The client runs this bundle in every CEF page, so the page itself has to
  // say where it is: only the store's /app/<id> page gets a bar.
  function storeAppid() {
    const match = String(location.href).match(/\/\/store\.steampowered\.com\/app\/(\d+)/);
    return match ? match[1] : null;
  }

  function sync() {
    const appid = storeAppid();
    const existing = document.getElementById(BAR_ID);
    if (!appid) {
      // Only the store app page carries the bar. Anywhere else in the client
      // (library, community, friends) it would just sit over Steam's own UI.
      if (existing) existing.remove();
      last = "";
      return;
    }
    if (document.readyState === "loading") return;
    if (existing && existing.dataset.appid !== appid) existing.remove();
    const box = statsBox();
    if (box) {
      mountStats(box, appid);
      return;
    }
    const title = titleNode(appid);
    if (existing && existing.dataset.appid === appid) {
      if (title && title.contains(existing)) return;
      if (!title && existing.parentElement === document.body && existing.classList.contains("luatools-bar--floating")) return;
      existing.remove();
    } else if (existing) {
      existing.remove();
    }
    const bar = build(appid);
    if (title) {
      prepareTitle(title);
      title.dataset.luatoolsAppid = appid;
      bar.classList.add("luatools-bar--inline");
      title.appendChild(bar);
    } else {
      const host = anchor();
      if (host === document.body) {
        bar.classList.add("luatools-bar--floating");
        document.body.appendChild(bar);
      } else {
        host.insertBefore(bar, host.firstChild);
      }
    }
    last = appid;
  }

  const schedule = (() => {
    let queued = false;
    return function () {
      if (queued) return;
      queued = true;
      // Timers, not requestAnimationFrame: Steam keeps some web helpers off
      // screen, and a hidden page never paints a frame.
      window.setTimeout(() => {
        queued = false;
        try {
          sync();
        } catch (e) {
          console.warn("[luatools]", e);
        }
      });
    };
  })();

  const observer = new MutationObserver(schedule);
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
    rpc("CurrentApp", []).then((res) => {
      const next = res && res.appid ? String(res.appid) : null;
      if (next !== remoteAppid) {
        remoteAppid = next;
        schedule();
      }
    });
  }
  pollCurrentApp();
  setInterval(pollCurrentApp, 1000);
  console.log("[luatools] overlay injected");
})();

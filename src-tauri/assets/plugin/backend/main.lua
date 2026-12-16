-- LuaTools plugin backend.
--
-- Two jobs: put the overlay on every Steam page, and relay the overlay's calls
-- to the desktop app on 127.0.0.1:6767. Millennium dispatches the RPC by
-- looking up a GLOBAL function with the method name, so every handler below is
-- a plain global function, not a member of the returned table.

local millennium = require("millennium")
local fs = require("fs")
local m_utils = require("utils")
local paths = require("paths")
local http = require("http")
local cjson = require("json")

local BACKEND = "http://127.0.0.1:6767"

local function relay(method, path, body)
    local opts = { method = method, timeout = 15 }
    if body then
        opts.data = cjson.encode(body)
        opts.headers = { ["Content-Type"] = "application/json" }
    end
    local response, err = http.request(BACKEND .. path, opts)
    if not response then
        return cjson.encode({ success = false, error = tostring(err or "request failed") })
    end
    return response.body
end

-- Starts the app when Steam came up before it. `start` detaches, so this
-- returns as soon as the process is spawned.
local function ensure_app()
    if http.get(BACKEND .. "/has/0", { timeout = 2 }) then
        return
    end
    local local_appdata = m_utils.getenv("LOCALAPPDATA")
    if not local_appdata or local_appdata == "" then
        return
    end
    local exe = local_appdata .. "\\LuaTools\\current\\LuaTools.exe"
    if not fs.exists(exe) then
        exe = local_appdata .. "\\ofx-luatools\\luatools.exe"
    end
    if fs.exists(exe) then
        m_utils.exec('start "" "' .. exe .. '" --minimized')
    end
end

-- RPC surface, one handler per call the overlay makes.

function HasLuaToolsForApp(appid) return relay("GET", "/has/" .. tostring(appid)) end
function DeleteLuaToolsForApp(appid) return relay("POST", "/remove/" .. tostring(appid)) end
function CheckApisForApp(appid) return relay("POST", "/check-sources/" .. tostring(appid)) end
function StartLuaToolsAdd(appid) return relay("POST", "/add/" .. tostring(appid)) end
function GetLuaToolsAddStatus(appid) return relay("GET", "/add-status/" .. tostring(appid)) end
function PickLuaToolsAddSource(appid, source) return relay("POST", "/add-source/" .. tostring(appid), { source = source }) end
function CancelAddViaLuaTools(appid) return relay("POST", "/cancel/" .. tostring(appid)) end
function StartAddViaLuaToolsFromUrl(appid, source) return relay("POST", "/download/" .. tostring(appid), { source = source }) end
function GetAddViaLuaToolsStatus(appid) return relay("GET", "/download-status/" .. tostring(appid)) end
function RestartSteam() return relay("POST", "/restart-steam") end
function OpenSettings() return relay("POST", "/open/settings") end
function OpenFix(appid) return relay("POST", "/open/fix/" .. tostring(appid)) end
function ReadLoadedApps() return relay("GET", "/loaded-apps") end
function DismissLoadedApps() return relay("POST", "/loaded-apps") end
function OpenExternalUrl(url) return relay("POST", "/open-url", { url = tostring(url) }) end
function CheckForUpdatesNow() return relay("GET", "/check-updates") end
function GetGamesDatabase() return relay("GET", "/games-database") end

local function copy_overlay()
    local public = fs.join(paths.get_plugin_dir(), "public")
    local js = fs.join(public, "overlay.js")
    if not fs.exists(js) then
        return
    end
    local target = fs.join(paths.get_plugin_dir(), "public", "overlay.ready.js")
    local body = m_utils.read_file(js)
    if body then
        m_utils.write_file(target, body)
    end
end

local function on_load()
    ensure_app()
    copy_overlay()
    millennium.add_browser_css("public/overlay.css")
    millennium.add_browser_js("public/overlay.js")
    millennium.ready()
end

local function on_frontend_loaded()
    copy_overlay()
end

return {
    on_load = on_load,
    on_frontend_loaded = on_frontend_loaded,
}

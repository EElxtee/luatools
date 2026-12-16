<p align="center">
  <img src="docs/logo.png" width="155" alt="LuaTools" />
</p>

<h1 align="center">LuaTools</h1>

<p align="center">
  <em>Il banco di lavoro desktop per gli script lua di Steam: import, libreria, copertine, overlay.</em>
</p>

<p align="center">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" />
  <img alt="Rust" src="https://img.shields.io/badge/Rust-stable-000000?logo=rust&logoColor=white" />
  <img alt="Windows" src="https://img.shields.io/badge/Windows-10%20%2F%2011-0078D4" />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-8B7CFF" />
</p>

![Interfaccia di LuaTools](docs/app.png)

---

## Cos'è

LuaTools è un'applicazione desktop nativa che tiene in ordine il lato **lua** di una libreria
Steam. Trascini uno o più file `.lua` generati da [lua.tools](https://lua.tools), l'app li valida,
li copia in `config/stplug-in`, riavvia Steam e da quel momento il gioco compare in libreria con
**nome vero**, **copertina vera** e la sua scheda pronta.

Niente PowerShell, niente cartelle da cercare a mano, niente `App 1659420` al posto del titolo.

## Cosa fa

| | |
|---|---|
| **Import** | Drag & drop o selezione multipla di `.lua`, applicazione immediata e riavvio di Steam opzionale |
| **Libreria reale** | Solo giochi: gli appmanifest vengono letti da tutte le librerie Steam, i tool e il software vengono filtrati |
| **Nomi e copertine** | Metadati presi dallo store Steam e messi in cache su disco, copertine ritagliate o letterboxed su un fondo sfocato |
| **Sorgenti** | Più sorgenti lua configurabili, con login Discord per lua.tools e chiave di sessione salvata per utente |
| **Plugin** | Installazione e rimozione del bundle Millennium, con stato letto direttamente da disco |
| **Overlay** | Iniezione della barra LuaTools nelle pagine Steam via CEF, con relay per i domini che bloccano il loopback |
| **API locale** | Server HTTP su `127.0.0.1:6767` per script esterni (`/add/<appid>`, `/remove/<appid>`, `/restart-steam`) |
| **Aspetto** | Tema scuro, accento configurabile, wallpaper e logo personali, animazioni disattivabili |
| **Boot** | Sequenza di avvio Hypercore: ignition, particelle su canvas, materializzazione del logo, volo verso la titlebar |

## Come è fatto

```text
src/                     React 19 + Tailwind 4 + radix, il webview non tocca mai il filesystem
src-tauri/src/
  lib.rs                 comandi, stato, server copertine (:6768), boot
  steam.rs               lettura appmanifest, librerie, nomi reali
  meta.rs                cache metadati store e copertine
  api.rs                 server loopback :6767 e settings
  plugin.rs              bundle Millennium e update check
  cef.rs                 iniezione overlay sulle pagine Steam
  engine.rs              DLL e configurazione accanto a steam.exe
  manifest.rs            riparazione degli appmanifest
  luatools.rs            lane lua.tools
```

Il webview chiede uno snapshot, lo renderizza e chiama un comando per azione: nessuna logica
di filesystem lato frontend, nessun `eval` di codice esterno nel processo principale.

## Installazione

Scarica `LuaTools_x.y.z_x64-setup.exe` dalla pagina **Releases** ed esegui il setup. È un
installer NSIS per utente (`currentUser`): nessun privilegio di amministratore, disinstallazione
da *App e funzionalità*.

## Compilare da sorgente

Requisiti: Node 20+, Rust stable, Visual Studio Build Tools con il workload C++, WebView2.

```bash
npm install
npm run tauri dev      # sviluppo con hot reload
npm run tauri build    # installer in src-tauri/target/release/bundle/nsis
```

## Aggiornamenti automatici

L'app usa `tauri-plugin-updater`: legge un manifest firmato, verifica la firma con la chiave
pubblica compilata dentro il binario e installa il nuovo pacchetto NSIS in modalità passiva,
senza wizard, riavviandosi da sola.

**Chiavi** (una volta sola, mai nel repo):

```bash
npx tauri signer generate --write-keys ~/.tauri/luatools.key
```

La pubblica va in `src-tauri/tauri.conf.json` → `plugins.updater.pubkey`, la privata resta
sulla macchina che compila.

**Build firmata:**

```bash
export TAURI_SIGNING_PRIVATE_KEY="$(cat ~/.tauri/luatools.key)"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="<password della chiave>"
npm run tauri build
```

Escono il setup **e** `LuaTools_x.y.z_x64-setup.exe.sig`. Il manifest da pubblicare:

```json
{
  "version": "2.6.9",
  "notes": "cosa cambia",
  "pub_date": "2026-12-16T00:00:00Z",
  "platforms": {
    "windows-x86_64": {
      "signature": "<contenuto del file .sig>",
      "url": "https://.../LuaTools_2.6.9_x64-setup.exe"
    }
  }
}
```

Endpoint configurato: `src-tauri/tauri.conf.json` → `plugins.updater.endpoints`.
Con un repository **privato** gli asset delle release non sono scaricabili senza
autenticazione: il manifest e l'installer vanno serviti da un URL pubblico (Pages, R2, bucket
statico) e quella riga va puntata lì.

## Dove vivono i dati

```text
%LOCALAPPDATA%\ofx-luatools\
  settings.json       impostazioni
  luatools-log.txt    log dell'app
  meta\<appid>.json   metadati store in cache
  covers\<appid>.jpg  copertine
  plugin\             bundle Millennium

<Steam>\config\stplug-in\*.lua    script applicati
<Steam>\steamapps\appmanifest_*.acf   stato delle installazioni
```

## Contributors

<table>
  <tr>
    <td align="center" valign="top" width="160">
      <a href="https://github.com/EElxtee">
        <img src="https://github.com/EElxtee.png" width="72" alt="EElxtee" /><br />
        <sub><b>EElxtee</b></sub>
      </a><br />
      <sub>ideazione, prodotto, design, test sul campo</sub>
    </td>
    <td align="center" valign="top" width="160">
      <a href="https://github.com/deepseek-ai">
        <img src="https://github.com/deepseek-ai.png" width="72" alt="DeepSeek" /><br />
        <sub><b>DeepSeek</b></sub>
      </a><br />
      <sub>pair programming: codice Rust e React, revisione, debug</sub>
    </td>
  </tr>
</table>

## Licenza

[MIT](LICENSE) © 2026 ofx

Il codice di LuaTools è MIT. I componenti di terze parti inclusi in
`src-tauri/assets/engine/` (loader e pattern table) restano dei rispettivi autori e non sono
coperti da questa licenza: sono inclusi solo perché l'app può installarli su una macchina
locale.

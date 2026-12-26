/** Interface language. The app ships both, and the first-run picker stores the
    answer in the settings file so later launches skip the question. */
export type Lang = "it" | "en";

export const LANGS: { id: Lang; label: string; native: string }[] = [
  { id: "it", label: "Italiano", native: "Italiano" },
  { id: "en", label: "Inglese", native: "English" },
];

/** English lives here keyed by the Italian source text, so a missing entry
    falls back to Italian instead of rendering an empty label. Dynamic parts
    stay in `{name}` placeholders. */
const EN: Record<string, string> = {
  // nav + chrome
  Panoramica: "Overview",
  Libreria: "Library",
  Download: "Downloads",
  Negozio: "Store",
  Strumenti: "Tools",
  Log: "Logs",
  Impostazioni: "Settings",
  Sistema: "System",
  Workspace: "Workspace",
  "Riduci a icona": "Minimize",
  Ingrandisci: "Maximize",
  Chiudi: "Close",
  "Endpoint locale attivo su 127.0.0.1:{port}": "Local endpoint live on 127.0.0.1:{port}",
  "Endpoint locale non raggiungibile": "Local endpoint unreachable",
  "In esecuzione": "Running",
  Chiuso: "Closed",
  "Percorso Steam non impostato": "Steam path not set",
  "Riavvia Steam": "Restart Steam",
  "Copia indirizzo API": "Copy API address",
  "L'endpoint locale che il frontend Steam interroga.":
    "The local endpoint the Steam frontend queries.",
  "Chiude Steam e lo riapre per ricaricare il plugin.":
    "Closes Steam and reopens it to reload the plugin.",
  "Riavvio…": "Restarting…",
  "in esecuzione": "running",
  "chiuso": "closed",
  "non trovato": "not found",
  "Chiude Steam e lo riapre per ricaricare plugin e dimensioni dei depot":
    "Closes Steam and opens it again to reload the plugin and depot sizes",
  "Plugin v{v}": "Plugin v{v}",
  "Plugin assente": "Plugin missing",
  "Bundle installato nella cartella Steam": "Bundle installed in the Steam folder",
  "Installa il plugin dalla pagina Strumenti": "Install the plugin from the Tools page",
  "Premi Salva per applicare il percorso": "Press Save to apply the path",

  // overview
  "Nessuna attività": "No activity",
  "Le operazioni su plugin, overlay e libreria compaiono qui.":
    "Plugin, overlay and library operations show up here.",
  "Giochi installati": "Installed games",
  "{n} con script lua": "{n} with lua scripts",
  "Script lua": "Lua scripts",
  "pronti per l'iniezione": "ready to inject",
  Plugin: "Plugin",
  Attivo: "Active",
  Assente: "Missing",
  "Accesso rapido": "Quick access",
  "non installato": "not installed",
  "API locale": "Local API",
  Aggiornamenti: "Updates",
  "Aggiornamento disponibile": "Update available",
  "La versione v{version} è pronta: installala e LuaTools si riavvia.":
    "Version v{version} is ready: install it and LuaTools restarts.",
  "Aggiorna ora": "Update now",
  Dopo: "Later",
  "Installazione in corso...": "Installing...",
  "Cerca aggiornamenti": "Check for updates",
  "Installa v": "Install v",
  "Installazione…": "Installing…",
  disponibile: "available",
  "Sei all'ultima versione": "You are on the latest version",
  "Riavvio per completare l'aggiornamento": "Restarting to finish the update",
  "Il pacchetto è firmato e si installa senza wizard, poi l'app si riavvia.":
    "The package is signed and installs without a wizard, then the app restarts.",
  "Steam, plugin e libreria in un unico posto.": "Steam, plugin and library in one place.",
  Aggiorna: "Refresh",
  "Aggiungi gioco": "Add game",
  "Aggiunti di recente": "Recently added",
  "{n} in libreria": "{n} in library",
  "Apri libreria": "Open library",
  "Ancora niente qui": "Nothing here yet",
  "Aggiungi un gioco con il suo AppID: lo trovi nella libreria e sulla pagina Steam.":
    "Add a game by its AppID: you'll find it in the library and on the Steam page.",
  "Attività recente": "Recent activity",
  "Log completi": "Full logs",
  "Overlay su Steam": "Steam overlay",
  "In attesa": "Waiting",
  Dettagli: "Details",
  "Inietta overlay": "Inject overlay",

  // library
  "Tutti i giochi": "All games",
  "Con script Lua": "With Lua scripts",
  "Senza script": "Without scripts",
  "Nome A-Z": "Name A-Z",
  "AppID decrescente": "AppID descending",
  "AppID crescente": "AppID ascending",
  "Nessun gioco in libreria": "No games in the library",
  "Nessun gioco con lua": "No games with a lua",
  "Aggiungi un gioco con il suo AppID: comparirà qui con la sua lua.":
    "Add a game by AppID: it shows up here with its lua.",
  "Azzera ricerca": "Clear search",
  "Nessun gioco corrisponde alla ricerca.": "No game matches the search.",
  "Cerca per titolo o AppID": "Search by title or AppID",
  Griglia: "Grid",
  Elenco: "List",
  "Libreria vuota": "Empty library",
  "Aggiungi un gioco con il suo AppID per iniziare a gestire le mod Lua.":
    "Add a game by its AppID to start managing Lua mods.",
  "Nessun risultato": "No results",
  "Nessun gioco corrisponde alla ricerca o al filtro attivo.":
    "No game matches the search or the active filter.",
  "Azzera filtri": "Clear filters",
  "{n} mostrati": "{n} shown",

  // downloads
  "Nessuna operazione in corso": "No transfers in progress",
  "{n} in corso": "{n} running",
  "Nessun download": "No downloads",
  "Aggiungi un gioco dalla libreria: il trasferimento della lua compare qui con stato e avanzamento.":
    "Add a game from the library: the lua transfer shows up here with its state and progress.",
  "In corso": "In progress",
  "In coda": "Queued",
  Completati: "Completed",
  "Non riusciti": "Failed",
  "in attesa di slot": "waiting for a slot",
  "riprova o annulla": "retry or cancel",
  "{n} attivi": "{n} active",
  "{n} totali": "{n} total",
  Riprova: "Retry",
  Annulla: "Cancel",
  Rimuovi: "Remove",
  Controllo: "Checking",
  Completato: "Completed",
  Fallito: "Failed",
  Annullato: "Cancelled",

  // tools
  "Installa plugin": "Install plugin",
  "Copia il bundle nella cartella di Steam e nel Millennium.":
    "Copies the bundle into the Steam folder and into Millennium.",
  Reinstalla: "Reinstall",
  Installa: "Install",
  "Verifica aggiornamenti": "Check updates",
  "Confronta il bundle locale con il repository remoto.":
    "Compares the local bundle with the remote repository.",
  Controlla: "Check",
  "Aggiornato": "Up to date",
  "Da aggiornare": "Update available",
  "Mai controllato": "Never checked",
  "Cartella plugin": "Plugin folder",
  "Apre su disco il bundle che l'app ha installato.":
    "Opens the bundle the app installed on disk.",
  Apri: "Open",
  "Sincronizza libreria": "Sync library",
  "Rilegge gli appmanifest di ogni libreria Steam.":
    "Re-reads the appmanifest of every Steam library.",
  Sincronizza: "Sync",
  "{n} giochi": "{n} games",
  "Ricarica copertine": "Reload covers",
  "Svuota la cache delle immagini e la ricostruisce.":
    "Empties the image cache and rebuilds it.",
  Ricarica: "Reload",
  "{n} copertine": "{n} covers",
  "Cartella dati": "Data folder",
  "Log, impostazioni e bundle del plugin locale.":
    "Logs, settings and the local plugin bundle.",
  Inietta: "Inject",
  "Aggancia la barra LuaTools alla pagina Steam via CEF.":
    "Attaches the LuaTools bar to the Steam page through CEF.",
  Agganciato: "Attached",
  Riavvia: "Restart",
  "Steam non trovato: imposta il percorso nelle impostazioni":
    "Steam not found: set the path in settings",
  "v{v}": "v{v}",

  // logs
  "Tutti i livelli": "All levels",
  Info: "Info",
  Successo: "Success",
  Errore: "Error",
  Esporta: "Export",
  Svuota: "Clear",
  "Filtra il testo dei log": "Filter log text",
  "Nessuna riga": "No lines",
  "Le operazioni dell'engine arrivano qui. Svuota i filtri se il log ha già contenuto.":
    "Engine operations land here. Clear the filters if the log already has lines.",
  "{n} mostrate": "{n} shown",

  // game card
  "Avvia il gioco": "Launch game",
  "Pagina store": "Store page",
  "Rimuovi lua": "Remove lua",
  Azioni: "Actions",

  // add dialog
  "Inserisci un AppID numerico o un link allo store":
    "Enter a numeric AppID or a store link",
  "Incolla l'AppID o il link della pagina Steam. LuaTools scarica la lua dal repository configurato e la deposita nella cartella del gioco.":
    "Paste the AppID or the Steam page link. LuaTools downloads the lua from the configured repository and drops it in the game folder.",
  "730 oppure https://store.steampowered.com/app/730":
    "730 or https://store.steampowered.com/app/730",
  "L'AppID compone l'URL del sorgente e la cartella di destinazione.":
    "The AppID builds the source URL and the destination folder.",
  "Avvia download": "Start download",

  // settings
  "Percorsi, sorgenti e comportamento dell'app.":
    "Paths, sources and app behaviour.",
  Salva: "Save",
  Generale: "General",
  Sorgenti: "Sources",
  Aspetto: "Appearance",
  Dati: "Data",
  "Percorso Steam": "Steam path",
  "Cartella di installazione": "Installation folder",
  "Rilevato: {path}": "Detected: {path}",
  "Non rilevato automaticamente. Indica la cartella che contiene steamapps.":
    "Not detected automatically. Point at the folder that contains steamapps.",
  Sfoglia: "Browse",
  "Chiudi nella tray": "Close to tray",
  "Il pulsante di chiusura nasconde la finestra invece di terminare l'app. Il loader la riapre al prossimo avvio.":
    "The close button hides the window instead of quitting. The loader reopens it on the next launch.",
  "Riavvia Steam dopo l'import": "Restart Steam after import",
  "Steam legge le dimensioni dei depot solo all'avvio: senza riavvio un gioco appena aggiunto resta a 0 B finché non riapri il client.":
    "Steam only reads depot sizes on startup: without a restart a freshly added game stays at 0 B until you reopen the client.",
  "Aggiornamento interfaccia": "UI refresh",
  "Ogni quanto la UI rilegge lo stato di Steam. Più basso è più reattivo, più alto pesa meno.":
    "How often the UI re-reads Steam's state. Lower is snappier, higher costs less.",
  Lingua: "Language",
  "Lingua dell'interfaccia. Il cambio si applica dopo Salva.":
    "Interface language. The switch applies after Save.",
  "Sorgenti e aggiornamenti": "Sources and updates",  "Template archivio lua": "Lua archive template",
  "Sorgenti multiple": "Multiple sources",
  "Un URL per riga, provati dall'alto verso il basso: vince la prima sorgente che consegna un pacchetto con chiavi vere. {appid} viene sostituito con l'AppID.":
    "One URL per line, tried top to bottom: the first source that hands over a package with real keys wins. {appid} is replaced with the AppID.",
  "{appid} viene sostituito con l'AppID del gioco richiesto.":
    "{appid} is replaced with the requested game's AppID.",
  "URL controllo aggiornamenti": "Update check URL",
  "Endpoint che espone il tag dell'ultima release del plugin.":
    "Endpoint that exposes the latest plugin release tag.",
  "URL API giochi": "Games API URL",
  "Base usata dal frontend Steam per interrogare lo stato delle lua.":
    "Base the Steam frontend uses to query lua state.",
  "Accedi con Discord": "Sign in with Discord",
  "Apre la finestra di accesso di lua.tools e tiene la sessione: da lì l'app scarica le lua che gli altri host non hanno, tipo i giochi appena usciti.":
    "Opens the lua.tools login window and keeps the session: from there the app downloads the luas the other hosts do not have, like just-released games.",
  "Collegato": "Connected",
  "Non collegato": "Not connected",
  Scollega: "Disconnect",
  "lua.tools collegato": "lua.tools connected",
  "Cookie di sessione": "Session cookie",
  "Solo se l'accesso automatico non funziona: incolla la riga Cookie presa dal browser. Lo salvi con Salva.":
    "Only if the automatic login does not work: paste the Cookie header taken from the browser. Saved with Save.",
  "Colore accento": "Accent colour",
  Predefinito: "Default",
  Animazioni: "Animations",
  "Transizioni di pagina, comparsa a cascata e bagliori sui pannelli.":
    "Page transitions, staggered reveals and panel glows.",
  "Sfocatura pannelli": "Panel blur",
  "Vetro smerigliato su pannelli, barra e menu. Spegnilo per un look più netto e meno GPU.":
    "Frosted glass on panels, the app bar and menus. Turn it off for a sharper, cheaper look.",
  "Immagini dell'app": "App images",
  "Le immagini vengono copiate nella cartella dati: puoi spostare o cancellare l'originale. Con uno sfondo attivo i pannelli diventano traslucidi.":
    "Images are copied into the data folder: you can move or delete the original. With a wallpaper the panels turn translucent.",
  Sfondo: "Wallpaper",
  "Riempie la finestra dietro l'interfaccia. PNG, JPG, WEBP, GIF, BMP o AVIF.":
    "Fills the window behind the interface. PNG, JPG, WEBP, GIF, BMP or AVIF.",
  Logo: "Logo",
  "Sostituisce l'icona in alto a sinistra. Meglio un PNG quadrato.":
    "Replaces the top-left icon. A square PNG works best.",
  Scegli: "Choose",
  Ripristina: "Reset",
  Archiviazione: "Storage",
  "Log, impostazioni e bundle del plugin.": "Logs, settings and the plugin bundle.",
  "Esporta log": "Export logs",
  "in ascolto": "listening",
  "non raggiungibile": "unreachable",
  Copiato: "Copied",
  Copia: "Copy",
  "L'endpoint resta su 127.0.0.1 e risponde solo a questa macchina.":
    "The endpoint stays on 127.0.0.1 and only answers this machine.",
  "0,5 secondi": "0.5 seconds",
  "0,7 secondi": "0.7 seconds",
  "1 secondo": "1 second",
  "2 secondi": "2 seconds",

  // store
  "I più giocati di sempre": "Most played of all time",
  "Titoli in evidenza, a rotazione. Clicca il banner e Steam apre la pagina del gioco.":
    "Featured titles, on rotation. Click the banner and Steam opens the game page.",
  "Apri su Steam": "Open on Steam",
  "In evidenza": "Featured",
  "Scorri i titoli": "Browse the titles",
  "Non è stato possibile caricare l'immagine": "The image could not be loaded",
  "Cerca qualsiasi gioco su Steam": "Search any game on Steam",
  "Ricerca in corso": "Searching",
  "Ripara dimensioni": "Repair sizes",
  "Rimette i manifest nei lua e riavvia Steam. Dice quanti giochi restano a 0 B e perché.":
    "Rewrites manifest pins into the luas and restarts Steam. Reports how many games are still 0 B, and why.",
  Ripara: "Repair",
  "Importa lua": "Import luas",
  "Trascina qui uno o più file .lua: l'app legge l'AppID, li mette in stplug-in e nel vault, poi riavvia Steam.":
    "Drop one or more .lua files here: the app reads the AppID, writes them to stplug-in and the vault, then restarts Steam.",
  "Trascina i file qui, o clicca per sceglierli":
    "Drop the files here, or click to pick them",
  "Puoi selezionarne quanti vuoi in una volta":
    "You can pick as many as you like at once",
  "Riavvia Steam dopo l'importazione": "Restart Steam after importing",
  "Importazione…": "Importing…",
  "Trascina solo file .lua": "Drop .lua files only",
  "Importate. Steam riparte con i giochi nuovi.":
    "Imported. Steam is restarting with the new games.",
  Manutenzione: "Maintenance",
  "Rimette i manifest nei lua e riavvia Steam.":
    "Writes the manifest pins back into the luas and restarts Steam.",
  Installato: "Installed",
  "Steam non risponde: mostro il catalogo locale":
    "Steam is not responding: showing the local catalogue",
  Risultati: "Results",
  Catalogo: "Catalogue",
  "Nessun gioco trovato": "No games found",
  "Prova con un altro titolo o un genere diverso.":
    "Try another title or a different genre.",

  // language gate
  "Scegli la lingua": "Choose your language",
  "Puoi cambiarla quando vuoi dalle impostazioni.":
    "You can change it later in settings.",
  Italiano: "Italian",
  Inglese: "English",
  Continua: "Continue",

  // splash
  "Preparo il banco": "Setting up",

  // denuvo
  Fix: "Fix",
  Online: "Online",
  "Nessun gioco con fix Online in libreria": "No game with an Online fix in library",
  "Nessun gioco con fix Denuvo in libreria": "No game with a Denuvo fix in library",
  "Qui trovi i giochi della libreria coperti dal fix Online di lua.tools.":
    "Library games covered by the lua.tools Online fix show up here.",
  "Non installato": "Not installed",
  "Lua attiva": "Lua active",
  Applicato: "Applied",
  "Scarica manifest": "Download manifest",
  "Scaricamento...": "Downloading...",
  "Applica fix": "Apply fix",
  "Riapplica fix": "Reapply fix",
  "Applicazione...": "Applying...",
  "Ripristina fix": "Revert fix",
  "Ripristino...": "Reverting...",
  "Installa il gioco da Steam per applicare il fix.":
    "Install the game from Steam to apply the fix.",
  "Nessun fix disponibile.": "No fix available.",
  "Scansione della libreria...": "Scanning the library...",
  "Accedi a lua.tools": "Sign in to lua.tools",
  "Accesso...": "Signing in...",
  "Nessun gioco Denuvo in libreria": "No Denuvo game in library",
  "I giochi installati o presenti in libreria che lua.tools copre con un fix Denuvo compaiono qui.":
    "Installed or library games that lua.tools covers with a Denuvo fix show up here.",
  "Accedi con Discord per scaricare manifest e fix Denuvo da lua.tools.":
    "Sign in with Discord to download Denuvo manifests and fixes from lua.tools.",
  "Scegli un gioco della tua libreria per scaricare e applicare i fix. Gli altri giochi del catalogo sono in grigio e non si possono aprire.":
    "Pick a game from your library to download and apply fixes. Other catalogue games are greyed out and cannot be opened.",
  "Prova con un altro titolo o un AppID.": "Try another title or AppID.",
  "Nella tua libreria": "In your library",
  "Catalogo lua.tools": "lua.tools catalogue",
  "Grigio: non in libreria, non cliccabile": "Grey: not in library, not clickable",
  "Mostra descrizione": "Show description",
  "Nascondi descrizione": "Hide description",
  "Fuori libreria": "Not in library",
  "Mostra altri": "Show more",
  Manifest: "Manifest",
  "Fix file": "Fix file",
  "Nessun gioco del catalogo in questa categoria.":
    "No catalogue game in this category.",

  Navigazione: "Navigation",

  // page eyebrows
  Cruscotto: "Dashboard",
  Raccolta: "Collection",
  Vetrina: "Storefront",
  Trasferimenti: "Transfers",
  Operazioni: "Operations",
  Diagnostica: "Diagnostics",
  Configurazione: "Configuration",
};

export function translate(lang: Lang, text: string, vars?: Record<string, string | number>) {
  let out = lang === "en" ? (EN[text] ?? text) : text;
  if (vars) {
    for (const [key, value] of Object.entries(vars)) {
      out = out.split(`{${key}}`).join(String(value));
    }
  }
  return out;
}

/** Count label with both plural forms. `count("en", 1, ...)` → "1 game". */
export function count(
  lang: Lang,
  n: number,
  itOne: string,
  itMany: string,
  enOne: string,
  enMany: string,
) {
  const word = n === 1 ? (lang === "en" ? enOne : itOne) : lang === "en" ? enMany : itMany;
  return `${n} ${word}`;
}

/** Rust answers commands and job phases with Italian text. This maps the ones
    the UI shows as feedback; anything unmatched passes through untouched, so a
    new backend message degrades to Italian instead of breaking. */
const ENGINE: [RegExp, string][] = [
  [
    /^Dimensioni: (\d+) a posto, (\d+) sistemati, (\d+) senza manifest, (\d+) senza chiave$/,
    "Sizes: $1 OK, $2 repaired, $3 with no manifest, $4 without a key",
  ],
  [/^Impostazioni salvate$/, "Settings saved"],
  [/^(\d+) lua importate: (.+)$/, "$1 luas imported: $2"],
  [/^Nessuna lua importata — (.+)$/, "No lua imported — $1"],
  [
    /^Nessuna sorgente ha un pacchetto per (\d+): (.+)$/,
    "No source has a package for $1: $2",
  ],
  [
    /^Import di (\d+) annullato: (.+), il gioco sarebbe a 0 B$/,
    "Import of $1 cancelled: $2, the game would stay at 0 B",
  ],
  [
    /^(.+) non ha un pacchetto verificato per (\d+)$/,
    "$1 has no verified package for $2",
  ],
  [
    /^Rimosso (\d+) dalla libreria \(lua (.+), voce (.+)\)$/,
    "Removed $1 from the library (lua $2, entry $3)",
  ],
  [/^Sincronizzazione in corso$/, "Sync in progress"],
  [/^Download avviato per (\d+)$/, "Download started for $1"],
  [/^Job (\d+) annullato$/, "Job $1 cancelled"],
  [/^Nuovo tentativo per (\d+)$/, "Retrying $1"],
  [/^Plugin rimosso$/, "Plugin removed"],
  [/^Plugin installato in (.+)$/, "Plugin installed in $1"],
  [/^Controllo aggiornamenti in corso$/, "Checking for updates"],
  [/^Steam non trovato: imposta il percorso prima$/, "Steam not found: set the path first"],
  [/^Steam non trovato$/, "Steam not found"],
  [/^Overlay iniettato in (.+)$/, "Overlay injected into $1"],
  [/^Iniezione non riuscita: (.+)$/, "Injection failed: $1"],
  [/^Riavvio di Steam in corso$/, "Restarting Steam"],
  [/^Steam non ha risposto: avvialo e riprova$/, "Steam did not answer: start it and try again"],
  [/^Impossibile aprire lo Store: Steam non risponde$/, "Cannot open the Store: Steam is not answering"],
  [/^Lua rimossa per (\d+)$/, "Lua removed for $1"],
  [/^Nessuna lua per (\d+)$/, "No lua for $1"],
  [/^Tipo di immagine non riconosciuto$/, "Unknown image type"],
  [/^Formato non supportato: usa PNG, JPG, WEBP, GIF, BMP o AVIF$/,
    "Unsupported format: use PNG, JPG, WEBP, GIF, BMP or AVIF"],
  [/^Cartella non creata: (.+)$/, "Folder not created: $1"],
  [/^Copia non riuscita: (.+)$/, "Copy failed: $1"],
  [/^Cache copertine svuotata \((\d+) voci\)$/, "Cover cache cleared ($1 entries)"],
  [/^Log svuotati$/, "Logs cleared"],
  [/^Log esportati in (.+)$/, "Logs exported to $1"],
  [/^Indirizzo API copiato$/, "API address copied"],
  [/^Archivio non valido: (.+)$/, "Invalid archive: $1"],
  [/^Archivio troppo grande dopo l'espansione$/, "Archive too large after expansion"],
  [/^L'archivio non conteneva file lua$/, "The archive contained no lua files"],
  [/^Inserisci un AppID numerico o un link allo store$/, "Enter a numeric AppID or a store link"],
  [/^In coda$/, "Queued"],
  [/^Controllo$/, "Checking"],
  [/^Download$/, "Download"],
  [/^Completato$/, "Completed"],
  [/^Fallito$/, "Failed"],
  [/^Annullato$/, "Cancelled"],
  [/^Overlay mai iniettato$/, "Overlay never injected"],
  [/^Lua attiva$/, "Lua active"],
  [/^Lua pronta$/, "Lua ready"],
  [/^Non installata$/, "Not installed"],
  [/^Senza lua$/, "No lua"],
  [/^accedi a lua\.tools per scaricare i contenuti Denuvo$/,
    "sign in to lua.tools to download Denuvo content"],
  [/^identificativo fix non valido$/, "invalid fix id"],
  [/^fix Denuvo non trovato per questo gioco$/, "Denuvo fix not found for this game"],
  [/^questo fix non offre un manifest$/, "this fix has no manifest"],
  [/^questo fix non contiene file da applicare$/, "this fix has no files to apply"],
  [/^gioco non installato: installalo da Steam prima di applicare il fix$/,
    "game not installed: install it from Steam before applying the fix"],
  [/^cartella del gioco non trovata$/, "game folder not found"],
  [/^nessun record del fix da ripristinare$/, "no fix record to revert"],
  [/^archivio fix non valido: (.+)$/, "invalid fix archive: $1"],
  [/^impossibile creare \.luatools-fix: (.+)$/, "cannot create .luatools-fix: $1"],
  [/^impossibile scrivere il record del fix: (.+)$/, "cannot write fix record: $1"],
  [/^Fix applicato parzialmente: (\d+) file non applicati \((\d+) applicati\)$/,
    "Fix partially applied: $1 files not applied ($2 applied)"],
  [/^Fix applicato: (\d+) file$/, "Fix applied: $1 files"],
  [/^Fix ripristinato: (\d+) ripristinati, (\d+) rimossi$/,
    "Fix reverted: $1 restored, $2 removed"],
  [/^Manifest installato: (\d+) file per (\d+)$/, "Manifest installed: $1 files for $2"],
  [/^Lua manifest installata per (\d+)$/, "Manifest lua installed for $1"],
  [/^il manifest scaricato non contiene una lua valida$/,
    "the downloaded manifest does not contain a valid lua"],
  [/^risposta Denuvo non valida: (.+)$/, "invalid Denuvo response: $1"],
  [/^risposta download non valida: (.+)$/, "invalid download response: $1"],
  [/^lua\.tools non ha questo contenuto$/, "lua.tools has no such content"],
  [/^sessione lua\.tools scaduta, rifai l'accesso$/,
    "lua.tools session expired, sign in again"],
  [/^lua\.tools non ha restituito il link di download$/,
    "lua.tools did not return the download link"],
  [/^download Denuvo fallito \(HTTP (\d+)\)$/, "Denuvo download failed (HTTP $1)"],
  [/^archivio Denuvo troppo grande$/, "Denuvo archive too large"],
];

export function localize(lang: Lang, text: string) {
  if (lang !== "en" || !text) return text;
  for (const [pattern, replacement] of ENGINE) {
    if (pattern.test(text)) return text.replace(pattern, replacement);
  }
  return text;
}

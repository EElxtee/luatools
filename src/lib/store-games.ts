export type StoreGame = {
  appid: number;
  title: string;
  tag: { it: string; en: string };
  /** Only the twelve features carry one: the banner needs a line, the grid doesn't. */
  tagline?: { it: string; en: string };
};

/** Curated showcase, not a live chart. Steam's CDN serves the art and the
    transparent title logos, so nothing is cached on disk and nothing goes
    stale in the repo. */
export const STORE_GAMES: StoreGame[] = [
  {
    appid: 730,
    title: "Counter-Strike 2",
    tagline: {
      it: "Spara, ricarica, ripeti. Il tattico che non invecchia.",
      en: "Shoot, reload, repeat. The tactical shooter that never ages.",
    },
    tag: { it: "Sparatutto tattico", en: "Tactical shooter" },
  },
  {
    appid: 1245620,
    title: "Elden Ring",
    tagline: {
      it: "Muori, impara, risorgi. L'Interregno non perdona.",
      en: "Die, learn, rise. The Lands Between do not forgive.",
    },
    tag: { it: "Action RPG", en: "Action RPG" },
  },
  {
    appid: 1091500,
    title: "Cyberpunk 2077",
    tagline: {
      it: "Night City promette tutto e non regala niente.",
      en: "Night City promises everything and gives nothing.",
    },
    tag: { it: "GDR open world", en: "Open-world RPG" },
  },
  {
    appid: 1086940,
    title: "Baldur's Gate 3",
    tagline: {
      it: "Un dado, mille destini, nessuna certezza.",
      en: "One die, a thousand fates, no guarantees.",
    },
    tag: { it: "GDR a turni", en: "Turn-based RPG" },
  },
  {
    appid: 271590,
    title: "Grand Theft Auto V",
    tagline: {
      it: "Los Santos: tre vite, zero regole.",
      en: "Los Santos: three lives, zero rules.",
    },
    tag: { it: "Azione open world", en: "Open-world action" },
  },
  {
    appid: 1174180,
    title: "Red Dead Redemption 2",
    tagline: {
      it: "Il West muore lento, e tu ci sei dentro.",
      en: "The West dies slowly, and you are inside it.",
    },
    tag: { it: "Avventura open world", en: "Open-world adventure" },
  },
  {
    appid: 990080,
    title: "Hogwarts Legacy",
    tagline: {
      it: "Scopri la magia prima che diventi leggenda.",
      en: "Discover the magic before it becomes legend.",
    },
    tag: { it: "GDR d'azione", en: "Action RPG" },
  },
  {
    appid: 413150,
    title: "Stardew Valley",
    tagline: {
      it: "Una fattoria, quattro stagioni, infiniti pomeriggi.",
      en: "One farm, four seasons, endless afternoons.",
    },
    tag: { it: "Simulazione", en: "Simulation" },
  },
  {
    appid: 105600,
    title: "Terraria",
    tagline: {
      it: "Scava più a fondo. C'è sempre un altro strato.",
      en: "Dig deeper. There is always another layer.",
    },
    tag: { it: "Sandbox", en: "Sandbox" },
  },
  {
    appid: 252490,
    title: "Rust",
    tagline: {
      it: "Nudo su una spiaggia. Costruisci o vieni costruito.",
      en: "Naked on a beach. Build or get built.",
    },
    tag: { it: "Survival", en: "Survival" },
  },
  {
    appid: 550,
    title: "Left 4 Dead 2",
    tagline: {
      it: "Quattro sopravvissuti, un'orda, nessuna pietà.",
      en: "Four survivors, one horde, no mercy.",
    },
    tag: { it: "Co-op horror", en: "Co-op horror" },
  },
  {
    appid: 292030,
    title: "The Witcher 3",
    tagline: {
      it: "Il bianco lupo cerca Ciri, il mondo cerca guai.",
      en: "The white wolf hunts Ciri, the world hunts trouble.",
    },
    tag: { it: "GDR", en: "RPG" },
  },
  {
    appid: 570,
    title: "Dota 2",
    tag: { it: "MOBA", en: "MOBA" },
  },
  {
    appid: 440,
    title: "Team Fortress 2",
    tag: { it: "Sparatutto a classi", en: "Class shooter" },
  },
  {
    appid: 620,
    title: "Portal 2",
    tag: { it: "Puzzle", en: "Puzzle" },
  },
  {
    appid: 400,
    title: "Portal",
    tag: { it: "Puzzle", en: "Puzzle" },
  },
  {
    appid: 220,
    title: "Half-Life 2",
    tag: { it: "FPS", en: "FPS" },
  },
  {
    appid: 70,
    title: "Half-Life",
    tag: { it: "FPS", en: "FPS" },
  },
  {
    appid: 4000,
    title: "Garry's Mod",
    tag: { it: "Sandbox", en: "Sandbox" },
  },
  {
    appid: 578080,
    title: "PUBG: Battlegrounds",
    tag: { it: "Battle royale", en: "Battle royale" },
  },
  {
    appid: 1172470,
    title: "Apex Legends",
    tag: { it: "Battle royale", en: "Battle royale" },
  },
  {
    appid: 359550,
    title: "Rainbow Six Siege",
    tag: { it: "Sparatutto tattico", en: "Tactical shooter" },
  },
  {
    appid: 1237970,
    title: "Titanfall 2",
    tag: { it: "Sparatutto", en: "Shooter" },
  },
  {
    appid: 1517290,
    title: "Battlefield 2042",
    tag: { it: "Sparatutto", en: "Shooter" },
  },
  {
    appid: 1085660,
    title: "Destiny 2",
    tag: { it: "Looter shooter", en: "Looter shooter" },
  },
  {
    appid: 553850,
    title: "Helldivers 2",
    tag: { it: "Co-op shooter", en: "Co-op shooter" },
  },
  {
    appid: 374320,
    title: "Dark Souls III",
    tag: { it: "Souls-like", en: "Souls-like" },
  },
  {
    appid: 814380,
    title: "Sekiro",
    tag: { it: "Azione", en: "Action" },
  },
  {
    appid: 489830,
    title: "Skyrim Special Edition",
    tag: { it: "GDR", en: "RPG" },
  },
  {
    appid: 377160,
    title: "Fallout 4",
    tag: { it: "GDR post-apocalittico", en: "Post-apocalyptic RPG" },
  },
  {
    appid: 892970,
    title: "Valheim",
    tag: { it: "Survival", en: "Survival" },
  },
  {
    appid: 526870,
    title: "Satisfactory",
    tag: { it: "Automazione", en: "Automation" },
  },
  {
    appid: 427520,
    title: "Factorio",
    tag: { it: "Automazione", en: "Automation" },
  },
  {
    appid: 255710,
    title: "Cities: Skylines",
    tag: { it: "Gestione", en: "Management" },
  },
  {
    appid: 281990,
    title: "Stellaris",
    tag: { it: "Strategia 4X", en: "4X strategy" },
  },
  {
    appid: 289070,
    title: "Civilization VI",
    tag: { it: "Strategia a turni", en: "Turn-based strategy" },
  },
  {
    appid: 236850,
    title: "Europa Universalis IV",
    tag: { it: "Grand strategy", en: "Grand strategy" },
  },
  {
    appid: 394360,
    title: "Hearts of Iron IV",
    tag: { it: "Grand strategy", en: "Grand strategy" },
  },
  {
    appid: 1145360,
    title: "Hades",
    tag: { it: "Roguelike", en: "Roguelike" },
  },
  {
    appid: 632470,
    title: "Disco Elysium",
    tag: { it: "GDR narrativo", en: "Narrative RPG" },
  },
  {
    appid: 268910,
    title: "Cuphead",
    tag: { it: "Run and gun", en: "Run and gun" },
  },
  {
    appid: 391540,
    title: "Undertale",
    tag: { it: "GDR", en: "RPG" },
  },
  {
    appid: 250900,
    title: "The Binding of Isaac",
    tag: { it: "Roguelike", en: "Roguelike" },
  },
  {
    appid: 588650,
    title: "Dead Cells",
    tag: { it: "Roguelike", en: "Roguelike" },
  },
  {
    appid: 1593500,
    title: "God of War",
    tag: { it: "Azione avventura", en: "Action adventure" },
  },
  {
    appid: 2050650,
    title: "Resident Evil 4",
    tag: { it: "Survival horror", en: "Survival horror" },
  },
  {
    appid: 2358720,
    title: "Black Myth: Wukong",
    tag: { it: "Action RPG", en: "Action RPG" },
  },
  {
    appid: 1623730,
    title: "Palworld",
    tag: { it: "Survival", en: "Survival" },
  },
  {
    appid: 1966720,
    title: "Lethal Company",
    tag: { it: "Co-op horror", en: "Co-op horror" },
  },
  {
    appid: 739630,
    title: "Phasmophobia",
    tag: { it: "Horror", en: "Horror" },
  },
  {
    appid: 945360,
    title: "Among Us",
    tag: { it: "Party", en: "Party" },
  },
  {
    appid: 322330,
    title: "Don't Starve Together",
    tag: { it: "Survival", en: "Survival" },
  },
  {
    appid: 294100,
    title: "RimWorld",
    tag: { it: "Gestione", en: "Management" },
  },
  {
    appid: 227300,
    title: "Euro Truck Simulator 2",
    tag: { it: "Simulazione", en: "Simulation" },
  },
  {
    appid: 244210,
    title: "Assetto Corsa",
    tag: { it: "Racing", en: "Racing" },
  },
  {
    appid: 1551360,
    title: "Forza Horizon 5",
    tag: { it: "Racing", en: "Racing" },
  },
  {
    appid: 359320,
    title: "Elite Dangerous",
    tag: { it: "Simulazione spaziale", en: "Space sim" },
  },
  {
    appid: 1222670,
    title: "The Sims 4",
    tag: { it: "Simulazione", en: "Simulation" },
  },
  {
    appid: 291550,
    title: "Brawlhalla",
    tag: { it: "Picchiaduro", en: "Fighting" },
  },
  {
    appid: 238960,
    title: "Path of Exile",
    tag: { it: "Action RPG", en: "Action RPG" },
  },
];

/** The banner rotates these; order is the rotation order. */
export const FEATURED = STORE_GAMES.filter((game) => game.tagline);

/** Wide hero art, 1920×620. */
export function heroArt(appid: number) {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_hero.jpg`;
}

/** The store header capsule; the grid's fallback background. */
export function capsuleArt(appid: number) {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`;
}

/** The transparent title logo in the game's own typeface. Not every app has
    one, so every <img> that uses it needs a text fallback. */
export function logoArt(appid: number) {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/logo.png`;
}

export function storeLink(appid: number) {
  return `https://store.steampowered.com/app/${appid}`;
}

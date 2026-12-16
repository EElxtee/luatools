// Writes the updater manifest that tauri-plugin-updater polls.
//
//   node scripts/release.mjs <base-url> [notes]
//
// Picks the newest setup.exe in the NSIS output folder, reads the .sig that
// `tauri build` produced next to it, and emits releases/latest.json with the
// version from tauri.conf.json. Upload the installer, the .sig and this file
// to <base-url> and every install updates itself on next launch.

import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nsIs = join(root, "src-tauri", "target", "release", "bundle", "nsis");

const baseUrl = (process.argv[2] ?? "").replace(/\/+$/, "");
if (!baseUrl) {
  console.error("usage: node scripts/release.mjs <base-url> [notes]");
  process.exit(1);
}
const notes = process.argv[3] ?? "";

const conf = JSON.parse(readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8"));
const version = conf.version;

const installer = readdirSync(nsIs)
  .filter((name) => name.endsWith("-setup.exe"))
  .map((name) => ({ name, at: statSync(join(nsIs, name)).mtimeMs }))
  .sort((a, b) => b.at - a.at)[0];

if (!installer) {
  console.error(`no setup.exe in ${nsIs} - run \`npm run tauri build\` first`);
  process.exit(1);
}

const sig = readFileSync(join(nsIs, `${installer.name}.sig`), "utf8").trim();
const manifest = {
  version,
  notes,
  pub_date: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  platforms: {
    "windows-x86_64": { signature: sig, url: `${baseUrl}/${installer.name}` },
  },
};

mkdirSync(join(root, "releases"), { recursive: true });
writeFileSync(join(root, "releases", "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`releases/latest.json -> ${version} (${installer.name})`);

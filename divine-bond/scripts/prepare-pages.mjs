import { readFile, writeFile } from "node:fs/promises";
const base = process.env.PAGES_BASE_PATH || "/";
const path = "dist/manifest.json";
const manifest = JSON.parse(await readFile(path, "utf8"));
manifest.icon = manifest.action.icon = base + "egg.svg";
manifest.action.popover = base + "index.html";
await writeFile(path, JSON.stringify(manifest, null, 2) + "\n");

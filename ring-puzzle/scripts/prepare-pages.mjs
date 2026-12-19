import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const basePath = process.env.PAGES_BASE_PATH || "/";
const base = `/${basePath.replace(/^\/+|\/+$/g, "")}/`.replace(/^\/\/$/, "/");
const manifestPath = resolve("dist", "manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const buildId = process.env.GITHUB_SHA || process.env.BUILD_ID || `local-${Date.now()}`;

manifest.icon = `${base}puzzle-icon.svg`;
manifest.action.icon = `${base}puzzle-icon.svg`;
manifest.action.popover = `${base}index.html`;
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
await writeFile(resolve("dist", "build-info.json"), `${JSON.stringify({ id: buildId })}\n`, "utf8");
await writeFile(resolve("dist", ".nojekyll"), "", "utf8");

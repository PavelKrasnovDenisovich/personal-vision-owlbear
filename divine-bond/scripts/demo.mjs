// Run after the Pages build. Keep the offline copy outside the published bundle.
import { readFile, writeFile } from "node:fs/promises";
const base = process.env.PAGES_BASE_PATH || "/";
const file = url => readFile("dist/" + url.slice(base.length), "utf8");
let page = await readFile("dist/index.html", "utf8");
const js = await file(page.match(/<script[^>]+src="([^"]+)"/)[1]);
const css = await file(page.match(/<link[^>]+href="([^"]+)"/)[1]);
const png = await readFile("dist/portraits.png", "base64");
page = page.replace(/<link[^>]+>/, () => "<style>" + css.replaceAll(base + "portraits.png", "data:image/png;base64," + png) + "</style>")
  .replace(/<script[^>]+><\/script>/, () => '<script type="module">' + js + '</script>');
await writeFile("../../Дети Астрала — демо.html", page);

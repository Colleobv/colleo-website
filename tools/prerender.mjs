// Zet de tekst van de homepagina rechtstreeks in index.html (tussen PRERENDER-markeringen),
// zodat Google ze leest zonder JavaScript uit te voeren. Bezoekers merken niets: React tekent de pagina daarna opnieuw.
// Draait automatisch via GitHub Actions (.github/workflows/prerender.yml) na elke wijziging aan index.html.
// Handmatig: npm i playwright && npx playwright install chromium && node tools/prerender.mjs
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const START = "<!--PRERENDER-->", EINDE = "<!--/PRERENDER-->";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2" };

const server = http.createServer((req, res) => {
  const pad = decodeURIComponent(req.url.split("?")[0]);
  try {
    const f = join(ROOT, pad === "/" ? "index.html" : pad);
    const data = readFileSync(f);
    res.writeHead(200, { "Content-Type": TYPES[extname(f)] || "application/octet-stream" });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
}).listen(0);
const poort = server.address().port;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto(`http://localhost:${poort}/index.html`);
await page.waitForSelector("#root h1", { timeout: 15000 });
await page.waitForTimeout(1500);
let html = await page.evaluate(() => {
  const r = document.getElementById("root").cloneNode(true);
  r.querySelectorAll(".nav-burger").forEach((e) => e.remove()); // menu.js voegt die zelf toe
  r.querySelectorAll("[data-menu]").forEach((e) => e.removeAttribute("data-menu"));
  return r.innerHTML;
});
await browser.close(); server.close();

const bron = readFileSync(join(ROOT, "index.html"), "utf8");
const nieuw = bron.replace(new RegExp(`<div id="root">${START}[\\s\\S]*?${EINDE}</div>|<div id="root"></div>`), `<div id="root">${START}${html}${EINDE}</div>`);
if (nieuw === bron) { console.log("Geen wijziging."); process.exit(0); }
writeFileSync(join(ROOT, "index.html"), nieuw);
console.log("index.html bijgewerkt (" + html.length + " tekens).");

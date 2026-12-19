// Draws web/public/og.png (1200 x 630), the picture a shared link shows. Run: node scripts/make-og.mjs
// It needs Chrome (or Edge, Brave, Chromium; set CHROME_PATH). The picture is the app's own palette and a board with
// words only: no amount, no claim about what a person is owed.
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const candidates = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));
if (!executablePath) {
  console.error("No browser found. Set CHROME_PATH to a Chrome, Edge or Chromium executable.");
  process.exit(1);
}
const font = readFileSync(resolve(root, "web/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2")).toString("base64");
const tokens = readFileSync(resolve(root, "web/src/tokens.css"), "utf8");
const tok = (name) => tokens.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))[1];
const [paper, night, raised, sodium, haze] = ["--paper", "--night", "--night-raised", "--sodium", "--haze"].map(tok);

const tiles = (word) => [...word].map((c) => `<i>${c}</i>`).join("");
const html = `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Inter;src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:100 900}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;background:${paper};color:${night};font-family:Inter,sans-serif;padding:64px 72px;display:flex;flex-direction:column;justify-content:space-between}
.brand{display:flex;align-items:center;gap:20px;font-weight:700;font-size:44px}
.brand svg{width:72px;height:72px}
h1{font-size:68px;line-height:1.1;font-weight:800;max-width:900px}
.board{background:${night};border-radius:16px;padding:28px 32px;display:flex;gap:36px}
.board b{display:flex;gap:6px}
i{font-style:normal;background:${raised};color:${sodium};font-weight:700;font-size:40px;width:44px;height:62px;display:grid;place-items:center;border-radius:5px}
p{font-size:26px;color:${haze}}
</style>
<div class="brand"><svg viewBox="0 0 36 36"><path d="M10 0h16a10 10 0 0 1 10 10v5.5a2.5 2.5 0 0 0 0 5V26a10 10 0 0 1-10 10H10A10 10 0 0 1 0 26v-5.5a2.5 2.5 0 0 0 0-5V10A10 10 0 0 1 10 0Z" fill="${sodium}"/><text x="18" y="25.5" text-anchor="middle" font-size="21" font-weight="800" fill="${night}" font-family="Inter">R</text></svg>Raasta</div>
<h1>Flight cancelled or delayed? Check it against India's DGCA rules.</h1>
<div><div class="board"><b>${tiles("CANCELLED")}</b><b>${tiles("DELAYED")}</b></div></div>
<p>Rules decide, not AI. Domestic flights and supported airlines only.</p>`;

const browser = await puppeteer.launch({ executablePath, headless: true });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 630 });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: resolve(root, "web/public/og.png"), type: "png" });
  console.log("wrote web/public/og.png");
} finally {
  await browser.close();
}

// "Open in Gmail" in a real (headless) Chrome, on the built app: a pasted IndiGo message, a pasted Air India message and
// a sample, each taken to the screen with the button, the link read, the button clicked and the address of the tab it
// opens recorded. Gmail itself is never reached: the browser is told to resolve mail.google.com to nowhere, so the tab
// opens at the exact address and fails to load it. Nothing is sent to anyone. The letters are invented.
//
//   node scripts/gmail-e2e.mjs            builds the app and checks the production build (no dev switch)
//   node scripts/gmail-e2e.mjs --dev you@example.com    runs the dev server with PRAAPYA_DEV_GMAIL_TO set
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, createServer, preview } from "vite";
import puppeteer from "puppeteer-core";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
const web = join(root, "web");
const args = process.argv.slice(2);
const devTo = args.includes("--dev") ? args[args.indexOf("--dev") + 1] : "";

const chrome = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].filter(Boolean).find((p) => existsSync(p));
if (!chrome) throw new Error("No Chrome found; set CHROME_PATH");

let out = "";
let server;
if (devTo) {
  process.env.PRAAPYA_DEV_GMAIL_TO = devTo;
  server = await createServer({ root: web, configFile: join(web, "vite.config.ts"), logLevel: "silent", server: { port: 5191, strictPort: true } });
  await server.listen();
} else {
  out = mkdtempSync(join(tmpdir(), "praapya-gmail-"));
  await build({ root: web, configFile: join(web, "vite.config.ts"), logLevel: "silent", build: { outDir: out, emptyOutDir: true } });
  server = await preview({ root: web, configFile: join(web, "vite.config.ts"), logLevel: "silent", build: { outDir: out }, preview: { port: 5192, strictPort: true } });
}
const base = devTo ? "http://127.0.0.1:5191" : "http://127.0.0.1:5192";

const d = new Date(Date.now() + 86400000);
const pad = (n) => String(n).padStart(2, "0");
const iso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day = `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]}`;

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox", "--host-resolver-rules=MAP mail.google.com ~NOTFOUND, MAP accounts.google.com ~NOTFOUND"] });
const seen = [];
browser.on("targetcreated", (t) => seen.push(t.url()));
browser.on("targetchanged", (t) => seen.push(t.url()));

async function setText(page, selector, text) {
  await page.waitForSelector(selector);
  await page.$eval(selector, (el, v) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, text);
}
const clickText = (page, sel, re) => page.evaluate((s, r) => { const b = [...document.querySelectorAll(s)].find((e) => new RegExp(r).test(e.textContent)); if (!b) throw new Error("no " + s + " " + r); b.click(); }, sel, re);

async function claimFor(message, name) {
  const page = await browser.newPage();
  await page.goto(base + "/paste", { waitUntil: "load" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "load" });
  await setText(page, "#message", message);
  await page.click(".pp__go:not([disabled])");
  await page.waitForFunction(() => location.pathname === "/check");
  await setText(page, "#f-arr", `${iso}T08:50`);
  await setText(page, "#f-told", `${iso}T02:40`);
  await page.click(".choice__opt");
  await page.click("main button.btn--primary:not([disabled])");
  await page.waitForFunction(() => location.pathname === "/result");
  await page.goto(base + "/claim", { waitUntil: "load" }).catch(() => undefined);
  return { page, name };
}

async function report(label, page, afterName) {
  if (afterName) await setText(page, "#f-name", afterName);
  await page.waitForSelector("a.btn[href^='https://mail.google.com/']");
  const info = await page.evaluate(() => {
    const a = document.querySelector("a.btn[href^='https://mail.google.com/']");
    const gmail = a.closest(".gmail");
    return { href: a.href, target: a.target, rel: a.rel, notes: [...gmail.querySelectorAll("p")].map((p) => p.textContent.trim()), sourceLinks: [...gmail.querySelectorAll("a:not(.btn)")].map((l) => l.href) };
  });
  if (process.env.GMAIL_SHOTS) {
    await page.setViewport({ width: 360, height: 800 });
    await page.$eval(".gmail", (el) => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: join(process.env.GMAIL_SHOTS, `gmail-${label.split(",")[0].replace(/\W+/g, "-").toLowerCase()}.png`) });
  }
  seen.length = 0;
  await page.click("a.btn[href^='https://mail.google.com/']");
  await new Promise((r) => setTimeout(r, 1500));
  const opened = seen.find((u) => u.startsWith("https://mail.google.com/")) ?? null;
  const u = new URL(info.href);
  console.log(`\n=== ${label}`);
  console.log("link target/rel      :", info.target, "/", info.rel);
  console.log("To                   :", JSON.stringify(u.searchParams.get("to")));
  console.log("Subject              :", JSON.stringify(u.searchParams.get("su")));
  console.log("Body first line      :", JSON.stringify((u.searchParams.get("body") ?? "").split("\n")[0]), `(${(u.searchParams.get("body") ?? "").length} characters)`);
  console.log("URL length           :", info.href.length);
  console.log("notes on the page    :", info.notes);
  console.log("source links         :", info.sourceLinks);
  console.log("tab opened at same URL:", opened === info.href ? "yes, exactly" : `NO: ${opened}`);
  console.log("EXACT URL            :", info.href);
  return info;
}

try {
  const indigo = await claimFor(`Dear Customer, due to operational reasons your flight 6E 2134 DEL–BLR on ${day}, scheduled 06:00, stands cancelled. Please visit goindigo.in to rebook or request a refund.`);
  await report("IndiGo, pasted message (customer care)", indigo.page, "Priya Sharma");

  const ai = await claimFor(`Air India: your flight AI 101 DEL–BOM on ${day}, scheduled 06:00, stands cancelled due to operational reasons. Please visit airindia.com to rebook or request a refund.`);
  await report("Air India, pasted message (customer care is a portal: no email)", ai.page, "Priya Sharma");

  // A letter too long for a link: a very long name makes one (the name goes into the letter). Gmail should open with only
  // To and the subject, and the whole letter should be on the clipboard.
  const long = await claimFor(`Dear Customer, due to operational reasons your flight 6E 2134 DEL–BLR on ${day}, scheduled 06:00, stands cancelled.`);
  await browser.defaultBrowserContext().overridePermissions(base, ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
  const longName = "प्रिया शर्मा ".repeat(120);
  const info = await report("IndiGo, a letter too long for a link (long Devanagari name)", long.page, longName);
  await new Promise((r) => setTimeout(r, 300));
  await long.page.bringToFront();
  const clip = await long.page.evaluate(() => navigator.clipboard.readText().catch((e) => "READ FAILED: " + e.message));
  const status = await long.page.evaluate(() => document.querySelector(".gmail [role=status]")?.textContent ?? null);
  console.log("body parameter in link:", new URL(info.href).searchParams.has("body") ? "PRESENT (wrong)" : "absent (right)");
  console.log("clipboard start:", JSON.stringify(clip.slice(0, 90)));
  console.log("clipboard holds a letter ending in the name:", clip.includes("Dear IndiGo team") && clip.includes(longName.trim()), `(${clip.length} characters)`);
  console.log("status shown          :", status);

  const sample = await browser.newPage();
  await sample.goto(base + "/paste", { waitUntil: "load" });
  await sample.evaluate(() => localStorage.clear());
  await sample.reload({ waitUntil: "load" });
  await (await sample.$$(".pp__samples .chip"))[0].click();
  await sample.waitForFunction(() => location.pathname === "/check");
  await sample.waitForSelector(".confirm__side .btn:not([disabled])");
  await sample.click(".confirm__side .btn:not([disabled])");
  await sample.waitForFunction(() => location.pathname === "/result");
  await report("Sample 1 (result screen, letter preview)", sample);
} finally {
  await browser.close();
  await server.close?.();
  if (out) rmSync(out, { recursive: true, force: true });
}

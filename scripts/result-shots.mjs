// Saves a full-page picture of the result screen for three cases (a cancellation, a delay with nothing owed, a refusal:
// a cancellation for weather, which pays no cash), in English and Hindi, at 1280 and 360 px, and prints the page height.
//   node scripts/result-shots.mjs docs/screens/result-after
// If the page has an element marked data-first-screen-end, the script also prints where it ends (the answer, the
// either/or block and the airport steps are meant to end above 800 px at 1280 wide and within two screens at 360).
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { buildAndServe, findBrowser, openPage, setText } from "./design-audit.mjs";

const out = process.argv[2] ?? "docs/screens/result";
mkdirSync(out, { recursive: true });
const served = await buildAndServe();
const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args: ["--no-sandbox"] });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const d = new Date(Date.now() + 86400000);
const day = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

async function sample(page, base, i) {
  await page.goto(base + "/paste", { waitUntil: "load" });
  await page.evaluate(() => localStorage.removeItem("praapya.claim.v2"));
  await page.reload({ waitUntil: "load" });
  const chips = await page.$$(".pp__samples .chip");
  await chips[i].click();
  await page.waitForFunction(() => location.pathname === "/check");
  await page.waitForSelector(".confirm__side .btn:not([disabled])");
  await page.click(".confirm__side .btn:not([disabled])");
  await page.waitForFunction(() => location.pathname === "/result");
}

const cases = {
  cancellation: (page, base) => sample(page, base, 0),
  "nothing-owed-delay": (page, base) => sample(page, base, 2),
  refusal: async (page, base) => {
    await page.goto(base + "/paste", { waitUntil: "load" });
    await page.evaluate(() => localStorage.removeItem("praapya.claim.v2"));
    await page.reload({ waitUntil: "load" });
    await setText(page, "#message", `Dear Customer, due to bad weather your flight 6E 2134 DEL–BLR on ${day}, scheduled 06:00, stands cancelled. Please visit goindigo.in to rebook or request a refund.`);
    await page.click(".pp__go:not([disabled])");
    await page.waitForFunction(() => location.pathname === "/check");
    await setText(page, "#f-arr", `${iso}T08:50`);
    await setText(page, "#f-told", `${iso}T02:40`);
    await page.click(".choice__opt");
    await page.click("main button.btn--primary:not([disabled])");
    await page.waitForFunction(() => location.pathname === "/result");
  },
};

const rows = [];
try {
  for (const lang of ["en", "hi"]) {
    for (const width of [1280, 360]) {
      const problems = [];
      const page = await openPage(browser, served.base, lang, width, problems);
      for (const [name, run] of Object.entries(cases)) {
        await run(page, served.base);
        await page.evaluate(() => new Promise((r) => setTimeout(r, 400)));
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        const first = await page.evaluate(() => {
          const el = document.querySelector("[data-first-screen-end]");
          return el ? Math.round(el.getBoundingClientRect().bottom + window.scrollY) : null;
        });
        await page.screenshot({ path: join(out, `${lang}-${width}-${name}.png`), fullPage: true });
        rows.push(`${lang} ${width} ${name}: page height ${height} px${first ? `, first-screen content ends at ${first} px` : ""}`);
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
  served.close();
}
console.log(rows.join("\n"));
process.exit(0);

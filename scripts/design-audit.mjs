// The design audit. Builds the app, serves the build, opens it in a headless Chromium and checks the rendered
// screens (not the source) against the rules below, at 360 px and 1280 px wide, in English and in Hindi. Prints every
// finding and exits 1 if there is any. Run it with `npm run audit`.
//
//   npm run audit                 the whole audit
//   npm run audit -- --width 360  one width (360 or 1280); also --lang en|hi, --screen <part of a screen name>
//   npm run audit:self-test       puts one known violation of every rule into a page and checks the audit reports it
//   npm run audit -- --verbose    also print the notes (see "Notes, not findings")
//   npm run audit -- --screenshots docs/screens    also save a picture of the start, confirm, result, counter card and
//                                 How it decides screens, at each width and language, as <lang>-<width>-<screen>.png
//
// A browser is needed (Chrome, Edge, Brave or Chromium). It is looked for in the usual places; set CHROME_PATH to
// use another one. Nothing is downloaded and the app's own code is not touched.
//
// WHAT IT CHECKS (each finding names the rule, the element, the screen, the language and the width)
//
//  touch-target       Every visible link, button, select, text field, fold header and radio choice is at least 44 px
//                     wide and 44 px high (--target). A link inside a sentence is exempt (it has no box of its own to size).
//  horizontal-scroll  The page is no wider than the window (documentElement and body), and no visible element reaches
//                     past the window's edge unless it sits in a box that scrolls or clips it on purpose.
//  contrast           Text is at least 4.5 to 1 against its background (3 to 1 for large text: 24 px, or 18.66 px and
//                     bold), WCAG's formula. The background is the real stacked colour behind the text, with
//                     transparency and opacity worked out. Disabled controls and the opening scene are not checked.
//  palette            Sodium orange is never text on a light surface; Haze grey and Verified green are never text on
//                     Fog (web/src/tokens.css: "Haze and Verified are for the cream page and cards only").
//  shadow             A box-shadow is none, one of the two tokens (--shadow-card, --shadow-soft), a ring (0 0 0 Npx) or
//                     an inset. No text-shadow. No drop-shadow filter. Pseudo-elements are checked too.
//  corner             A corner is at most 28 px, or fully round (a pill or a circle). Nothing in between.
//  tile-unit          A board tile holds one character, or one whole Devanagari word. Never two Latin characters, a
//                     lowercase letter, a Devanagari tile that starts with a vowel sign or ends in a virama (a conjunct
//                     torn apart), or a mix of scripts.
//  tile-fit           Every tile lies inside its board, its text fits inside the tile, and no tile overlaps another.
//  claim-label        Every claim line (a row of "What applies", a "Why" line, a "Do this now" step, a "What you can still do"
//                     item, a counter-card block or quote, a "How it decides" step, a "What decides it" fact or change) has a
//                     label: rule, from your message, Praapya's suggestion, evidence or not covered (.kind[data-kind]).
//  tile-text          A board tile's text is at least 11 px (CONFIG.minTileText).
//  board              A board's tiles are the board's own colours (Night board, Sodium tiles on Night raised; or
//                     the light board's Night on White), the tiles are hidden from screen readers (aria-hidden), and the
//                     board carries the same words as an aria-label (the board is role="img") or as plain text.
//  page-error         The page threw an error, logged a console error or a request failed while the audit was on it.
//
// WHAT IT DOES NOT CHECK: anything that needs a person (is the wording right, is the amount right, does a Deadline-red
// date really mean a deadline); the opening scene (design/praapya-landing-intro.html, held identical by a test);
// text drawn by ::before/::after; text over a background image or gradient (listed as a note); motion (the audit
// runs with reduced motion on, so it is deterministic); any browser other than Chromium.
//
// SCREENS: landing, paste, paste with a message that is not a flight, the Confirm screen, the result for each of
// the Confirm screen a sample lands on, the result for each of the three samples (every fold opened), the counter card, the claim letter, the reason request, the reply reader, follow-up (after
// a claim is recorded), a route that leaves India, how it decides, the days list and one replay day. Setup is done
// through the real screens (the sample chips, the Paste box, the letter's name field).
//
// NOTE ON THE LOOK: the first design had no shadows and square corners. The 19 Dec redesign (see tests/design-rules.test.ts)
// replaced that with rounded cards and two soft shadow tokens, so the shadow and corner rules above are the rules the
// app holds now (shadow: the two tokens, rings and insets; corners: up to 28 px or fully round). To audit a different look, change the two constants in `CONFIG`.

import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import puppeteer from "puppeteer-core";
import { ensureWebDeps } from "./ensure-web-deps.mjs";

const repo = resolve(fileURLToPath(new URL("..", import.meta.url)));

export const CONFIG = {
  widths: [360, 1280],
  langs: ["en", "hi"],
  /** The smallest touch target, in px (the --target token). */
  minTarget: 44,
  /** Corners above this are an error unless the shape is fully round. */
  maxRadius: 28,
  /** Contrast ratios (WCAG AA). */
  minContrast: 4.5,
  minContrastLarge: 3,
  /** The smallest text on a board tile, in px. */
  minTileText: 11,
};

// ------------------------------------------------------------------------------------------------ the browser side

/**
 * Runs inside the page. Self-contained: it can use nothing from outside this function, because it is sent to the
 * browser as source. Returns { findings: [{rule, where, detail}], notes: [string] }.
 */
function auditPage(cfg) {
  const findings = [];
  const notes = [];
  const root = document.documentElement;

  // ---- helpers
  const describe = (el) => {
    if (!el || !el.tagName) return "(page)";
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((c) => "." + c).join("") : "";
    const st = el.getAttribute && el.getAttribute("data-st") ? `[data-st=${el.getAttribute("data-st")}]` : "";
    const text = (el.textContent || el.getAttribute("aria-label") || el.getAttribute("placeholder") || "").replace(/\s+/g, " ").trim().slice(0, 28);
    return el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + cls + st + (text ? ` "${text}"` : "");
  };
  const add = (rule, el, detail) => findings.push({ rule, where: describe(el), detail });
  const hidden = (el) => !!el.closest(".visually-hidden, [hidden], [inert], .intro");
  const rectOf = (el) => el.getBoundingClientRect();
  const shown = (el) => {
    const cs = getComputedStyle(el);
    const r = rectOf(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && !hidden(el);
  };
  const px = (v) => parseFloat(v) || 0;

  // colours: [r, g, b, a] with r, g, b in 0..255 and a in 0..1
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const parse = (css) => {
    let m = css.match(/^rgba?\(([^)]+)\)$/);
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
      return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
    }
    m = css.match(/^color\(srgb ([^)]+)\)$/);
    if (m) {
      const p = m[1].split(/[\s/]+/).filter(Boolean).map(parseFloat);
      return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1];
    }
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000";
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const over = (fg, bg) => {
    const a = fg[3];
    return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
  };
  const lum = (c) => {
    const f = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = (a, b) => {
    const [hi, lo] = lum(a) >= lum(b) ? [a, b] : [b, a];
    return (lum(hi) + 0.05) / (lum(lo) + 0.05);
  };
  const near = (a, b, t = 2) => Math.abs(a[0] - b[0]) <= t && Math.abs(a[1] - b[1]) <= t && Math.abs(a[2] - b[2]) <= t;
  const token = (name) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    document.body.appendChild(probe);
    const c = parse(getComputedStyle(probe).color);
    probe.remove();
    return c;
  };
  const SODIUM = token("--sodium");
  const HAZE = token("--haze");
  const VERIFIED = token("--verified");
  const FOG = token("--fog");
  const DEADLINE = token("--deadline");
  // "On the dark ink": a backdrop as dark as Night raised (a dimmed board row mixes two of the dark tokens).
  const DARK = lum(token("--night-raised")) * 1.5;
  const WHITE = token("--white");
  const NIGHT = token("--night");

  /**
   * The colour behind an element's text: every ancestor's background laid down in order, opacity included. Where a
   * gradient sits behind the text, `variants` has the backdrop for each of the gradient's colour stops, so the text can
   * be held to the worst of them. `unmeasured` is set when a background image has no colour stops to read.
   */
  const stack = (el) => {
    const chain = [];
    for (let e = el; e; e = e.parentElement) chain.unshift(e);
    // A tile's seam is a 1 px gradient line; it does not change the colour behind the letter.
    const images = chain.filter((e) => getComputedStyle(e).backgroundImage !== "none" && !e.matches(".board__tile, .flap__tile"));
    const target = images[images.length - 1] || null;
    const run = (stop) => {
      let backdrop = [255, 255, 255, 1];
      let opacity = 1;
      for (const e of chain) {
        const cs = getComputedStyle(e);
        opacity *= parseFloat(cs.opacity);
        const bg = parse(cs.backgroundColor);
        if (bg[3] * opacity > 0) backdrop = over([bg[0], bg[1], bg[2], bg[3] * opacity], backdrop);
        if (stop && e === target && stop[3] > 0) backdrop = over([stop[0], stop[1], stop[2], stop[3] * opacity], backdrop);
      }
      return { backdrop, opacity };
    };
    const base = run(null);
    const stops = target ? (getComputedStyle(target).backgroundImage.match(/rgba?\([^)]*\)|color\([^)]*\)|transparent/g) || []).map((x) => (x === "transparent" ? [0, 0, 0, 0] : parse(x))) : [];
    return { backdrop: base.backdrop, opacity: base.opacity, variants: stops.map((st) => run(st).backdrop), unmeasured: target && stops.length === 0 ? target : null };
  };

  const all = [...document.body.querySelectorAll("*")].filter((el) => !["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "PATH", "TITLE"].includes(el.tagName.toUpperCase()) && !el.closest("svg"));
  const vis = all.filter(shown);

  // ---- touch-target
  const interactive = 'a[href], button, select, textarea, summary, [role="button"], [role="link"], input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]):not([type="file"]), label:has(> input[type="radio"]), label:has(> input[type="checkbox"])';
  for (const el of vis) {
    if (!el.matches(interactive)) continue;
    if (el.matches("a") && getComputedStyle(el).display === "inline") {
      const parent = el.parentElement;
      const around = parent ? (parent.textContent || "").replace(el.textContent || "", "").trim() : "";
      if (around.length > 0) continue; // a link inside a sentence
    }
    const r = rectOf(el);
    if (r.width < cfg.minTarget - 0.5 || r.height < cfg.minTarget - 0.5) add("touch-target", el, `${Math.round(r.width)} x ${Math.round(r.height)} px, needs ${cfg.minTarget} x ${cfg.minTarget}`);
  }

  // ---- horizontal-scroll
  const vw = root.clientWidth;
  if (root.scrollWidth > vw + 1) add("horizontal-scroll", root, `the page is ${root.scrollWidth} px wide in a ${vw} px window`);
  if (document.body.scrollWidth > vw + 1) add("horizontal-scroll", document.body, `the body is ${document.body.scrollWidth} px wide in a ${vw} px window`);
  const clipped = (el) => {
    for (let e = el.parentElement; e && e !== document.body && e !== root; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.overflowX !== "visible") return true;
    }
    return false;
  };
  for (const el of vis) {
    const r = rectOf(el);
    if ((r.right > vw + 1 || r.left < -1) && !clipped(el) && getComputedStyle(el).position !== "fixed") {
      // Report the outermost element that overshoots, not every child inside it.
      if (el.parentElement && shown(el.parentElement) && (rectOf(el.parentElement).right > vw + 1 || rectOf(el.parentElement).left < -1) && el.parentElement !== document.body) continue;
      add("horizontal-scroll", el, `reaches x = ${Math.round(r.left)}..${Math.round(r.right)} in a ${vw} px window`);
    }
  }

  // ---- contrast and palette (text)
  const checkText = (el, color, label, fontSize, fontWeight) => {
    const { backdrop, opacity, variants, unmeasured } = stack(el);
    if (unmeasured) {
      notes.push(`contrast not measured: text over a background image with no colours to read, on ${describe(unmeasured)}`);
      return;
    }
    const c = parse(color);
    const large = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
    const need = large ? cfg.minContrastLarge : cfg.minContrast;
    // The worst case: the plain backdrop and, behind a gradient, each of its colour stops.
    const got = Math.min(...[backdrop, ...variants].map((b) => ratio(over([c[0], c[1], c[2], c[3] * opacity], b), b)));
    const text = over([c[0], c[1], c[2], c[3] * opacity], backdrop);
    if (got < need) add("contrast", el, `${label}${got.toFixed(2)} to 1, needs ${need}`);
    if (near(c, SODIUM) && lum(backdrop) > DARK) add("palette", el, "Sodium orange text on a light surface (it is for the dark ink only)");
    if ((near(c, HAZE) || near(c, VERIFIED)) && near(backdrop, FOG)) add("palette", el, "Haze or Verified text on Fog (they are for the cream page and cards only)");
  };
  for (const el of vis) {
    const cs = getComputedStyle(el);
    const fontSize = px(cs.fontSize);
    const weight = parseInt(cs.fontWeight, 10) || 400;
    const control = el.matches("input, textarea, select");
    const textual = el.matches("textarea, select, input:not([type]), input[type=text], input[type=search], input[type=email], input[type=tel], input[type=url], input[type=number], input[type=password], input[type=date], input[type=datetime-local], input[type=time]");
    if (el.matches(":disabled, [aria-disabled='true']")) continue;
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (ownText && !control) checkText(el, cs.color, "", fontSize, weight);
    if (textual) {
      if (el.matches("select") || (el.value || "") !== "") checkText(el, cs.color, "value ", fontSize, weight);
      else if (el.getAttribute("placeholder")) checkText(el, getComputedStyle(el, "::placeholder").color, "placeholder ", fontSize, weight);
    }
    if (ownText && near(parse(cs.color), DEADLINE)) {
      notes.push(`Deadline-red text, check it is a date or a deadline: ${describe(el)}`);
    }
  }

  // ---- shadow and corner
  const probe = document.createElement("div");
  document.body.appendChild(probe);
  const tokenShadows = ["--shadow-card", "--shadow-soft"].map((n) => {
    probe.style.boxShadow = `var(${n})`;
    return getComputedStyle(probe).boxShadow;
  });
  probe.remove();
  const layers = (v) => v.split(/,\s*(?![^()]*\))/);
  const shadowOk = (v) => v === "none" || tokenShadows.includes(v) || layers(v).every((l) => /\binset\b/.test(l) || /\s0px 0px 0px \d+(\.\d+)?px$/.test(l.trim()));
  const radii = ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"];
  for (const el of vis) {
    for (const pseudo of [null, "::before", "::after"]) {
      const cs = pseudo ? getComputedStyle(el, pseudo) : getComputedStyle(el);
      if (pseudo && (cs.content === "none" || cs.content === "normal" || cs.display === "none")) continue;
      const tag = pseudo ? `${describe(el)} ${pseudo}` : null;
      const label = (rule, detail) => findings.push({ rule, where: tag ?? describe(el), detail });
      if (!shadowOk(cs.boxShadow)) label("shadow", `box-shadow ${cs.boxShadow}`);
      if (cs.textShadow !== "none") label("shadow", `text-shadow ${cs.textShadow}`);
      if (/drop-shadow/.test(cs.filter) || /drop-shadow/.test(cs.backdropFilter || "")) label("shadow", `filter ${cs.filter}`);
      const r = rectOf(el);
      const half = Math.min(r.width, r.height) / 2;
      for (const side of radii) {
        const parts = cs[side].split(/\s+/);
        const h = parts[0].endsWith("%") ? (parseFloat(parts[0]) * r.width) / 100 : px(parts[0]);
        const v = (parts[1] ?? parts[0]).endsWith("%") ? (parseFloat(parts[1] ?? parts[0]) * r.height) / 100 : px(parts[1] ?? parts[0]);
        if (pseudo && (parts[0].endsWith("%") || (parts[1] ?? "").endsWith("%"))) continue; // a percentage is a circle or ellipse of the pseudo's own size
        const big = Math.max(h, v);
        const round = pseudo ? big >= 900 : big >= half - 0.5;
        if (big > cfg.maxRadius + 0.5 && !round) {
          label("corner", `${side.replace("border", "").replace("Radius", "")} corner ${Math.round(big)} px (max ${cfg.maxRadius}, or fully round)`);
          break;
        }
      }
    }
  }

  // ---- tiles and boards
  const tiles = vis.filter((el) => el.matches(".board__tile, .flap__tile"));
  const BOARDS = ".board, .dboard, .ticket__row";
  const DEV = /[\u0900-\u097F]/;
  const hasLatin = /[A-Za-z0-9]/;
  for (const t of tiles) {
    const s = t.textContent || "";
    if (DEV.test(s)) {
      if (/\s/.test(s)) add("tile-unit", t, `a Devanagari tile holds a space: "${s}"`);
      else if (/[A-Za-z0-9]/.test(s)) add("tile-unit", t, `a tile mixes scripts: "${s}"`);
      else if (/^[\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962\u0963]/.test(s)) add("tile-unit", t, `a Devanagari tile starts with a vowel sign or virama, a torn conjunct: "${s}"`);
      else if (/\u094D$/.test(s)) add("tile-unit", t, `a Devanagari tile ends in a virama, a torn conjunct: "${s}"`);
    } else if (Array.from(s).length !== 1) {
      add("tile-unit", t, `a tile holds ${Array.from(s).length} characters: "${s}"`);
    } else if (/[a-z]/.test(s) && hasLatin.test(s)) {
      add("tile-unit", t, `a tile holds a lowercase letter: "${s}"`);
    }
    const tileText = px(getComputedStyle(t).fontSize);
    if (tileText < cfg.minTileText - 0.01) add("tile-text", t, `the tile's text is ${tileText.toFixed(1)} px (at least ${cfg.minTileText})`);
    if (t.scrollWidth > t.clientWidth + 1) add("tile-fit", t, `its text is wider than the tile (${t.scrollWidth} px in ${t.clientWidth} px)`);
    const board = t.closest(BOARDS);
    if (board) {
      const b = rectOf(board);
      const r = rectOf(t);
      if (r.left < b.left - 0.5 || r.right > b.right + 0.5 || r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5) add("tile-fit", t, "the tile sticks out of its board");
    } else add("board", t, "a tile is not inside a board (.board, .dboard or .ticket__row)");
  }
  const byBoard = new Map();
  for (const t of tiles) {
    const b = t.closest(BOARDS);
    if (b) (byBoard.get(b) ?? byBoard.set(b, []).get(b)).push(t);
  }
  for (const [b, list] of byBoard) {
    const rs = list.map((t) => [t, rectOf(t)]);
    let reported = 0;
    for (let i = 0; i < rs.length && reported < 3; i++)
      for (let j = i + 1; j < rs.length && reported < 3; j++) {
        const [, a] = rs[i];
        const [t2, c] = rs[j];
        const w = Math.min(a.right, c.right) - Math.max(a.left, c.left);
        const h = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top);
        if (w > 1 && h > 1) {
          add("tile-fit", t2, `overlaps the tile before it by ${w.toFixed(1)} x ${h.toFixed(1)} px`);
          reported++;
        }
      }
    // colours
    const dark = b.matches(".dboard, .ticket__row, .board--dark");
    const light = b.matches(".board--light");
    const bs = getComputedStyle(b);
    if (dark && !near(parse(bs.backgroundColor), token("--night-deep"))) add("board", b, "a dark board is not the Night-deep colour");
    const sample = list[0];
    const ts = getComputedStyle(sample);
    if (dark) {
      if (!near(parse(ts.color), SODIUM)) add("board", sample, "a dark board's tile text is not Sodium");
      if (!near(parse(ts.backgroundColor), token("--night-raised"))) add("board", sample, "a dark board's tile is not Night raised");
    } else if (light) {
      if (!near(parse(ts.color), NIGHT)) add("board", sample, "a light board's tile text is not Night");
      if (!near(parse(ts.backgroundColor), WHITE)) add("board", sample, "a light board's tile is not White");
    }
    // The tiles are decoration; the words are plain text.
    for (const t of list) if (!t.closest('[aria-hidden="true"]')) add("board", t, "a tile is not hidden from screen readers");
    const words = (b.getAttribute("aria-label") || "") + [...b.querySelectorAll('[role="img"][aria-label]')].map((e) => e.getAttribute("aria-label")).join("") + [...b.querySelectorAll(".visually-hidden")].map((e) => (e.textContent || "").trim()).join("");
    if (!words.trim()) add("board", b, "the board has no aria-label or plain-text version of its words for screen readers");
  }
  // ---- labels on claim lines: every line that states what she is owed, what a fact is or what to do carries a .kind
  // label (rule, from your message, Praapya's suggestion, evidence, not covered): see web/src/lib/claimKind.ts.
  const CLAIM_LINES = ".owed-row, .why-list > li, .donow__step, .still__item, .card__block, .card__quote, .hid__step, .decides__fact, .decides__change";
  for (const el of vis.filter((e) => e.matches(CLAIM_LINES))) {
    if (!el.querySelector(".kind[data-kind]")) add("claim-label", el, "a claim line has no label (rule, from your message, suggestion, evidence or not covered)");
  }
  const sizes = tiles.map((t) => px(getComputedStyle(t).fontSize));

  return { findings, notes, smallestTile: sizes.length ? Math.min(...sizes) : null };
}

// ------------------------------------------------------------------------------------------------ build and serve

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".woff": "font/woff", ".json": "application/json", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".traineddata": "application/octet-stream" };

export async function buildAndServe() {
  ensureWebDeps();
  // The audit uses the engine in the browser and talks to nothing: blank every VITE_ address, even if web/.env.local sets them.
  for (const m of readFileSync(join(repo, "web/.env.example"), "utf8").matchAll(/^(VITE_[A-Z_]+)=/gm)) process.env[m[1]] = "";
  const out = mkdtempSync(join(tmpdir(), "praapya-audit-"));
  const web = join(repo, "web");
  await build({ root: web, configFile: join(web, "vite.config.ts"), logLevel: "silent", build: { outDir: out, emptyOutDir: true } });
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent((req.url ?? "/").split("?")[0])).replace(/^([/\\])+/, "");
    let file = join(out, path);
    if (!file.startsWith(out)) return void res.writeHead(403).end();
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file)) file = extname(path) ? "" : join(out, "index.html"); // the app's own routes fall back to the page
    if (!file || !existsSync(file)) return void res.writeHead(404).end("Not Found");
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => { server.close(); rmSync(out, { recursive: true, force: true }); } };
}

export function findBrowser() {
  const env = process.env.CHROME_PATH;
  const home = process.env.USERPROFILE ?? process.env.HOME ?? "";
  const list = [
    env,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
    "/snap/bin/chromium",
    join(home, "AppData/Local/ms-playwright/chromium-1243/chrome-win64/chrome.exe"),
  ];
  const found = list.find((p) => p && existsSync(p));
  if (!found) {
    console.error("No browser found. Install Chrome, Edge, Brave or Chromium, or set CHROME_PATH to its executable.");
    process.exit(2);
  }
  return found;
}

// ------------------------------------------------------------------------------------------------ the screens

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const replayId = () => {
  const days = JSON.parse(readFileSync(join(repo, "data/replays.json"), "utf8")).days ?? [];
  return days[0].id;
};

export async function openPage(browser, base, lang, width, problems) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width, height: width < 600 ? 780 : 900, deviceScaleFactor: 1 });
  // Reduced motion makes the run repeatable: no opening scene, no flips, a sample opens its result straight away.
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.evaluateOnNewDocument((l) => {
    try {
      localStorage.setItem("praapya.lang", l);
    } catch {}
  }, lang);
  const tag = `${lang}/${width}`;
  // Nothing leaves the machine: a request to anywhere but the local server is stopped and reported.
  await page.setRequestInterception(true);
  page.on("request", (r) => {
    const u = r.url();
    if (u.startsWith(base) || u.startsWith("data:") || u.startsWith("blob:")) return void r.continue();
    problems.push({ rule: "page-error", where: tag, detail: `the page asked for ${u.slice(0, 80)} (blocked: the audit stays on this machine)` });
    void r.abort();
  });
  page.on("pageerror", (e) => problems.push({ rule: "page-error", where: tag, detail: e.message }));
  page.on("console", (m) => {
    if (m.type() === "error") problems.push({ rule: "page-error", where: tag, detail: `console.error: ${m.text()}` });
  });
  page.on("requestfailed", (r) => problems.push({ rule: "page-error", where: tag, detail: `request failed: ${r.url().replace(base, "")}` }));
  page.on("response", (r) => {
    if (r.status() >= 400) problems.push({ rule: "page-error", where: tag, detail: `HTTP ${r.status()}: ${r.url().replace(base, "")}` });
  });
  page.setDefaultTimeout(15000);
  return page;
}

const here = (page) => page.evaluate(() => location.pathname.replace(/\/$/, "") || "/");
async function expectPath(page, name, path) {
  const got = await here(page);
  if (got !== path) throw new Error(`screen "${name}": expected to be at ${path}, but the app is at ${got}`);
}
export async function setText(page, selector, text) {
  await page.waitForSelector(selector);
  await page.$eval(selector, (el, v) => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set;
    setter.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, text);
}

/** A real, pasted message taken through Confirm to the result, so the claim screens (which a sample cannot reach) have a claim. */
async function pastedClaim(page, base) {
  const d = new Date(Date.now() + 86400000);
  const pad = (n) => String(n).padStart(2, "0");
  const iso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const day = `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]}`;
  await page.goto(base + "/paste", { waitUntil: "load" });
  await page.evaluate(() => localStorage.removeItem("praapya.claim.v2"));
  await page.reload({ waitUntil: "load" });
  await setText(page, "#message", `Dear Customer, due to operational reasons your flight 6E 2134 DEL–BLR on ${day}, scheduled 06:00, stands cancelled. Please visit goindigo.in to rebook or request a refund.`);
  await page.click(".pp__go:not([disabled])");
  await page.waitForFunction(() => location.pathname === "/check");
  await setText(page, "#f-arr", `${iso}T08:50`);
  await setText(page, "#f-told", `${iso}T02:40`);
  await page.click(".choice__opt");
  await page.click("main button.btn--primary:not([disabled])");
  await page.waitForFunction(() => location.pathname === "/result");
}

/** One of data/samples.json's messages, pasted into the real box like a passenger's, through Confirm. Stops on Confirm when toResult is false. */
export async function pasteSample(page, base, i, toResult) {
  const { samples } = JSON.parse(readFileSync(new URL("../data/samples.json", import.meta.url), "utf8"));
  const smp = samples[i];
  const d = new Date(Date.now() + 86400000);
  const pad = (n) => String(n).padStart(2, "0");
  const iso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const day = `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]}`;
  const fillDate = (t) => t.replace("{date}", day).replace("{iso}", iso);
  await page.goto(base + "/paste", { waitUntil: "load" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "load" });
  await setText(page, "#message", fillDate(smp.message));
  await page.click(".pp__go:not([disabled])");
  await page.waitForFunction(() => location.pathname === "/check");
  await page.waitForSelector(".confirm__side .btn");
  if (!toResult) return "/check";
  await setText(page, "#f-arr", fillDate(smp.context.arrival));
  if (smp.context.received) await setText(page, "#f-told", fillDate(smp.context.received));
  if (await page.$(".choice__opt")) await page.click(".choice__opt");
  await page.waitForSelector(".confirm__side .btn:not([disabled])");
  await page.click(".confirm__side .btn:not([disabled])");
  await page.waitForFunction(() => location.pathname === "/result");
  return "/result";
}

/** Everything the screens need, as [name, async (page, base) => path expected, run once the screen is showing]. */
function screens(base) {
  const sampleResult = (i) => (page) => pasteSample(page, base, i, true);
  const sampleConfirm = (i) => (page) => pasteSample(page, base, i, false);
  const go = (path) => async (page) => {
    await page.goto(base + path, { waitUntil: "load" });
    return path;
  };
  const tomorrow = (() => {
    const d = new Date(Date.now() + 86400000);
    return `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]}`;
  })();
  return [
    ["landing", go("/")],
    ["paste", go("/paste")],
    [
      "paste, not a flight message",
      async (page) => {
        await page.goto(base + "/paste", { waitUntil: "load" });
        await setText(page, "#message", "Hi, my meeting got cancelled, see you tomorrow");
        await page.click(".pp__go");
        await page.waitForSelector("#not-flight");
        return "/paste";
      },
    ],
    ["confirm, reached by a sample (sample 1)", sampleConfirm(0)],
    ["result, IndiGo cancelled (sample 1)", sampleResult(0)],
    ["confirm, sample 1 filled in", go("/check")],
    ["counter card", go("/card")],
    [
      "result, a pasted message (the claim screens need one)",
      async (page) => {
        await pastedClaim(page, base);
        return "/result";
      },
    ],
    [
      "claim letter",
      async (page) => {
        await page.goto(base + "/claim", { waitUntil: "load" });
        await setText(page, "#f-name", page.__hi ? "प्रिया शर्मा" : "Priya Sharma");
        return "/claim";
      },
    ],
    [
      "reason request",
      async (page) => {
        await page.goto(base + "/reason", { waitUntil: "load" });
        await setText(page, "#f-name", page.__hi ? "प्रिया शर्मा" : "Priya Sharma");
        return "/reason";
      },
    ],
    ["reply reader", go("/reply")],
    [
      "follow-up, claim recorded",
      async (page) => {
        await page.goto(base + "/claim", { waitUntil: "load" });
        await setText(page, "#f-name", page.__hi ? "प्रिया शर्मा" : "Priya Sharma");
        await page.click(".actions .btn--accent:not([disabled])");
        await page.waitForFunction(() => location.pathname === "/follow-up");
        return "/follow-up";
      },
    ],
    ["result, fog delay (sample 2)", sampleResult(1)],
    ["result, 20 minute reschedule (sample 3)", sampleResult(2)],
    [
      "confirm, a route that leaves India",
      async (page) => {
        await page.goto(base + "/paste", { waitUntil: "load" });
        await page.evaluate(() => localStorage.removeItem("praapya.claim.v2"));
        await page.reload({ waitUntil: "load" });
        await setText(page, "#message", `IndiGo: Flight 6E 1234 DEL-LHR on ${tomorrow}, scheduled 06:00, stands cancelled due to operational reasons.`);
        await page.click(".pp__go:not([disabled])");
        await page.waitForFunction(() => location.pathname === "/check");
        return "/check";
      },
    ],
    ["how Praapya decides", go("/how")],
    ["days list", go("/days")],
    ["privacy", go("/privacy")],
    ["not found (an address the router does not know)", go("/no-such-page")],
    ["one replay day", go(`/days/${replayId()}`)],
  ];
}

async function auditScreen(page, name, cfg) {
  await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
  await page.evaluate(() => document.fonts.ready);
  await wait(150);
  return page.evaluate(auditPage, cfg);
}

// ------------------------------------------------------------------------------------------------ self-test

/** Puts one known violation of every rule into a page. The audit must report each one. */
async function selfTest(browser, base) {
  const problems = [];
  const page = await openPage(browser, base, "en", 360, problems);
  await page.goto(base + "/how", { waitUntil: "load" });
  await page.evaluate(() => {
    const host = document.createElement("div");
    host.id = "selftest";
    host.innerHTML = `
      <button data-st="touch" style="width:30px;height:20px">x</button>
      <div data-st="scroll" style="width:900px;height:10px;background:#ccc">wide</div>
      <p data-st="contrast" style="color:#bbbbbb;background:#ffffff;margin:0">pale text</p>
      <p data-st="gradient" style="color:#ffffff;background:linear-gradient(to bottom, #f5f5f5, transparent 56px), #ffffff;margin:0">white on a pale gradient</p>
      <p data-st="sodium" style="color:var(--sodium);background:var(--white);margin:0">orange on cream</p>
      <p data-st="haze-fog" style="color:var(--haze);background:var(--fog);margin:0">grey on fog</p>
      <div data-st="shadow" style="width:60px;height:20px;box-shadow:0 10px 20px red">s</div>
      <div data-st="textshadow" style="text-shadow:1px 1px 2px black">t</div>
      <div data-st="corner" style="width:200px;height:200px;border-radius:40px;background:#eee">c</div>
      <div class="board board--dark" data-st="board" style="width:200px;padding:4px">
        <p class="visually-hidden">ok</p>
        <div class="board__rows" aria-hidden="true" style="--tile:20px">
          <div class="board__row">
            <span class="board__tile" data-st="tile-two">AB</span>
            <span class="board__tile" data-st="tile-lower">a</span>
            <span class="board__tile" data-st="tile-torn">\u094D\u0924</span>
            <span class="board__tile" data-st="tile-virama">\u0936\u0930\u094D</span>
            <span class="board__tile" data-st="tile-mixed">\u0936A</span>
            <span class="board__tile" data-st="tile-over" style="position:absolute;left:0;top:0;width:900px">Z</span>
            <span class="board__tile" data-st="tile-exposed">Q</span>
            <span class="board__tile" data-st="tile-small" style="font-size:9px">Y</span>
          </div>
        </div>
      </div>
      <div class="owed-row" data-st="claim-unlabelled">a claim line with no label</div>
      <div class="board board--dark" data-st="board-silent"><div class="board__rows" style="--tile:20px"><span class="board__tile" data-st="tile-visible">Q</span></div></div>`;
    document.body.appendChild(host);
  });
  const cfg = { ...CONFIG };
  const { findings } = await page.evaluate(auditPage, cfg);
  const expect = [
    ["touch-target", "touch"], ["horizontal-scroll", "scroll"], ["contrast", "contrast"], ["contrast", "gradient"], ["palette", "sodium"], ["palette", "haze-fog"],
    ["shadow", "shadow"], ["shadow", "textshadow"], ["corner", "corner"],
    ["tile-unit", "tile-two"], ["tile-unit", "tile-lower"], ["tile-unit", "tile-torn"], ["tile-unit", "tile-virama"], ["tile-unit", "tile-mixed"],
    ["tile-fit", "tile-over"], ["tile-text", "tile-small"], ["claim-label", "claim-unlabelled"], ["board", "tile-visible"], ["board", "board-silent"],
  ];
  let missed = 0;
  for (const [rule, st] of expect) {
    const hit = findings.some((f) => f.rule === rule && f.where.includes(`[data-st=${st}]`));
    console.log(`${hit ? "caught " : "MISSED "} ${rule.padEnd(18)} ${st}`);
    if (!hit) missed++;
  }
  // And the page without the injected elements has none of these: a clean control.
  await page.evaluate(() => document.getElementById("selftest").remove());
  const clean = (await page.evaluate(auditPage, cfg)).findings;
  console.log(`control: /how without the injected elements has ${clean.length} finding(s)`);
  await page.close();
  if (missed || clean.length) {
    console.error(`\nSELF-TEST FAILED: ${missed} rule(s) did not fire, ${clean.length} finding(s) on the control page.`);
    return 1;
  }
  console.log(`\nSELF-TEST PASSED: all ${expect.length} injected violations were reported.`);
  return 0;
}

// ------------------------------------------------------------------------------------------------ run

/** The screens that get a picture with --screenshots, and the name each is saved under. */
const SHOTS = {
  landing: "start",
  "confirm, sample 1 filled in": "confirm",
  "result, IndiGo cancelled (sample 1)": "result",
  "counter card": "counter-card",
  "how Praapya decides": "how",
};

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const widths = opt("--width") ? [Number(opt("--width"))] : CONFIG.widths;
  const langs = opt("--lang") ? [opt("--lang")] : CONFIG.langs;
  const only = opt("--screen");
  const shotsDir = opt("--screenshots");
  if (shotsDir) mkdirSync(shotsDir, { recursive: true });
  const verbose = args.includes("--verbose");

  const served = await buildAndServe();
  const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args: ["--no-sandbox"] });
  let exit = 0;
  try {
    if (args.includes("--self-test")) {
      exit = await selfTest(browser, served.base);
    } else {
      const all = [];
      const notes = new Map();
      let smallest = { px: Infinity, ctx: "" };
      const problems = [];
      let audits = 0;
      for (const lang of langs) {
        for (const width of widths) {
          const page = await openPage(browser, served.base, lang, width, problems);
          page.__hi = lang === "hi";
          for (const [name, setup] of screens(served.base)) {
            if (only && !name.includes(only)) continue;
            const ctx = `${lang}/${width} ${name}`;
            try {
              const path = await setup(page);
              await expectPath(page, name, path);
              const { findings, notes: n, smallestTile } = await auditScreen(page, name, CONFIG);
              if (shotsDir && SHOTS[name]) await page.screenshot({ path: join(shotsDir, `${lang}-${width}-${SHOTS[name]}.png`), fullPage: true });
              audits++;
              for (const f of findings) all.push({ ...f, ctx });
              for (const x of n) notes.set(x, notes.get(x) ?? ctx);
              if (smallestTile !== null && smallestTile < smallest.px) smallest = { px: smallestTile, ctx };
            } catch (e) {
              all.push({ rule: "audit-could-not-run", where: name, detail: e.message.split("\n")[0], ctx });
            }
          }
          await page.close();
        }
      }
      for (const p of problems) all.push({ ...p, ctx: p.where });

      // Report: by rule, each distinct element once, with where it was seen.
      const rules = [...new Set(all.map((f) => f.rule))].sort();
      for (const rule of rules) {
        const mine = all.filter((f) => f.rule === rule);
        const groups = new Map();
        for (const f of mine) {
          const key = `${f.where} :: ${f.detail}`;
          (groups.get(key) ?? groups.set(key, []).get(key)).push(f.ctx);
        }
        console.log(`\n${rule}  (${groups.size} distinct, ${mine.length} in all)`);
        for (const [key, where] of groups) console.log(`  - ${key}\n      ${[...new Set(where)].slice(0, 4).join("; ")}${new Set(where).size > 4 ? `; and ${new Set(where).size - 4} more` : ""}`);
      }
      console.log(`\nNote: the smallest board tile text is ${smallest.px.toFixed(1)} px (${smallest.ctx}). No rule here; it is the size the compact board at 360 px comes to.`);
      if (verbose && notes.size) console.log(`\nNotes, not findings (first place each was seen):\n${[...notes].sort().map(([n, ctx]) => "  - " + n + "  [" + ctx + "]").join("\n")}`);
      console.log(`\n${audits} screen audits (${langs.join(", ")} x ${widths.join(", ")} px).`);
      console.log(all.length ? `FAIL: ${all.length} finding(s) in ${rules.length} rule(s).` : "PASS: no findings.");
      exit = all.length ? 1 : 0;
    }
  } finally {
    await browser.close();
    served.close();
  }
  process.exit(exit);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((e) => {
    console.error(e);
    process.exit(2);
  });
}

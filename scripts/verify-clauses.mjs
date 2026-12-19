// npm run verify-clauses [-- --pdf <file>] [-- --write]
//
// Checks every clause in data/car-m-iv.json against the DGCA PDF itself:
//   1. gets the PDF (--pdf <file>, or PRAAPYA_CAR_PDF, or downloads _meta.source_url) and checks its SHA-256 equals _meta.source_pdf_sha256;
//   2. extracts its text with `pdftotext -raw` (poppler), its own extraction, not the two the file was built from;
//   3. normalises ONLY whitespace, typographic quotes and page headers/footers/page numbers, on both sides;
//   4. fails unless every clause's text is found, word for word, in that text. A line-end hyphen is allowed to be a hyphen the
//      typesetter added (the PDF prints "cancel-" then "lation"); nothing else may differ: not a word, a letter, a digit or a full stop.
// Exit 0 when every clause passes, 1 otherwise. With --write and a pass, it sets verified: true on each clause, clears
// needs_manual_check, sets checked_date and the rules version, and writes the file. It never marks a clause verified that did not pass.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const CHECKED_DATE = "2026-12-19";
export const VERIFIED_VERSION = "car-m-iv/rev4-2023-01-25/v1";
const WRAP = "\u0001"; // a hyphen at the end of a printed line

/** A line that is a page header, footer or page number of this document, not text of a paragraph. */
export function isHeader(line) {
  const t = line.trim();
  return (
    /^CIVIL AVIATION REQUIREMENTS/.test(t) ||
    /^SERIES\s+\S?M\S?\s+PART IV/.test(t) ||
    /^SECTION 3$/.test(t) ||
    /^\d{1,2}$/.test(t) ||
    /^\d*(TH\s+)?AUGUST, 2010$/.test(t) ||
    /^Rev\. 4, dated 25th Jan, 2023$/.test(t)
  );
}

const quotes = (s) => s.replace(/[\u2018\u2019\u201B]/g, "'").replace(/[\u201C\u201D]/g, '"');

/** The PDF's text, page headers removed, typographic quotes straightened, whitespace collapsed. A hyphen that ends a printed line is marked. */
export function normalisePdfText(raw) {
  const lines = raw.replace(/\f/g, "\n").split(/\r?\n/).filter((l) => !isHeader(l)).map((l) => quotes(l).trim()).filter(Boolean);
  let out = "";
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const next = lines[i + 1];
    if (next !== undefined && /[A-Za-z]-$/.test(l) && /^[A-Za-z]/.test(next)) out += l.slice(0, -1) + WRAP;
    else out += l + " ";
  }
  return out.replace(/\s+/g, " ");
}

const esc = (c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The clause text as a pattern over the normalised PDF text: whitespace runs match whitespace, a hyphen matches a hyphen or a typesetter's line-end hyphen, and a typesetter's hyphen may sit inside a word. */
export function clausePattern(text) {
  const t = quotes(text).trim();
  let src = "";
  let prevWord = false;
  for (const ch of t) {
    if (/\s/.test(ch)) {
      if (!src.endsWith("\\s+")) src += "\\s+";
      prevWord = false;
    } else {
      if (prevWord) src += `${WRAP}?`;
      src += ch === "-" ? `(?:-|${WRAP})` : esc(ch);
      prevWord = true;
    }
  }
  // The match must begin and end on a word edge, so a clause cut off in the middle of a word does not pass.
  return new RegExp(`(?<![A-Za-z0-9])${src}(?![A-Za-z0-9])`);
}

/** { id: true|false } for each clause. */
export function checkClauses(clauses, normalisedPdf) {
  const result = {};
  for (const [id, c] of Object.entries(clauses)) result[id] = clausePattern(c.text).test(normalisedPdf);
  return result;
}

export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

async function getPdf(meta, argPdf) {
  const path = argPdf ?? process.env.PRAAPYA_CAR_PDF;
  if (path) return readFileSync(path);
  const res = await fetch(meta.source_url, { headers: { "user-agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`could not download the PDF: HTTP ${res.status}. Give a local copy with --pdf <file>.`);
  return Buffer.from(await res.arrayBuffer());
}

function pdfText(buf) {
  const dir = mkdtempSync(join(tmpdir(), "praapya-car-"));
  const pdf = join(dir, "car.pdf");
  writeFileSync(pdf, buf);
  try {
    return execFileSync("pdftotext", ["-enc", "UTF-8", "-raw", pdf, "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    throw new Error(`pdftotext (poppler) is needed to read the PDF and could not be run: ${e.message}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const pi = args.indexOf("--pdf");
  const file = fileURLToPath(new URL("../data/car-m-iv.json", import.meta.url));
  const data = JSON.parse(readFileSync(file, "utf8"));
  const buf = await getPdf(data._meta, pi >= 0 ? args[pi + 1] : undefined);
  const hash = sha256(buf);
  if (hash !== data._meta.source_pdf_sha256) {
    console.error(`FAIL: the PDF's SHA-256 is ${hash}, the file says ${data._meta.source_pdf_sha256}. Not the document the clauses were taken from.`);
    process.exit(1);
  }
  console.log(`PDF SHA-256 matches source_pdf_sha256 (${hash.slice(0, 12)}...)`);
  const result = checkClauses(data.clauses, normalisePdfText(pdfText(buf)));
  const failed = Object.entries(result).filter(([, ok]) => !ok).map(([id]) => id);
  for (const [id, ok] of Object.entries(result)) console.log(`${ok ? "ok  " : "FAIL"} ${id}`);
  if (failed.length) {
    console.error(`FAIL: ${failed.length} of ${Object.keys(result).length} clause texts are not in the PDF word for word: ${failed.join(", ")}`);
    process.exit(1);
  }
  console.log(`PASS: all ${Object.keys(result).length} clause texts are in the PDF word for word.`);
  if (write) {
    for (const c of Object.values(data.clauses)) {
      c.verified = true;
      delete c.needs_manual_check;
      c.checked_date = CHECKED_DATE;
    }
    data._meta.verified = true;
    data._meta.checked_date = CHECKED_DATE;
    data._meta.rules_version = VERIFIED_VERSION;
    data._meta.verification_note = `Every clause text was checked against the DGCA PDF word for word by scripts/verify-clauses.mjs (PDF SHA-256 matched) on ${CHECKED_DATE}; rerun with npm run verify-clauses. The rules and cause_phrases sections are Praapya's reading of the clauses, not DGCA text.`;
    writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
    console.log(`wrote ${file}`);
  }
}

if (process.argv[1]?.endsWith("verify-clauses.mjs")) {
  main().catch((e) => {
    console.error(`FAIL: ${e.message}`);
    process.exit(1);
  });
}

// Builds data/car-m-iv.json from two independent text extractions of the DGCA CAR PDF.
//
//   node scripts/build-car-json.mjs <layout.txt> <raw.txt> <car.pdf> data/car-m-iv.json
//
// layout.txt and raw.txt come from `pdftotext -enc UTF-8 -layout` and `-raw` (see README).
// The structured "rules" and "cause_phrases" sections live in scripts/car-extras.mjs; edit
// them there, not in the JSON. If <out.json> already exists, a clause keeps verified:true
// only when its text is identical to the stored text, so a rerun cannot undo your checking
// and a changed clause is never left marked verified.
import fs from "node:fs";
import crypto from "node:crypto";
import { cause_phrases, rules } from "./car-extras.mjs";

const [, , layoutPath, rawPath, pdfPath, outPath] = process.argv;
const SOURCE_URL =
  "https://www.dgca.gov.in/digigov-portal/Upload?flag=iframeAttachView&attachId=we1PSlOuQhYdHcwKKrm7ew%3D%3D";
const CHECKED = "2026-12-19";

// Paragraphs to store verbatim. 3.8.1 is added beyond the requested list because
// 3.3.2, 3.3.3, 3.4.1 and 3.4.3 all point at it (meals and hotel).
const WANTED = [
  "1.4", "1.5", "3.2.1", "3.2.2", "3.3.1", "3.3.2", "3.3.3", "3.3.4",
  "3.4.1", "3.4.2", "3.4.3", "3.4.4", "3.7.1", "3.8.1",
  "3.9.1", "3.9.2", "3.9.3",
  "3.10.1", "3.10.2", "3.10.3", "3.10.4", "3.10.5", "3.10.6",
  // Added 19 Dec 2026: the scope paragraphs (international flights, foreign carriers) and the ones the app cites or sends the passenger to.
  "1.1", "1.2", "1.7", "2.8", "2.9", "3.2.3", "3.3.5", "3.4.5", "3.5.1", "3.6.1", "3.8.2",
];

// Every numbered line of the CAR in document order, so a continuation line that
// happens to begin with a paragraph-like number ("1.5 which could not...") is never
// mistaken for a new paragraph.
const ALL_IDS = [
  ...["1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7"],
  ...Array.from({ length: 10 }, (_, i) => `2.${i + 1}`),
  "3.1", "3.1.1", "3.1.2", "3.1.3",
  "3.2", "3.2.1", "3.2.2", "3.2.3",
  "3.3", "3.3.1", "3.3.2", "3.3.3", "3.3.4", "3.3.5",
  "3.4", "3.4.1", "3.4.2", "3.4.3", "3.4.4", "3.4.5",
  "3.5", "3.5.1", "3.6", "3.6.1", "3.7", "3.7.1",
  "3.8", "3.8.1", "3.8.2",
  "3.9", "3.9.1", "3.9.2", "3.9.3",
  "3.10", "3.10.1", "3.10.2", "3.10.3", "3.10.4", "3.10.5", "3.10.6",
];

const isHeader = (l) => {
  const t = l.trim();
  return (
    /^CIVIL AVIATION REQUIREMENTS/.test(t) ||
    /^SERIES\s+\S?M\S?\s+PART IV/.test(t) ||
    /^SECTION 3$/.test(t) ||
    /^\d{1,2}$/.test(t) ||
    /^\d*(TH\s+)?AUGUST, 2010$/.test(t) ||
    /^Rev\. 4, dated 25th Jan, 2023$/.test(t)
  );
};

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function split(text) {
  const lines = text.replace(/\f/g, "\n").split(/\r?\n/).filter((l) => !isHeader(l));
  const starts = [];
  let pos = 0;
  for (const id of ALL_IDS) {
    const re = new RegExp(`^\\s*${esc(id)}(\\s|$)`);
    let i = pos;
    while (i < lines.length && !re.test(lines[i])) i++;
    if (i >= lines.length) throw new Error(`paragraph ${id} not found after line ${pos}`);
    starts.push(i);
    pos = i + 1;
  }
  let end = lines.findIndex((l, i) => i > starts.at(-1) && /^\s*\(Arun Kumar\)/.test(l));
  if (end < 0) end = lines.length;
  const out = new Map();
  ALL_IDS.forEach((id, k) => {
    const to = k + 1 < ALL_IDS.length ? starts[k + 1] : end;
    // A numbered section heading in capitals ("2. DEFINITIONS") that follows the last paragraph of a section is not part of that paragraph.
    const body = lines.slice(starts[k], to);
    while (body.length > 1 && (!body[body.length - 1].trim() || /^\s*\d+\.\s+[A-Z][A-Z ,&-]+$/.test(body[body.length - 1]))) body.pop();
    out.set(id, body);
  });
  return out;
}

// Layout extraction: keeps indentation, so list items and the paragraph that follows
// a list ("Additionally, ...") start on their own line. Everything else is wrapped
// text joined with single spaces.
function buildText(id, bodyLines) {
  const indent = (l) => l.match(/^\s*/)[0].length;
  const items = [];
  let markerIndent = null;
  let first = true;
  for (const raw of bodyLines) {
    if (!raw.trim()) continue;
    let text = raw.trim();
    if (first) {
      text = text.replace(new RegExp(`^${esc(id)}\\s*`), "");
      first = false;
      items.push(text);
      continue;
    }
    if (/^[a-z]\)\s/.test(text)) {
      items.push(text);
      markerIndent = indent(raw);
    } else if (markerIndent !== null && indent(raw) <= markerIndent) {
      items.push(text);
      markerIndent = null;
    } else {
      const prev = items.length - 1;
      const glue = /[A-Za-z]-$/.test(items[prev]) && /^[a-z]/.test(text) ? "" : " ";
      items[prev] += glue + text;
    }
  }
  return items.join("\n").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
}

const squash = (s) => s.replace(/[\s-]+/g, "");

const layout = split(fs.readFileSync(layoutPath, "utf8"));
const raw = split(fs.readFileSync(rawPath, "utf8"));

const heading = (id) => {
  if (id.startsWith("1.")) return "1. INTRODUCTION";
  if (id.startsWith("2.")) return "2. DEFINITIONS";
  const h = id.split(".").slice(0, 2).join(".");
  const l = layout.get(h);
  return l ? l.map((x) => x.trim()).join(" ").replace(/\s+/g, " ").trim() : null;
};

const clauses = {};
const flagged = [];
for (const id of WANTED) {
  const text = buildText(id, layout.get(id));
  const rawText = buildText(id, raw.get(id).map((l) => l.trim()));
  const agree = squash(text) === squash(rawText);
  const nonAscii = [...new Set([...text].filter((c) => c.charCodeAt(0) > 127 && c !== "\u2019"))];
  const notes = [];
  if (!agree) notes.push("The two independent text extractions disagree for this paragraph.");
  if (nonAscii.length) notes.push(`Contains non-ASCII character(s): ${nonAscii.join(" ")}.`);
  if (id === "3.4.1") {
    notes.push(
      'The source itself has a stray full stop before "of:" ("revised time of departure. of:"); kept as printed. The "½" glyph was confirmed against the rendered page.',
    );
  }
  if (id === "3.5.1") notes.push("The three bullets under 1500 km are the PDF font\u0027s bullet glyph (U+F0B7, a private-use character); kept as printed.");
  if (id === "3.4.4") notes.push('The source prints "extra ordinary" as two words; kept as printed.');
  const needs = !agree || nonAscii.length > 0 || id === "3.4.1";
  if (needs) flagged.push(id);
  const c = {
    paragraph: id,
    section: heading(id),
    text,
    source_url: SOURCE_URL,
    checked_date: CHECKED,
    verified: false,
  };
  if (needs) c.needs_manual_check = true;
  if (notes.length) c.extraction_notes = notes;
  clauses[id] = c;
}

// Keep the owner's verification for clauses whose text has not changed.
const kept = [];
const reset = [];
if (fs.existsSync(outPath)) {
  const old = JSON.parse(fs.readFileSync(outPath, "utf8"));
  for (const [id, c] of Object.entries(clauses)) {
    const prev = old.clauses?.[id];
    if (prev?.verified === true) {
      if (prev.text === c.text) {
        c.verified = true;
        kept.push(id);
      } else reset.push(id);
    }
  }
}
const verifiedCount = Object.values(clauses).filter((c) => c.verified).length;

const sha256 = crypto.createHash("sha256").update(fs.readFileSync(pdfPath)).digest("hex");

const file = {
  _meta: {
    title: "DGCA CAR Section 3, Series M, Part IV: rules used by Praapya",
    document:
      "Civil Aviation Requirements, Section 3 - Air Transport, Series M Part IV, Issue I dated 6 August 2010, Rev. 4 dated 25 January 2023, effective 15 February 2023 (File No. 23-15/2016-AED)",
    source_url: SOURCE_URL,
    source_pdf_sha256: sha256,
    checked_date: CHECKED,
    rules_version: "car-m-iv/rev4-2023-01-25/draft-1",
    verified: verifiedCount === Object.keys(clauses).length,
    verification_note:
      verifiedCount === 0
        ? "Nothing in this file is verified yet. The owner checks each clause against the PDF and sets verified to true per clause. The rules and cause_phrases sections are Praapya's reading of the clauses, not DGCA text."
        : `${verifiedCount} of ${Object.keys(clauses).length} clauses are marked verified by the owner; the verified flag on each clause is the record. The rules and cause_phrases sections are Praapya's reading of the clauses, not DGCA text.`,
    text_normalisation:
      'Clause text is copied from the PDF text layer. Line wraps are joined with one space (a hyphen at a line end is joined without a space). Each list item (a), (b), (c) and a paragraph that follows a list starts a new line ("\\n"). Page headers, footers and page numbers are removed. Nothing is reworded.',
    not_included:
      "CAR Section 3, Series M, Part II (refunds) is not in this file. Paragraph 3.3.5 sends refunds to Part II.",
  },
  cause_phrases,
  rules,
  clauses,
};

fs.writeFileSync(outPath, JSON.stringify(file, null, 2) + "\n", "utf8");
console.log(`wrote ${outPath}; ${Object.keys(clauses).length} clauses; flagged needs_manual_check: ${flagged.join(", ") || "none"}`);
console.log(`verified kept: ${kept.join(", ") || "none"}; verified reset because the text changed: ${reset.join(", ") || "none"}`);

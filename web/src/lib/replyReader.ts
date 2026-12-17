// The reply reader. Plain code, no model: fixed phrase lists (English and Hinglish) find what kind of
// answer the airline gave; everything shown about the rules comes from the rules file and the engine's
// outcome; the follow-up letter is a fixed template that the checker reads again before it can be sent.
//
// Privacy: nothing here stores, logs or sends the pasted reply. It is a function of its arguments.

import type { Entitlement, RulesFile } from "../../../rules";
import { check, conditionPhrase, FOOTER, paras, REPLY_DAYS, type LetterInput } from "./letter";
import { fmtLongDate, fmtRs } from "./format";
import { quoteBetween, quoteFor, type Quote } from "./quotes";
import type { CheckResult } from "../../../checker/check";
import type { StepKey } from "./ladder";

export type CaseId = "extraordinary" | "voucher" | "refund_only" | "rejection" | "documents";
/** The order cases are shown, and their paragraphs appear in the letter. */
export const CASE_ORDER: CaseId[] = ["extraordinary", "voucher", "refund_only", "rejection", "documents"];

export interface Hit {
  start: number;
  end: number;
  /** The pasted words that matched, exactly as pasted. */
  phrase: string;
  /** For an extraordinary-circumstances hit: what kind of cause the words name. */
  kind?: "weather" | "atc" | "security" | "technical" | "general";
}

export interface CaseMatch {
  id: CaseId;
  hits: Hit[];
  /** For a request for documents: which documents, by fixed name. */
  docs: DocName[];
}

export interface Reading {
  cases: CaseMatch[];
  /** No known case matched. */
  none: boolean;
}

const g = (re: RegExp) => new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);

// ---- phrase lists -------------------------------------------------------------------------------
// Latin phrases use \b; Devanagari phrases do not (\b does not work there). Apostrophes: ' and ’.

const VOUCHER: RegExp[] = [/\bvouchers?\b/i, /\bcredit[\s-]*shells?\b/i, /\btravel[\s-]*credits?\b/i, /\bfuture[\s-]*travel\b/i, /वाउचर/, /क्रेडिट\s*शेल/];

const EXTRAORDINARY: { re: RegExp; kind: NonNullable<Hit["kind"]> }[] = [
  { re: /extraordinary\s+circumstances?/i, kind: "general" },
  { re: /force\s+majeure/i, kind: "general" },
  { re: /beyond\s+(?:our|the|airline['’]?s?)\s+(?:\w+\s+)?control/i, kind: "general" },
  { re: /outside\s+(?:of\s+)?(?:our|the)\s+(?:\w+\s+)?control/i, kind: "general" },
  { re: /(?:hamare\s+)?control\s+(?:se|ke)\s+bahar/i, kind: "general" },
  { re: /नियंत्रण\s+से\s+बाहर/, kind: "general" },
  { re: /\bweather\b|\bmeteorolog\w*|\bfog\b|\bmausam\b|मौसम/i, kind: "weather" },
  { re: /\bATC\b|\bair\s+traffic\b/i, kind: "atc" },
  { re: /\bsecurity\b|\bsuraksha\b|सुरक्षा/i, kind: "security" },
  { re: /\btechnical\b|तकनीकी/i, kind: "technical" },
];

const REFUND: RegExp[] = [
  /\brefund(?:ed|s)?\b/i,
  /fare\s+difference/i,
  /difference\s+(?:in|of)\s+(?:the\s+)?fare/i,
  /(?:paise|paisa|kiraya)\s+wapas/i,
  /रिफ़?ंड|(?:पैसे|किराया)\s+वापस/,
];
/** Any mention of compensation or an amount means the reply is not "refund only". */
const COMPENSATION = /compensat\w*|ex[\s-]*gratia|mu'?aa?vz?a|मुआवज़?ा|\b3\.3\.2\b|₹\s?\d|\brs\.?\s?\d|\binr\s?\d/i;

export type DocName = "boarding pass" | "bank details" | "ID proof" | "PNR" | "cancelled cheque";
export const DOC_NAMES: DocName[] = ["boarding pass", "bank details", "ID proof", "PNR", "cancelled cheque"];
const DOCS: { name: DocName; re: RegExp }[] = [
  { name: "boarding pass", re: /boarding\s+pass|बोर्डिंग\s*पास/i },
  { name: "bank details", re: /bank\s+(?:details?|account|statement|passbook)|account\s+(?:number|details?)|\bifsc\b|बैंक\s*(?:विवरण|डिटेल|खाता)/i },
  { name: "ID proof", re: /\bid\s*(?:proof|card)\b|\bgovernment\s+id\b|\bid\b(?=\s*(?:,|and|&|or|copy|document))|identity|aadhaa?r|passport|पहचान/i },
  { name: "PNR", re: /\bpnr\b|booking\s+(?:reference|id)/i },
  { name: "cancelled cheque", re: /cancell?ed\s+che(?:que|ck)|कैंसिल\s*चेक/i },
];
/** A document name only counts when the same sentence asks for it. */
const ASKING = /\b(?:send|share|provide|submit|attach|furnish|upload|forward|produce|requir\w*|need\w*|request\w*|kindly|please|mandatory|bhej\w*|dijiye\w*|dena|de\s+do|chahiy?e|chahie|kariye|karaiye|batao|batayein)\b|भेज|दीजिए|दें|चाहिए|साझा|कृपया/i;

const REJECTION: RegExp[] = [
  // "regret" alone is usually an apology ("we regret the inconvenience", "we regret to inform you your flight was
  // cancelled"), so it only counts when the same breath is about the claim itself.
  /\bregret\b[^.!?\n]{0,60}\b(?:claim|request|complaint|compensation)\b/i,
  /\b(?:cannot|can['’]?t|unable\s+to|will\s+not|won['’]?t)\s+(?:pay|compensate|offer|provide|grant)\b/i,
  /\bunable\s+to\b/i,
  /\bnot\s+(?:be\s+)?(?:eligible|entitled)\b/i,
  /\bcannot\s+(?:process|accept|approve|be\s+(?:processed|accepted|approved))\b/i,
  /\bcan['’]?t\s+(?:process|accept|approve)\b/i,
  /\b(?:rejected|declined)\b/i,
  /\bnahi\s+(?:mil\s+sakta|milega|de\s+sakte|ho\s+sakta|kar\s+sakte)\b/i,
  /\beligible\s+nahi\b/i,
  /अस्वीकार|पात्र\s+नहीं|नहीं\s+(?:मिल\s+सकता|दे\s+सकते)/,
];

// ---- reading ------------------------------------------------------------------------------------

function sentenceSpans(text: string): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  let start = 0;
  const re = /(?<!\bRs)(?<!\bNo)(?<!\bMr)(?<!\bMs)[.!?।]+(?=\s|$)|\n+/g;
  for (const m of text.matchAll(re)) {
    const end = m.index! + m[0].length;
    spans.push({ start, end });
    start = end;
  }
  if (start < text.length) spans.push({ start, end: text.length });
  return spans;
}

function hitsOf(text: string, patterns: RegExp[]): Hit[] {
  const out: Hit[] = [];
  for (const p of patterns) for (const m of text.matchAll(g(p))) out.push({ start: m.index!, end: m.index! + m[0].length, phrase: m[0] });
  return dedupe(out);
}

/** Hits that overlap are one hit: keep the earlier, longer one. */
function dedupe(hits: Hit[]): Hit[] {
  const sorted = [...hits].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Hit[] = [];
  for (const h of sorted) {
    const last = out[out.length - 1];
    if (last && h.start < last.end) continue;
    out.push(h);
  }
  return out;
}

/** Reads the pasted reply. A reply can match more than one case. The text is not changed in any way. */
export function readReply(text: string): Reading {
  const cases: CaseMatch[] = [];
  const add = (id: CaseId, hits: Hit[], docs: DocName[] = []) => {
    if (hits.length) cases.push({ id, hits, docs });
  };

  const extra: Hit[] = [];
  for (const { re, kind } of EXTRAORDINARY) for (const m of text.matchAll(g(re))) extra.push({ start: m.index!, end: m.index! + m[0].length, phrase: m[0], kind });
  add("extraordinary", dedupe(extra));

  add("voucher", hitsOf(text, VOUCHER));

  if (!COMPENSATION.test(text)) add("refund_only", hitsOf(text, REFUND));

  add("rejection", hitsOf(text, REJECTION));

  const docHits: Hit[] = [];
  const docs = new Set<DocName>();
  for (const sp of sentenceSpans(text)) {
    const sentence = text.slice(sp.start, sp.end);
    if (!ASKING.test(sentence)) continue;
    for (const d of DOCS) {
      for (const m of sentence.matchAll(g(d.re))) {
        docs.add(d.name);
        docHits.push({ start: sp.start + m.index!, end: sp.start + m.index! + m[0].length, phrase: m[0] });
      }
    }
  }
  add("documents", dedupe(docHits), DOC_NAMES.filter((n) => docs.has(n)));

  cases.sort((a, b) => CASE_ORDER.indexOf(a.id) - CASE_ORDER.indexOf(b.id));
  return { cases, none: cases.length === 0 };
}

export interface Excerpt {
  before: string;
  match: string;
  after: string;
  cutStart: boolean;
  cutEnd: boolean;
}

/** The passenger's own sentence around a hit, exactly as pasted, cut down around the hit when it is long. */
export function excerpt(text: string, hit: Hit, max = 200): Excerpt {
  const span = sentenceSpans(text).find((s) => hit.start >= s.start && hit.start < s.end) ?? { start: 0, end: text.length };
  let start = span.start;
  while (start < hit.start && /\s/.test(text[start]!)) start += 1; // where the sentence begins, not the space before it
  let end = span.end;
  let cutStart = false;
  let cutEnd = false;
  if (end - start > max) {
    const room = Math.max(0, Math.floor((max - (hit.end - hit.start)) / 2));
    if (hit.start - room > start) {
      start = hit.start - room;
      cutStart = true;
    }
    if (hit.end + room < end) {
      end = hit.end + room;
      cutEnd = true;
    }
  }
  return { before: text.slice(start, hit.start), match: text.slice(hit.start, hit.end), after: text.slice(hit.end, end), cutStart, cutEnd };
}

// ---- what the rules say -------------------------------------------------------------------------

const OPEN = new Set(["owed", "conditional"]);

/** The cash entitlement the engine found for this flight, when it is owed or conditional. */
export function openCash(i: LetterInput): Entitlement | undefined {
  return i.outcome.entitlements.find((e) => e.kind === "cash_compensation" && OPEN.has(e.status) && e.amount);
}

export interface CaseRules {
  /** Paragraph numbers the case rests on, all present in the rules file. */
  clauses: string[];
  /** Verbatim pieces of those paragraphs. */
  quotes: Quote[];
}

export function rulesFor(id: CaseId, i: LetterInput): CaseRules {
  const r: RulesFile = i.rules;
  const q = (clause: string, from: string, to: string) => quoteBetween(r, clause, from, to);
  const cancellation = i.outcome.event === "cancellation";
  switch (id) {
    case "voucher":
      return { clauses: ["3.7.1"], quotes: [q("3.7.1", "The compensation referred to", "travel vouchers.")] };
    case "extraordinary": {
      const quotes = [
        ...(cancellation ? [q("3.3.4", "No such compensation shall be payable", "Para 1.5)")] : []),
        q("1.4", "which could not have been avoided", "taken by the airline"),
        q("1.5", "clearly attributable to Air Traffic Control", "beyond the control of the airline"),
      ];
      return { clauses: [...(cancellation ? ["3.3.4"] : []), "1.4", "1.5"], quotes };
    }
    case "refund_only": {
      const cash = openCash(i);
      const quote = cash ? quoteFor(cash, r, true) : null;
      return { clauses: quote ? [quote.clauseId] : [], quotes: quote ? [quote] : [] };
    }
    case "rejection":
      return { clauses: ["3.10.4"], quotes: [q("3.10.4", "Each Airline shall appoint a Nodal officer", "stipulated time frame.")] };
    case "documents":
      return { clauses: [], quotes: [] };
  }
}

// ---- what she can reply -------------------------------------------------------------------------

export type NextRung = Exclude<StepKey, "customer_care">;
const NEXT_EN: Record<NextRung, string> = {
  nodal_officer: "your nodal officer",
  appellate_authority: "the appellate authority",
  airsewa: "AirSewa",
  consumer_commission: "a consumer commission",
};
const NEXT_HI: Record<NextRung, string> = {
  nodal_officer: "नोडल अधिकारी",
  appellate_authority: "अपीलीय प्राधिकारी",
  airsewa: "AirSewa",
  consumer_commission: "उपभोक्ता आयोग",
};
const DOC_HI: Record<DocName, string> = {
  "boarding pass": "बोर्डिंग पास",
  "bank details": "बैंक विवरण",
  "ID proof": "पहचान-पत्र",
  PNR: "PNR",
  "cancelled cheque": "कैंसिल चेक",
};

export interface ReplyContext {
  input: LetterInput;
  next: NextRung;
  docs: DocName[];
}

function cashSentence(i: LetterInput, e: Entitlement): string {
  const a = e.amount!;
  const money = `${a.upTo ? "up to " : ""}${fmtRs(a.inr)}`;
  const cite = paras(e.clauses.map((c) => c.id).filter((id) => !["1.4", "1.5", "3.4.4"].includes(id)));
  const conds = [...e.conditions]
    .sort((x, y) => Number(y === "airline_cannot_show_extraordinary_circumstances") - Number(x === "airline_cannot_show_extraordinary_circumstances"))
    .map((c) => conditionPhrase(c, e))
    .filter(Boolean);
  return `${cite ? `${cite[0]!.toUpperCase()}${cite.slice(1)}` : "The CAR"} provides compensation of ${money}${e.withFullRefund ? " in addition to the full refund" : ""}${conds.length ? `, ${conds.join(" and ")}` : ""}.`;
}

/** One short paragraph for a case, in English, for the airline. `short` is the form used when the letter would run long. */
export function caseReply(id: CaseId | "none", c: ReplyContext, short = false): string {
  const i = c.input;
  const cash = openCash(i);
  switch (id) {
    case "voucher":
      if (cash) return short ? "I do not agree to a voucher. Para 3.7.1 allows one only with my signed agreement." : "You have offered a voucher. Para 3.7.1 says compensation is paid in cash, by bank transfer, or as a voucher only with my signed agreement. I do not agree to a voucher. Please pay in cash or by bank transfer.";
      return short ? "I do not agree to a voucher." : "You have offered a voucher. I do not agree to a voucher.";
    case "extraordinary": {
      const cancel = i.outcome.event === "cancellation";
      if (short) return "Please tell me which circumstance in paras 1.4 and 1.5 you rely on, and how it applies to my flight.";
      return `You say the cause was beyond your control. Paras 1.4 and 1.5 describe extraordinary circumstances${cancel ? " (para 3.3.4)" : ""}. Please tell me which one you rely on and how it applies to my flight.`;
    }
    case "refund_only":
      if (cash) return short ? `Your reply offers a refund only. ${cashSentence(i, cash)} Please confirm.` : `Your reply offers a refund only. ${cashSentence(i, cash)} Please confirm whether it will be paid.`;
      return short ? "Please confirm the refund amount and date in writing." : "Your reply offers a refund only. Please confirm in writing how the amount was worked out and when it will be paid.";
    case "rejection":
      return short ? "Please give the reasons for declining in writing, with the CAR paragraph you rely on." : `Your reply declines my claim. Please give the reasons in writing, with the paragraph of the CAR you rely on. Otherwise I will take this to ${NEXT_EN[c.next]}.`;
    case "documents": {
      const list = c.docs.length ? c.docs.join(", ") : "the documents";
      return short ? `I will send: ${list}. Please confirm that is everything.` : `I will send the documents you ask for (${list}). Please confirm that this is everything you need, and by when.`;
    }
    case "none":
      return short ? "Please confirm in writing whether my claim is accepted, what will be paid and when." : "Please confirm in writing whether my claim is accepted, what will be paid and when, and the paragraph of the CAR you rely on.";
  }
}

/** One Hindi summary line per case, shown beside the letter. Amounts are the engine's, written "Rs." */
export function hindiSummary(id: CaseId | "none", c: ReplyContext): string {
  const cash = openCash(c.input);
  switch (id) {
    case "extraordinary":
      return "एयरलाइन ने कारण को अपने नियंत्रण से बाहर बताया है। पत्र पूछता है कि पैरा 1.4 और 1.5 में से कौन-सी परिस्थिति लागू है, और वह आपकी उड़ान पर कैसे लागू होती है।";
    case "voucher":
      return cash ? "एयरलाइन ने वाउचर देने को कहा है। पत्र कहता है कि आप वाउचर से सहमत नहीं हैं। पैरा 3.7.1 के अनुसार वाउचर केवल आपकी हस्ताक्षरित सहमति से दिया जा सकता है।" : "एयरलाइन ने वाउचर देने को कहा है। पत्र कहता है कि आप वाउचर से सहमत नहीं हैं।";
    case "refund_only":
      return cash ? `एयरलाइन ने केवल रिफ़ंड की बात की है। पत्र पूछता है कि क्या मुआवज़ा (${cash.amount!.upTo ? "अधिकतम " : ""}${fmtRs(cash.amount!.inr)}) दिया जाएगा।` : "एयरलाइन ने केवल रिफ़ंड की बात की है। पत्र लिखित में रकम और तारीख़ पूछता है।";
    case "rejection":
      return `एयरलाइन ने दावा अस्वीकार किया है। पत्र लिखित कारण और CAR का पैरा माँगता है। जवाब न आए तो अगला क़दम: ${NEXT_HI[c.next]}।`;
    case "documents":
      return `एयरलाइन ने दस्तावेज़ माँगे हैं (${(c.docs.length ? c.docs : []).map((d) => DOC_HI[d]).join(", ") || "दस्तावेज़"})। पत्र कहता है कि आप भेज देंगे, और पूछता है कि क्या यही सब चाहिए।`;
    case "none":
      return "कोई जाना-पहचाना जवाब नहीं मिला। पत्र लिखित में पूछता है कि दावा मंज़ूर है या नहीं, क्या मिलेगा और कब।";
  }
}

export const MAX_LETTER = 899;

export interface FollowUp {
  text: string;
  check: CheckResult;
  hindi: string[];
  /** The short wording was needed to stay under the length limit. */
  short: boolean;
}

export function followUpSubject(i: LetterInput): string {
  return `Re: claim for flight ${i.facts.flightNumber}, ${fmtLongDate(i.facts.scheduledDeparture!)}`;
}

/** The follow-up letter for the matched cases, under 900 characters. */
export function buildFollowUp(ids: CaseId[], c: ReplyContext): FollowUp {
  const i = c.input;
  const list: (CaseId | "none")[] = ids.length ? ids : ["none"];
  const route = i.from && i.to ? ` from ${i.from} to ${i.to}` : "";
  const assemble = (short: boolean) =>
    [
      `Dear ${i.airline.trim()} team,`,
      `Thank you for your reply about flight ${i.facts.flightNumber}${route} on ${fmtLongDate(i.facts.scheduledDeparture!)}.`,
      ...list.map((id) => caseReply(id, c, short)),
      `Please reply in writing within ${REPLY_DAYS} days.`,
      `Regards,\n${i.name.trim() || "[your name]"}`,
      FOOTER,
    ].join("\n\n");

  let short = false;
  let text = assemble(false);
  if (text.length > MAX_LETTER) {
    short = true;
    text = assemble(true);
  }
  return { text, check: check(i, text), hindi: list.map((id) => hindiSummary(id, c)), short };
}

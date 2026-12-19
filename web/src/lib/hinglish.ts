// Hinglish (Hindi in Roman letters), Hindi in Devanagari, and mixed messages: the words and shapes the English parser
// does not know. parseMessage.ts tries its English patterns first and comes here only for a field they left empty,
// so an English message is read exactly as before.
//
// What is read here: the event (cancelled, delayed, denied boarding), the delay ("2 ghante late", "2 घंटे की देरी"),
// a date with a Hindi month, a route written with city names ("Delhi se Mumbai", "दिल्ली से मुंबई", "Delhi to
// Mumbai"), the airline's name in Devanagari, and the reason ("kharab mausam ke kaaran", "खराब मौसम के कारण").
//
// What is not done: a Hinglish reason is returned in the airline's own words and nothing more. Whether it is a cause the
// CAR puts outside the airline's control is decided by the phrase lists in the rules file, which have English phrases
// only. A reason the lists do not know is "unclear", which shows cash as conditional, never as no compensation. No rule
// and no phrase list was changed to make Hinglish reasons count.
//
// Every value carries the span of the words it came from, in the text as given. Devanagari digits are read as digits
// by swapping them one for one, so no span moves.

import { airlineAliases, placeNames } from "./iata";
import type { EventType } from "../../../rules";

export interface Span {
  start: number;
  end: number;
}
export interface Hit<T> {
  value: T;
  span: Span;
}

/** One letter, mark or digit in any script: what a word is made of (JavaScript's word boundary only knows ASCII). */
const W = "\\p{L}\\p{M}\\p{N}";
const nfc = (s: string) => s.normalize("NFC");
/** A whole word or phrase from the alternatives, case-insensitive, in any script. */
const phrase = (alternatives: string, flags = "iu") => new RegExp(`(?<![${W}])(?:${nfc(alternatives)})(?![${W}])`, flags);

/** The text the parser reads: Devanagari digits turned into 0-9 one for one, and composed forms (NFC) when that keeps every length. */
export function prepare(text: string): string {
  const digits = text.replace(/[०-९]/g, (d) => String.fromCharCode(48 + d.charCodeAt(0) - 0x966));
  const composed = digits.normalize("NFC");
  return composed.length === digits.length ? composed : digits;
}

const spanOf = (m: RegExpMatchArray, group = 0): Span => {
  const text = m[group]!;
  const start = group === 0 ? m.index! : m.index! + m[0].indexOf(text);
  return { start, end: start + text.length };
};

// ---- the event ---------------------------------------------------------------------------------------------

// A bare "cancel" is not enough ("to cancel your booking, visit..."): it has to say that it happened.
const CANCEL = phrase("cancel\\s+(?:ho|hua|hui|kar\\s+di|kar\\s+diya|kiya\\s+gaya|ki\\s+gayi|ki\\s+gai)|radd|raddh|रद्द|रद्|रद|कैंसिल|कैंसल|कैन्सिल|कैंसिल्ड");
const DENIED = phrase("boarding\\s+(?:se\\s+)?(?:mana|inkaar|inkar|nahi\\s+di)|offload(?:ed)?|बोर्डिंग\\s+(?:से\\s+)?(?:मना|इनकार)|ऑफलोड|ऑफ़लोड");
/** Words that say a flight is late and nothing else. */
const DELAY_STRONG = phrase("deri|vilamb|der\\s+se|देरी|विलंब|विलम्ब|देर\\s+से");
/** Words that usually mean late but are also ordinary words: the passenger is asked to confirm. */
const DELAY_WEAK = phrase("late|der|लेट|देर");

export interface EventHit extends Hit<EventType> {
  /** true when the word is one that sometimes means something else: the confirm screen asks the passenger. */
  low: boolean;
}

export function eventHinglish(text: string, delayStated: boolean): EventHit | undefined {
  const cancel = CANCEL.exec(text);
  if (cancel) return { value: "cancellation", span: spanOf(cancel), low: false };
  const denied = DENIED.exec(text);
  if (denied) return { value: "denied_boarding", span: spanOf(denied), low: false };
  const strong = DELAY_STRONG.exec(text);
  if (strong) return { value: "delay", span: spanOf(strong), low: false };
  const weak = DELAY_WEAK.exec(text);
  if (weak) return { value: "delay", span: spanOf(weak), low: !delayStated };
  return undefined;
}

// ---- the delay ---------------------------------------------------------------------------------------------

const HOURS = "ghante|ghanta|ghnte|ghantey|घंटे|घंटा|घण्टे|घण्टा|hours?|hrs?|h";
const MINUTES = "minutes?|mins?|मिनट";
const LATE = "(?:ki\\s+|की\\s+|ka\\s+)?(?:deri|late|lete|vilamb|देरी|लेट|विलंब|विलम्ब|delay(?:ed)?)";
const DELAY_RE = new RegExp(
  `(?<![${W}.])(\\d+(?:\\.\\d+)?)\\s*(${nfc(HOURS)}|${nfc(MINUTES)})(?:\\s*(?:aur\\s*|और\\s*)?(\\d+)\\s*(?:${nfc(MINUTES)}))?\\s*${nfc(LATE)}(?![${W}])`,
  "iu",
);
const HOURS_ONLY = new RegExp(`^(?:${nfc(HOURS)})$`, "iu");

/** "2 ghante late", "2 ghante 30 minute late", "45 minute ki deri", "2 घंटे की देरी". Spelled-out numbers ("डेढ़ घंटे") are not read. Minutes in all. */
export function delayHinglish(text: string): Hit<number> | undefined {
  const m = DELAY_RE.exec(text);
  if (!m) return undefined;
  const n = Number(m[1]);
  const minutes = Math.round(HOURS_ONLY.test(m[2]!) ? n * 60 : n) + (m[3] ? Number(m[3]) : 0);
  return minutes > 0 ? { value: minutes, span: spanOf(m) } : undefined;
}

/** Words that come before a time and mean it is the new one: "ab 08:30 baje", "अब 08:30". */
export const NEW_TIME_BEFORE = new RegExp(`(?<![${W}])(?:ab|abhi|naya|nayi|nai|अब|नया|नई|नये|संशोधित)(?![${W}])[^.]*$`, "iu");

// ---- the date ----------------------------------------------------------------------------------------------

const HI_MONTHS: [number, string][] = [
  [1, "जनवरी|janvari"],
  [2, "फ़रवरी|फरवरी|farvari|pharvari"],
  [3, "मार्च"],
  [4, "अप्रैल|अप्रेल"],
  [5, "मई|mai"],
  [6, "जून|joon"],
  [7, "जुलाई|julai"],
  [8, "अगस्त|agast"],
  [9, "सितंबर|सितम्बर|sitambar"],
  [10, "अक्टूबर|अक्तूबर|aktubar"],
  [11, "नवंबर|नवम्बर|navambar"],
  [12, "दिसंबर|दिसम्बर|disambar"],
];

/** "21 दिसंबर", "21 disambar", "21 दिसंबर 2026". The year is optional, as in the English reader. */
export function dateHinglish(text: string): { d: number; m: number; y?: number; span: Span } | undefined {
  for (const [m, names] of HI_MONTHS) {
    const re = new RegExp(`(?<![${W}])(\\d{1,2})\\s*(?:th|तारीख|tareekh|tarikh)?\\s*(?:${nfc(names)})(?![${W}])(?:,?\\s*(\\d{4})(?!\\d))?`, "iu");
    const hit = re.exec(text);
    if (hit) return { d: Number(hit[1]), m, ...(hit[2] ? { y: Number(hit[2]) } : {}), span: spanOf(hit) };
  }
  return undefined;
}

// ---- the route ---------------------------------------------------------------------------------------------

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
let routeRe: { re: RegExp; code: Map<string, string> } | undefined;

function routeRegex() {
  if (!routeRe) {
    const places = placeNames();
    const names = places.map((p) => escapeRe(nfc(p.name))).join("|");
    // NAME se NAME, NAME to NAME, NAME से NAME, NAME - NAME, NAME → NAME
    const link = "\\s+(?:se|to|से|tak|तक)\\s+|\\s*(?:-|–|—|→|>|/)\\s*";
    routeRe = {
      re: new RegExp(`(?<![${W}])(${names})(?:${link})(${names})(?![${W}])`, "iu"),
      code: new Map(places.map((p) => [p.name, p.code])),
    };
  }
  return routeRe;
}

/** "Delhi se Mumbai", "Delhi to Bombay", "दिल्ली से मुंबई". A place with two airports (Goa) is not read: the passenger says which. */
export function routeHinglish(text: string): { from: Hit<string>; to: Hit<string> } | undefined {
  const { re, code } = routeRegex();
  const m = re.exec(text);
  if (!m) return undefined;
  const key = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
  const from = code.get(key(m[1]!));
  const to = code.get(key(m[2]!));
  if (!from || !to || from === to) return undefined;
  const a = spanOf(m, 1);
  const b = { start: m.index! + m[0].length - m[2]!.length, end: m.index! + m[0].length };
  return { from: { value: from, span: a }, to: { value: to, span: b } };
}

// ---- the airline -------------------------------------------------------------------------------------------

/** The airline named in Devanagari or another spelling ("इंडिगो", "Spice Jet"). */
export function airlineHinglish(text: string): Hit<string> | undefined {
  for (const [alias, name] of airlineAliases()) {
    const m = phrase(escapeRe(alias)).exec(text);
    if (m) return { value: name, span: spanOf(m) };
  }
  return undefined;
}

// ---- the reason --------------------------------------------------------------------------------------------

/** Words that end a reason when read backwards from "ke kaaran": the sentence around it, not the reason. */
const STOP = new Set(
  [
    "hai", "hain", "he", "tha", "thi", "the", "ho", "hui", "hua", "gayi", "gaya", "gai", "gae", "gaye", "kar", "di", "diya", "diye",
    "aapki", "aapka", "aapke", "apki", "apka", "apke", "hamari", "humari", "flight", "udaan", "udan", "ko", "ka", "ki", "ke", "se", "par", "pe", "me",
    "mein", "ne", "aur", "lekin", "kripya", "ab", "aaj", "kal", "subah", "shaam", "raat", "baje", "scheduled", "departure", "dear", "customer",
    "है", "हैं", "था", "थी", "थे", "हो", "हुई", "हुआ", "गई", "गया", "गयी", "गए", "कर", "दी", "दिया", "आपकी", "आपका", "आपके", "हमारी", "उड़ान", "फ्लाइट",
    "को", "का", "की", "के", "से", "पर", "में", "और", "लेकिन", "कृपया", "अब", "आज", "कल", "सुबह", "शाम", "रात", "बजे", "प्रिय", "ग्राहक",
  ].map((w) => nfc(w).toLowerCase()),
);

const CONNECTORS = new Set(["ki", "ke", "ka", "की", "के", "का"]);

const REASON_AFTER = new RegExp(`(?<![${W}])(?:kaa?ran|karan|wajah|vajah|कारण|वजह)\\s*[:：-]\\s*([^.,;\\n।]+)`, "iu");
const REASON_BEFORE = new RegExp(
  `(?<![${W}])(?:(?:ke|ki)\\s+(?:kaa?ran|karan|wajah|vajah|vajh)|kaa?ran(?:on)?\\s+se|karno\\s+se|(?:wajah|vajah|vajh)\\s+se|(?:के|की)\\s+(?:कारण|वजह)|कारणों\\s+से|कारण\\s+से|वजह\\s+से)(?![${W}])`,
  "iu",
);

/** The airline's reason, in its own words: up to three words before "ke kaaran", or what follows "kaaran:". */
export function reasonHinglish(text: string): Hit<string> | undefined {
  const after = REASON_AFTER.exec(text);
  const before = REASON_BEFORE.exec(text);
  if (before && (!after || before.index! < after.index!)) {
    const cut = Math.max(...[".", ",", ";", "।", "\n", "!", "?"].map((c) => text.lastIndexOf(c, before.index!)), -1) + 1;
    const seg = text.slice(cut, before.index!);
    const tokens = [...seg.matchAll(/\S+/g)].map((t) => ({ text: t[0], start: cut + t.index!, end: cut + t.index! + t[0].length }));
    const keep: typeof tokens = [];
    while (tokens.length && keep.length < 4) {
      const t = tokens.pop()!;
      const word = t.text.replace(/[^\p{L}\p{M}\p{N}]/gu, "");
      // "ki", "ke", "ka" inside a reason ("crew ki kami", "चालक दल की कमी") are kept when a reason word is on each side.
      const prev = tokens[tokens.length - 1];
      const prevWord = prev ? prev.text.replace(/[^\p{L}\p{M}\p{N}]/gu, "") : "";
      if (keep.length > 0 && CONNECTORS.has(nfc(word).toLowerCase()) && prevWord && !STOP.has(nfc(prevWord).toLowerCase()) && !/\d/.test(prev!.text) && keep.length < 3) {
        keep.unshift(t);
        continue;
      }
      if (!word || STOP.has(nfc(word).toLowerCase()) || /\d/.test(t.text) || /^[A-Z]{2,3}[–-]/.test(t.text) || /^[A-Z]{3}$/.test(word)) break;
      keep.unshift(t);
    }
    if (keep.length) {
      const start = keep[0]!.start;
      const end = keep[keep.length - 1]!.end;
      return { value: text.slice(start, end), span: { start, end } };
    }
  }
  if (after) {
    const raw = after[1]!;
    const words = raw.trim().split(/\s+/).slice(0, 5).join(" ");
    const start = after.index! + after[0].indexOf(raw);
    return words ? { value: words, span: { start, end: start + words.length } } : undefined;
  }
  return undefined;
}

// ---- is it a flight message --------------------------------------------------------------------------------

/** Words that make a message about a flight, other than the English ones. */
export const FLIGHT_WORDS = phrase("udaan|udan|vimaan|उड़ान|उडान|फ्लाइट|विमान|फ़्लाइट");

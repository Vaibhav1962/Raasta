// Formatting for dates, times, durations and rupees. Date-times are read as the wall-clock
// text they were written with; nothing here converts time zones.

export type Lang = "en" | "hi";

export const IST_OFFSET = "+05:30";
const WALL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/;

export interface Wall {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
}

export function wall(s: string): Wall | null {
  const m = WALL.exec(s);
  if (!m) return null;
  return { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]), h: Number(m[4]), mi: Number(m[5]) };
}

/** "2026-12-18T06:00" (a datetime-local value) to "2026-12-18T06:00:00+05:30". */
export function localToIso(local: string): string | undefined {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) ? `${local}:00${IST_OFFSET}` : undefined;
}

/** "2026-12-18T06:00:00+05:30" to "2026-12-18T06:00". */
export function isoToLocal(iso: string): string {
  const w = wall(iso);
  return w ? iso.slice(0, 16) : "";
}

const pad = (n: number) => String(n).padStart(2, "0");
const locale = (lang: Lang) => (lang === "hi" ? "hi-IN" : "en-IN");

export function fmtTime(s: string): string {
  const w = wall(s);
  return w ? `${pad(w.h)}:${pad(w.mi)}` : "";
}

/** "Fri 18 Dec" */
export function fmtDate(s: string, lang: Lang): string {
  const w = wall(s);
  if (!w) return "";
  const parts = new Intl.DateTimeFormat(locale(lang), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).formatToParts(
    new Date(Date.UTC(w.y, w.mo - 1, w.d)),
  );
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("weekday")} ${get("day")} ${get("month")}`;
}

/** "Fri 18 Dec, 06:00" */
export function fmtDateTime(s: string, lang: Lang): string {
  return `${fmtDate(s, lang)}, ${fmtTime(s)}`;
}

const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "18 December 2026", English, for the letter. */
export function fmtLongDate(s: string): string {
  const w = wall(s);
  return w ? `${w.d} ${LONG_MONTHS[w.mo - 1]} ${w.y}` : "";
}

/** "3 hours 20 minutes", "1 hour", "45 minutes". */
export function fmtDuration(minutes: number, lang: Lang): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (lang === "hi") {
    const hp = h === 1 ? "1 घंटा" : `${h} घंटे`;
    if (h === 0) return `${m} मिनट`;
    return m === 0 ? hp : `${hp} ${m} मिनट`;
  }
  const hp = `${h} ${h === 1 ? "hour" : "hours"}`;
  const mp = `${m} ${m === 1 ? "minute" : "minutes"}`;
  if (h === 0) return mp;
  return m === 0 ? hp : `${hp} ${mp}`;
}

const grouped = (n: number) => n.toLocaleString("en-IN");

/** "₹10,000" for screens. */
export function fmtRupees(n: number): string {
  return `₹${grouped(n)}`;
}

/** "Rs. 10,000" for the letter and the email link. */
export function fmtRs(n: number): string {
  return `Rs. ${grouped(n)}`;
}

/** Fills {name} placeholders. A missing parameter is a bug, so it throws. */
export function fill(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    if (!(key in params)) throw new Error(`missing parameter {${key}} in "${template}"`);
    return String(params[key]);
  });
}

const NBSP = " ";

/**
 * Display-only line-break control: no space inside a short parenthesis, so "(CAR 1.4, 1.5)" never splits across
 * lines, and the last two or three words joined, so a short last line ("हो") cannot happen. Only spaces change, and only
 * to non-breaking ones; no word, number or clause is touched, and the text it is given is not altered anywhere else.
 */
export function keepTogether(text: string): string {
  const bound = text.replace(/\([^()]{1,28}\)/g, (m) => m.replace(/ /g, NBSP));
  const words = bound.split(" ");
  if (words.length < 3) return bound;
  // The last two words stay together; when those two are short (like "न हो"), the word before joins them too.
  const tail = words.length >= 4 && words[words.length - 2]!.length + words[words.length - 1]!.length < 7 ? 3 : 2;
  return words.slice(0, -tail).concat(words.slice(-tail).join(NBSP)).join(" ");
}

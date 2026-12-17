// Full date-time parsing. An offset is required so that "00:20 the same night"
// can never be read as the wrong day.

export interface Parsed {
  /** Milliseconds since the epoch. */
  instantMs: number;
  /** Local wall-clock minutes since midnight, as written in the string. */
  localMinutes: number;
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})$/;

export function parseDateTime(value: unknown): Parsed | null {
  if (typeof value !== "string") return null;
  const m = ISO.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s, off] = m;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = s === undefined ? 0 : Number(s);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  let offsetMinutes = 0;
  if (off !== "Z") {
    const sign = off!.startsWith("-") ? -1 : 1;
    const oh = Number(off!.slice(1, 3));
    const om = Number(off!.slice(4, 6));
    if (oh > 23 || om > 59) return null;
    offsetMinutes = sign * (oh * 60 + om);
  }
  const utc = Date.UTC(year, month - 1, day, hour, minute, second);
  return { instantMs: utc - offsetMinutes * 60_000, localMinutes: hour * 60 + minute };
}

/** Whole minutes from a to b, rounded down. Negative when b is before a. */
export function minutesBetween(a: Parsed, b: Parsed): number {
  return Math.floor((b.instantMs - a.instantMs) / 60_000);
}

/** "20:00" to 1200. */
export function clockToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

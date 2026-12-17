import { decide, defaultRules, type Decision, type Entitlement, type EntitlementKind, type Facts, type Outcome } from "../rules";

const IST = 330;

/** ISO string in +05:30, `minutes` after `base`. */
export function at(base: string, minutes: number): string {
  const ms = Date.parse(base) + minutes * 60_000 + IST * 60_000;
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:00+05:30`;
}

/** Fri 18 Dec 2026, 06:00 IST: the flight in the book. */
export const DEP = "2026-12-18T06:00:00+05:30";

export function cancellation(o: {
  noticeMin: number;
  blockMin: number;
  reason?: string | null;
  fare?: number | null;
  contact?: boolean;
  dep?: string;
}): Facts {
  const dep = o.dep ?? DEP;
  return {
    event: "cancellation",
    airline: "IndiGo",
    flightNumber: "6E 2134",
    scheduledDeparture: dep,
    scheduledArrival: at(dep, o.blockMin),
    toldAt: at(dep, -o.noticeMin),
    reason: o.reason ?? null,
    contactGiven: o.contact ?? true,
    ...(o.fare !== undefined ? { baseFarePlusFuelInr: o.fare } : {}),
  };
}

export function delay(o: {
  delayMin: number;
  blockMin: number;
  reason?: string | null;
  dep?: string;
  domestic?: boolean;
  checkedIn?: boolean;
}): Facts {
  const dep = o.dep ?? DEP;
  return {
    event: "delay",
    airline: "IndiGo",
    flightNumber: "6E 2134",
    scheduledDeparture: dep,
    scheduledArrival: at(dep, o.blockMin),
    delayedDeparture: at(dep, o.delayMin),
    reason: o.reason ?? null,
    ...(o.domestic !== undefined ? { domestic: o.domestic } : {}),
    ...(o.checkedIn !== undefined ? { checkedInOnTime: o.checkedIn } : {}),
  };
}

export function deniedBoarding(o: {
  altMin: number | null;
  fare?: number | null;
  overbooked?: boolean;
}): Facts {
  return {
    event: "denied_boarding",
    airline: "IndiGo",
    flightNumber: "6E 2134",
    scheduledDeparture: DEP,
    alternateDeparture: o.altMin === null ? null : at(DEP, o.altMin),
    ...(o.fare !== undefined ? { baseFarePlusFuelInr: o.fare } : {}),
    ...(o.overbooked !== undefined ? { deniedDueToOverbooking: o.overbooked } : {}),
  };
}

export function run(facts: Facts): Outcome {
  const d: Decision = decide(facts, defaultRules);
  if (d.status !== "ok") throw new Error(`expected an outcome, got rejection: ${JSON.stringify(d)}`);
  return d;
}

export function find(o: Outcome, kind: EntitlementKind): Entitlement {
  const e = o.entitlements.find((x) => x.kind === kind);
  if (!e) throw new Error(`no ${kind} entitlement in ${JSON.stringify(o.entitlements.map((x) => x.kind))}`);
  return e;
}

export const clauseIds = (e: Entitlement) => e.clauses.map((c) => c.id);

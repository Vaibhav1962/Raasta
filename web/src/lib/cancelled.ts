// Evidence: is this flight in the snapshot of IndiGo's published list of cancelled flights?
// The snapshot is the whole list the owner copied by hand (data/indigo-cancelled.json), for one date. Nothing here fetches or
// scrapes anything, and, like the weather module, nothing in the rules engine, the result view, the
// card or the letters imports this file, so it cannot change an amount.

import data from "../../../data/indigo-cancelled.json";

export interface SnapshotRow {
  flight: string;
  from: string;
  to: string;
  date: string;
}

/** The sector as IndiGo's page shows it: "DEL - BLR". */
export const sectorText = (r: SnapshotRow): string => `${r.from} - ${r.to}`;

export interface Snapshot {
  source: { name: string; url: string; url_verified: boolean };
  list_date: string;
  list_date_text: string;
  given_to_praapya_on: string;
  /** When the owner copied the list, if known. */
  fetched_at: string | null;
  /** The owner copied the list on or before this time (ISO with offset). */
  copied_no_later_than: string;
  row_count: number;
  complete: boolean | null;
  flights: SnapshotRow[];
}

export const snapshot = data as unknown as Snapshot;

/** "6E 2011", "6e2011" and "6E-2011" are the same flight. */
export const normFlight = (s: string): string => s.toUpperCase().replace(/[\s-]+/g, "");

export type SnapshotCheck =
  /** Not an IndiGo flight, or not a cancellation: nothing to show. */
  | { kind: "not_applicable" }
  /** The flight is on a different date from the one the snapshot covers. */
  | { kind: "other_date"; flightDate: string }
  /** The flight number and date are in the snapshot. `routeAgrees` is null when the passenger's route is not known or not comparable. */
  | { kind: "listed"; row: SnapshotRow; routeAgrees: boolean | null }
  /** The date is the snapshot's, and the flight number is not among its rows. */
  | { kind: "not_in_snapshot"; rows: number };

interface Args {
  flightNumber: string;
  /** Scheduled departure, local "YYYY-MM-DDTHH:mm". */
  dep: string;
  event: string;
  /** Airport codes of the passenger's route, when known ("" otherwise). */
  from?: string;
  to?: string;
  snap?: Snapshot;
}

export function checkSnapshot({ flightNumber, dep, event, from = "", to = "", snap = snapshot }: Args): SnapshotCheck {
  const flight = normFlight(flightNumber);
  if (event !== "cancellation" || !/^6E\d{1,4}$/.test(flight)) return { kind: "not_applicable" };
  const date = dep.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { kind: "not_applicable" };
  if (date !== snap.list_date) return { kind: "other_date", flightDate: date };
  const row = snap.flights.find((r) => normFlight(r.flight) === flight && r.date === date);
  if (!row) return { kind: "not_in_snapshot", rows: snap.flights.length };
  const routeAgrees = from.length === 3 && to.length === 3 ? row.from === from.toUpperCase() && row.to === to.toUpperCase() : null;
  return { kind: "listed", row, routeAgrees };
}

/**
 * Whether the list check is worth showing at all: only for an IndiGo cancellation on the list's own date. For any
 * other date the list cannot say anything, so the screen hides the check instead of showing "not checked".
 */
export function listCheckApplies(check: SnapshotCheck): check is Extract<SnapshotCheck, { kind: "listed" | "not_in_snapshot" }> {
  return check.kind === "listed" || check.kind === "not_in_snapshot";
}

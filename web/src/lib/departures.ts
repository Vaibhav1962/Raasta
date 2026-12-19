// What the departures board says, and nothing the engine did not say. The status word on a row, the
// row's flight, route and time, and "nothing owed" all come from the engine's decision and the facts it
// was given. The invented rows on the hero board are labelled as samples and never feed a decision.

import { defaultRules, type Decision, type Outcome } from "../../../rules";
import type { Strings } from "../strings/en";
import { doNowSteps, type DoNowStep } from "./doNow";
import { describeOutcome, type ResultView } from "./describe";
import type { Form } from "./form";
import { fill, fmtTime, type Lang } from "./format";
import { codeForCity } from "./iata";
import { laterEntitlements } from "./later";
import type { Today } from "./parseMessage";
import { runSample, sampleList, type Sample } from "./samples";

export type StatusKey = "on_time" | "delayed" | "cancelled" | "denied_boarding";

/** One line of the board: the cells a departures board has. */
export interface BoardRow {
  /** The flight number, which is also the row's id. */
  id: string;
  flight: string;
  from: string;
  to: string;
  /** Scheduled departure, "06:00". */
  time: string;
  /** What the board shows before anything is picked. */
  status: StatusKey;
  /** The samples that land on this row. */
  sampleIds: string[];
  /** The one row that flips from ON TIME to CANCELLED by itself when the page loads. */
  autoplay?: boolean;
}

/**
 * The status word for an outcome. The engine's event is the only input: a cancellation is CANCELLED,
 * a delay is DELAYED, a denied boarding is BOARDING DENIED. A rejected decision has no status.
 */
export function statusOf(decision: Decision): StatusKey | null {
  if (decision.status !== "ok") return null;
  switch (decision.event) {
    case "cancellation":
      return "cancelled";
    case "delay":
      return "delayed";
    case "denied_boarding":
      return "denied_boarding";
  }
}

/**
 * The result screen's view of an outcome, and whether nothing at all is owed. The result screen and the
 * board both ask here, so the row and the pass cannot disagree.
 */
export interface Summary {
  view: ResultView;
  steps: DoNowStep[];
  /** Nothing in cash, nothing to claim and nothing to do: the pass is replaced by "Why nothing is owed". */
  nothingOwed: boolean;
}

export function summarize(form: Form, decision: Outcome, lang: Lang, s: Strings): Summary {
  const view = describeOutcome(decision, lang, s, defaultRules, laterEntitlements(form, decision));
  const steps = doNowSteps(decision, view);
  return { view, steps, nothingOwed: view.tone === "none" && !decision.entitlements.some((e) => e.status === "owed" || e.status === "conditional") };
}

/** The cells for a row from what the passenger's form says (the same facts the engine was given). */
export function cellsFromForm(form: Form): Pick<BoardRow, "flight" | "from" | "to" | "time"> {
  return {
    flight: form.flightNumber.trim() || form.airline.trim(),
    from: form.from ? codeForCity(form.from) : "",
    to: form.to ? codeForCity(form.to) : "",
    time: fmtTime(form.dep),
  };
}

/** Invented flights for the hero board, so it looks like a board. They are labelled as samples on the page. */
const INVENTED: Omit<BoardRow, "sampleIds">[] = [
  { id: "AI 2917", flight: "AI 2917", from: "BOM", to: "DEL", time: "09:15", status: "on_time" },
  { id: "6E 7421", flight: "6E 7421", from: "HYD", to: "MAA", time: "10:40", status: "delayed" },
  { id: "AI 8864", flight: "AI 8864", from: "CCU", to: "DEL", time: "11:05", status: "on_time", autoplay: true },
];

/**
 * The five rows. Two of them are the samples' own flights, read from the samples through the real parser,
 * so picking a sample lands on its row; the other three are invented. Sorted by departure time.
 */
export function departureRows(today: Today): BoardRow[] {
  const byFlight = new Map<string, BoardRow>();
  for (const smp of sampleList()) {
    const run = runSample(smp, today);
    const cells = cellsFromForm(run.form);
    const row = byFlight.get(cells.flight);
    if (row) row.sampleIds.push(smp.id);
    else byFlight.set(cells.flight, { id: cells.flight, ...cells, status: "on_time", sampleIds: [smp.id] });
  }
  const rows = [...byFlight.values(), ...INVENTED.map((r) => ({ ...r, sampleIds: [] as string[] }))];
  return rows.sort((a, b) => a.time.localeCompare(b.time));
}

export function rowForSample(rows: BoardRow[], sample: Sample): BoardRow | undefined {
  return rows.find((r) => r.sampleIds.includes(sample.id));
}

/** The words on a row, as a screen reader gets them and as the tests compare them. */
export function rowText(cells: Pick<BoardRow, "flight" | "from" | "to" | "time">, status: StatusKey, s: Strings): string {
  const route = cells.from && cells.to ? fill(s.result.pass.route, { from: cells.from, to: cells.to }) : "";
  return [cells.flight, route, cells.time, s.board.status[status]].filter(Boolean).join(", ");
}

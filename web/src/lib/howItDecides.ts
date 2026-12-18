// What the "How it decides" page shows: one real sample taken through the six steps, with every figure read from
// the code that does the work. Nothing on the page is typed in by hand: the facts are the parser's and the form's,
// the clause numbers and rules version come from the rules file and the engine's outcome, the check counts come
// from the checker run on the real letter, and the answer is the pass itself. A test compares each with its source.

import { defaultRules, type Outcome } from "../../../rules";
import type { Strings } from "../strings/en";
import { passTiles } from "./boardLines";
import { summarize } from "./departures";
import { fmtDate, fmtTime, type Lang } from "./format";
import { previewLetter } from "./claimPreview";
import type { Today } from "./parseMessage";
import { runSample, sampleList, type Sample, type SampleRun } from "./samples";
import type { FormKey, Source } from "./form";

export interface FactRow {
  key: FormKey;
  label: string;
  value: string;
  source: Source;
}

export interface Walkthrough {
  sample: Sample;
  run: SampleRun & { decision: Outcome };
  facts: FactRow[];
  rules: { version: string; clauses: number; verified: number; used: string[] };
  /** The engine's own reasons, in words (the "Why" lines of the result screen). */
  engineLines: string[];
  checker: { ok: boolean; numbers: number; quotes: number; citations: number };
  answer: { tiles: string[]; condition?: string; note?: string };
}

const when = (local: string, lang: Lang) => (local ? `${fmtDate(local, lang)}, ${fmtTime(local)}` : "");

/** The sample the page follows: the first one on the start screen, a cancellation that is told late. */
export function walkthrough(today: Today, lang: Lang, s: Strings): Walkthrough | null {
  const sample = sampleList()[0];
  if (!sample) return null;
  const run = runSample(sample, today);
  if (run.decision.status !== "ok") return null;
  const decision = run.decision;
  const f = run.form;
  const c = s.confirm;

  const rows: [FormKey, string, string][] = [
    ["event", c.event, f.event ? (c.events[f.event] ?? f.event) : ""],
    ["flightNumber", c.flightNumberLabel, f.flightNumber],
    ["from", c.route, f.from && f.to ? `${f.from} – ${f.to}` : ""],
    ["dep", c.dep, when(f.dep, lang)],
    ["arr", c.arr, when(f.arr, lang)],
    ["told", c.told, f.event === "cancellation" ? when(f.told, lang) : ""],
    ["reason", c.reason, f.reason],
    ["contact", c.contact, f.event === "cancellation" && f.contact ? (f.contact === "yes" ? c.yes : c.no) : ""],
  ];
  const facts = rows.filter(([, , value]) => value !== "").map(([key, label, value]) => ({ key, label, value, source: run.sources[key] ?? "entered" }) as FactRow);

  const used = [...new Set(decision.entitlements.flatMap((e) => e.clauses.map((x) => x.id)))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const clauses = Object.values(defaultRules.clauses);

  const { view } = summarize(run.form, decision, lang, s);
  const letter = previewLetter({ outcome: decision, facts: run.facts, rules: defaultRules, airline: run.form.airline, from: run.form.from.trim(), to: run.form.to.trim() });

  return {
    sample,
    run: run as Walkthrough["run"],
    facts,
    rules: { version: defaultRules._meta.rules_version, clauses: clauses.length, verified: clauses.filter((x) => x.verified).length, used },
    engineLines: view.why,
    checker: { ok: letter.check.ok, numbers: letter.check.numbers.checked, quotes: letter.check.quotes.checked, citations: letter.check.citations.checked },
    answer: { tiles: passTiles(view, s), condition: view.passCondition, note: view.passNote },
  };
}

// "What decides it": the facts an answer rests on, each marked as read from her message or entered by her, and
// "what would change this". Every figure here comes from the outcome the engine gave or from another run of the same
// engine with one fact changed (as lib/later.ts does for a longer delay); nothing is a rule of its own.

import type { Outcome } from "../../../rules";
import { defaultRules } from "../../../rules";
import type { Strings } from "../strings/en";
import { describeOutcome, limitsFrom, type ChangeItem } from "./describe";
import { addMinutesLocal, evaluate, type Form, type FormKey, type Sources } from "./form";
import { fill, fmtDuration, fmtRupees, type Lang } from "./format";

export interface FactLine {
  key: "reason" | "notice" | "block" | "delay" | "fare" | "alternate";
  label: string;
  value: string;
  /** Read from the message, or typed by her. Null when the fact was not given. */
  origin: "message" | "entered" | null;
}

/** Where a fact came from: "message" only if every form field it is worked out from was read from the message. */
function originOf(sources: Sources, form: Form, keys: FormKey[]): FactLine["origin"] {
  const given = keys.filter((k) => String(form[k] ?? "").trim() !== "");
  if (given.length === 0) return null;
  return given.every((k) => sources[k] === "message") ? "message" : "entered";
}

export function decidingFacts(form: Form, sources: Sources, o: Outcome, lang: Lang, s: Strings): FactLine[] {
  const d = s.decides;
  const f = d.facts;
  const out: FactLine[] = [];
  const reason = form.reason.trim();
  const dur = (m: number | undefined) => fmtDuration(m ?? 0, lang);
  const fare = Number(form.fare);
  const fareLine: FactLine = { key: "fare", label: f.fare, value: form.fare.trim() !== "" && fare > 0 ? fmtRupees(fare) : d.fareNone, origin: originOf(sources, form, ["fare"]) };

  if (o.event === "cancellation") {
    out.push({ key: "reason", label: f.reason, value: reason || d.notGiven, origin: originOf(sources, form, ["reason"]) });
    if (o.derived.effectiveNoticeMinutes !== undefined && !o.derived.toldAfterDeparture) out.push({ key: "notice", label: f.notice, value: fill(d.before, { duration: dur(o.derived.effectiveNoticeMinutes) }), origin: originOf(sources, form, ["told", "dep"]) });
    if (o.derived.blockMinutes !== undefined) out.push({ key: "block", label: f.block, value: dur(o.derived.blockMinutes), origin: originOf(sources, form, ["dep", "arr"]) });
    out.push(fareLine);
  } else if (o.event === "delay") {
    out.push({ key: "delay", label: f.delay, value: dur(o.derived.delayMinutes), origin: originOf(sources, form, ["dep", "delayed"]) });
    out.push({ key: "reason", label: f.reason, value: reason || d.notGiven, origin: originOf(sources, form, ["reason"]) });
  } else {
    const off = o.derived.alternateOffsetMinutes;
    out.push({ key: "alternate", label: f.alternate, value: off === null || off === undefined ? s.result.why.noAlt : fill(s.result.why.altOffset, { offset: dur(Math.max(0, off)) }), origin: originOf(sources, form, ["alt", "altAt", "dep"]) });
    out.push(fareLine);
  }
  return out;
}

/** "What would change this". For a delay, the engine's answer at each longer delay (already in the view); for a cancellation, the answer had she been told in time. */
export function whatWouldChange(form: Form, o: Outcome, lang: Lang, s: Strings, viewChanges: ChangeItem[]): ChangeItem[] {
  const out = [...viewChanges];
  if (o.event === "cancellation" && !o.derived.informedPer331 && form.dep && o.entitlements.some((e) => e.kind === "cash_compensation" && (e.status === "owed" || e.status === "conditional"))) {
    const limit = limitsFrom(defaultRules).noticeLimit;
    const variant = evaluate({ ...form, told: addMinutesLocal(form.dep, -limit) }).decision;
    if (variant.status === "ok") {
      const row = describeOutcome(variant, lang, s, defaultRules).rows.find((r) => r.kind === "cash_compensation");
      if (row) out.push({ when: fill(s.decides.noticeChange, { limit: fmtDuration(limit, lang) }), title: row.title, statusLine: row.statusLine, cite: row.cite });
    }
  }
  return out;
}

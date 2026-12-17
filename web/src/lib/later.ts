// "What would change this": the same facts with a longer delay, run through the real engine.
// The only thing changed is the new departure time, and the amount of the change is the threshold
// the rules file gives for that entitlement. Nothing here is a rule of its own, so it can never promise
// something the engine would refuse.

import type { Entitlement, Outcome } from "../../../rules";
import { addMinutesLocal, evaluate, type Form } from "./form";

/** For each entitlement that is "not yet" because the delay is under its threshold: that entitlement as the engine decides it once the delay passes the threshold. */
export function laterEntitlements(form: Form, o: Outcome): Map<string, Entitlement> {
  const out = new Map<string, Entitlement>();
  if (o.event !== "delay" || !form.dep) return out;
  for (const e of o.entitlements) {
    if (e.status !== "not_yet" || !e.threshold) continue;
    // inclusive: a delay equal to the threshold counts. Otherwise it has to be more than the threshold.
    const minutes = e.threshold.delayMinutes + (e.threshold.inclusive ? 0 : 1);
    const d = evaluate({ ...form, delayed: addMinutesLocal(form.dep, minutes) }).decision;
    if (d.status !== "ok") continue;
    const same = d.entitlements.find((x) => x.kind === e.kind);
    if (same) out.set(e.kind, same);
  }
  return out;
}

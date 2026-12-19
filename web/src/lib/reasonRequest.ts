// The short message that asks the airline for the reason in writing. A fixed template, like the claim
// letter: the only quote is CAR 3.10.3, cut from the rules file, and the checker runs on it every time.

import type { Outcome } from "../../../rules";
import { check, eventSentence, FOOTER, type LetterInput } from "./letter";
import { fmtLongDate } from "./format";
import { quoteBetween } from "./quotes";
import type { CheckResult } from "../../../checker/check";

const OPEN = new Set(["owed", "conditional"]);

/** The one clause the message quotes. It is on the owner's list of clauses to verify (npm run clauses). */
export const REASON_CLAUSE = "3.10.3";

/** CAR 3.10.3 speaks of cancellations and delays only, so there is no such message for a denied boarding. */
export function canAskReason(o: Outcome): boolean {
  return (o.event === "cancellation" || o.event === "delay") && o.entitlements.some((e) => OPEN.has(e.status));
}

/**
 * The reason can be asked for in writing after any cancellation or delay, whether or not anything is owed: 3.10.3 is about
 * the airline's counters telling passengers why, and says nothing about a payment. (A denied boarding has no such paragraph.)
 */
export function canAskReasonInWriting(o: Outcome): boolean {
  return o.event === "cancellation" || o.event === "delay";
}

export function buildReasonRequest(i: LetterInput): string {
  const q = quoteBetween(i.rules, REASON_CLAUSE, "Airline counters at airports shall disseminate", "attend to their grievances.");
  const what = i.outcome.event === "delay" ? "delay" : "cancellation";
  return [
    `Dear ${i.airline.trim()} team,`,
    eventSentence(i),
    `Please tell me in writing the reason for this ${what}.`,
    `The CAR says: “${q.text}” (para ${q.clauseId}).`,
    `Regards,\n${i.name.trim() || "[your name]"}`,
    FOOTER,
  ].join("\n\n");
}

export interface ChosenReasonRequest {
  text: string;
  check: CheckResult;
}

export function chooseReasonRequest(i: LetterInput): ChosenReasonRequest {
  const text = buildReasonRequest(i);
  return { text, check: check(i, text) };
}

export function reasonSubject(i: LetterInput): string {
  return `Reason for flight ${i.facts.flightNumber}, ${fmtLongDate(i.facts.scheduledDeparture!)}`;
}

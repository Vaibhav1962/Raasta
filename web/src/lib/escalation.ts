// Escalation letters: nodal officer, appellate authority, and the text for AirSewa. Same
// rules as the claim letter: a fixed template filled from the engine's outcome, quotes from
// the rules file, and the checker has the last word. Nothing is sent for the passenger.

import { askLines, check, eventSentence, FOOTER, leadQuote, REPLY_DAYS, type LetterInput } from "./letter";
import { fmtLongDate } from "./format";
import type { StepKey } from "./ladder";
import { quoteBetween } from "./quotes";
import type { CheckResult } from "../../../checker/check";

export type EscalationStep = "nodal_officer" | "appellate_authority" | "airsewa";

export interface PriorStep {
  key: StepKey;
  /** When it was sent, "YYYY-MM-DDTHH:MM". */
  at: string;
}

export interface EscalationInput extends LetterInput {
  step: EscalationStep;
  prior: PriorStep[];
  /** Air India's Case ID from the portal. */
  caseId?: string;
}

function priorSentence(p: PriorStep, i: EscalationInput): string {
  const date = fmtLongDate(p.at);
  const a = i.airline.trim();
  switch (p.key) {
    case "customer_care":
      return i.caseId
        ? `On ${date} I raised a complaint on ${a}'s support portal, Case ID ${i.caseId.trim()}.`
        : `On ${date} I wrote to ${a} customer care about this flight.`;
    case "nodal_officer":
      return `On ${date} I wrote to the ${a} Nodal Officer.`;
    case "appellate_authority":
      return `On ${date} I wrote to the ${a} Appellate Authority.`;
    default:
      return "";
  }
}

export function buildEscalation(i: EscalationInput): string {
  const a = i.airline.trim();
  const greeting = i.step === "nodal_officer" ? `Dear Nodal Officer, ${a},` : i.step === "appellate_authority" ? `Dear Appellate Authority, ${a},` : "To the AirSewa grievance team,";
  const prior = i.prior.map((p) => priorSentence(p, i)).filter(Boolean).join(" ");
  const lead = leadQuote(i);
  const rule =
    i.step === "airsewa"
      ? quoteBetween(i.rules, "3.9.2", "The passenger may file", "Portal.")
      : quoteBetween(i.rules, "3.10.4", "Each Airline shall appoint", "time frame.");
  const reply = i.replyDays ?? REPLY_DAYS;

  const parts = [
    greeting,
    `${prior} I have not had a resolution.`.trim(),
    eventSentence(i),
    `Under DGCA CAR Section 3, Series M, Part IV, I request:\n${askLines(i).join("\n")}`,
    ...(lead ? [`The CAR says: “${lead.text}” (para ${lead.clauseId}).`] : []),
    `The CAR also says: “${rule.text}” (para ${rule.clauseId}).`,
    ...(i.step === "airsewa" ? [] : [`Please reply within ${reply} days.`]),
    `Regards,\n${i.name.trim() || "[your name]"}`,
    FOOTER,
  ];
  return parts.join("\n\n");
}

export function checkEscalation(i: EscalationInput, text: string): CheckResult {
  return check(i, text, {
    allowedDates: i.prior.map((p) => p.at),
    requiredText: i.caseId?.trim() && i.prior.some((p) => p.key === "customer_care") ? [i.caseId.trim()] : [],
  });
}

export interface ChosenEscalation {
  text: string;
  check: CheckResult;
}

export function chooseEscalation(i: EscalationInput): ChosenEscalation {
  const text = buildEscalation(i);
  return { text, check: checkEscalation(i, text) };
}

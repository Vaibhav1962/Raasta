// The claim letter. With MODEL_PROVIDER=none this is the whole letter: a fixed English
// template filled from the engine's outcome, with quotes taken from the rules file. When a
// model words a letter later, chooseLetter() runs the checker on it and falls back to this
// template on any failure, every time.

import type { Entitlement, Facts, Outcome, RulesFile } from "../../../rules";
import { checkLetter, type CheckResult } from "../../../checker/check";
import { limitsFrom } from "./describe";
import { fmtDuration, fmtLongDate, fmtRs, fmtTime } from "./format";
import { quoteFor } from "./quotes";

/** Praapya's reminder gap, not a legal deadline. */
export const REPLY_DAYS = 15;
export const FOOTER = "Praapya checks Indian airline rules. It isn't legal advice.";

export interface LetterInput {
  outcome: Outcome;
  facts: Facts;
  rules: RulesFile;
  airline: string;
  from: string;
  to: string;
  name: string;
  /** The booking reference, typed on the letter screen and held in memory only: never stored, never logged. */
  pnr?: string;
  replyDays?: number;
}

const OPEN = new Set(["owed", "conditional"]);
const EXCUSE = new Set(["1.4", "1.5", "3.4.4"]);

/** A booking reference as the letter prints it: 5 to 8 letters or digits, upper case. Anything else is left out, not guessed at. */
export function cleanPnr(raw: string | undefined): string {
  const v = (raw ?? "").replace(/\s+/g, "").toUpperCase();
  return /^[A-Z0-9]{5,8}$/.test(v) ? v : "";
}

export function paras(ids: string[]): string {
  const u = [...new Set(ids)];
  if (u.length === 0) return "";
  if (u.length === 1) return `para ${u[0]}`;
  return `paras ${u.slice(0, -1).join(", ")} and ${u[u.length - 1]}`;
}

/** First-person wording of an open condition; "" when the request already says it. */
export function conditionPhrase(code: string, e: Entitlement): string {
  switch (code) {
    case "unless_extraordinary_circumstances": {
      const p = paras(e.clauses.map((c) => c.id).filter((id) => EXCUSE.has(id)));
      return `unless the reason is one of the extraordinary circumstances${p ? ` (${p})` : ""}`;
    }
    case "checked_in_on_time":
      return "if I checked in on time";
    case "reported_for_original_flight":
      return "if I had already reported for my original flight";
    case "elects_alternate_flight":
      return "if I choose an alternate flight";
    case "denied_due_to_overbooking":
      return "if my boarding was denied because the flight was oversold";
    default:
      return ""; // hotel_when_necessary and waiting_for_alternate_flight are already in the request
  }
}

export function eventSentence(i: LetterInput): string {
  const { facts: f, outcome: o } = i;
  const route = i.from && i.to ? ` from ${i.from} to ${i.to}` : "";
  const date = fmtLongDate(f.scheduledDeparture!);
  const flight = `${f.flightNumber}${route} on ${date}`;
  const reason = typeof f.reason === "string" && f.reason.trim() ? f.reason.trim() : null;

  if (o.event === "cancellation") {
    const told = f.toldAt!;
    const when = o.derived.toldAfterDeparture
      ? ", after the scheduled departure"
      : `, ${fmtDuration(o.derived.effectiveNoticeMinutes ?? 0, "en")} before departure`;
    return `Flight ${flight} was cancelled. I was told at ${fmtTime(told)} on ${fmtLongDate(told)}${when}${reason ? `, and the reason given was “${reason}”` : ""}.`;
  }
  if (o.event === "delay") {
    const newer = f.delayedDeparture!;
    const sameDay = fmtLongDate(newer) === fmtLongDate(f.scheduledDeparture!);
    return (
      `Flight ${flight} was due to leave at ${fmtTime(f.scheduledDeparture!)} and is now expected to leave at ${fmtTime(newer)}${sameDay ? "" : ` on ${fmtLongDate(newer)}`}, ` +
      `a delay of ${fmtDuration(o.derived.delayMinutes ?? 0, "en")}.${reason ? ` The reason given was “${reason}”.` : ""}`
    );
  }
  const off = o.derived.alternateOffsetMinutes;
  const after = off === null || off === undefined ? " I was not put on another flight." : off > 0 ? ` I was put on a flight leaving ${fmtDuration(off, "en")} later.` : "";
  return `I was denied boarding on flight ${flight} against my will.${after}`;
}

export function askLines(i: LetterInput): string[] {
  const o = i.outcome;
  const lim = limitsFrom(i.rules);
  const cashOpen = o.entitlements.find((e) => e.kind === "cash_compensation" && OPEN.has(e.status) && e.amount);
  const lines: string[] = [];

  for (const e of o.entitlements) {
    if (!OPEN.has(e.status)) continue;
    // Meals while waiting at the airport are asked for at the counter, on the card, not in a claim letter.
    if (e.kind === "airport_facilities") continue;
    // 3.3.2 offers another flight, or a refund with compensation: say it as one request.
    if (e.kind === "refund_or_alternate" && o.event === "cancellation" && cashOpen) continue;

    const cite = paras(e.clauses.map((c) => c.id).filter((id) => !EXCUSE.has(id)));
    const conds = [...e.conditions]
      .sort((a, b) => Number(b === "unless_extraordinary_circumstances") - Number(a === "unless_extraordinary_circumstances"))
      .map((c) => conditionPhrase(c, e))
      .filter(Boolean);
    let text: string;
    switch (e.kind) {
      case "refund_or_alternate":
        text =
          e.ruleId === "delay.alternate_or_refund"
            ? `Another flight within ${fmtDuration(lim.altWindow, "en")}, or a full refund`
            : e.ruleId === "denied.tiers"
              ? "A full refund"
              : "Another flight, or a full refund, as acceptable to me";
        break;
      case "cash_compensation": {
        const a = e.amount!;
        const money = `${a.upTo ? "up to " : ""}${fmtRs(a.inr)}`;
        const refund = e.withFullRefund ? "a full refund and compensation" : "compensation";
        text = o.event === "cancellation" ? `Either another flight that is acceptable to me, or ${refund} of ${money}` : `${e.withFullRefund ? "A full refund and compensation" : "Compensation"} of ${money}`;
        break;
      }
      case "meals":
        text = "Meals and refreshments while I wait";
        break;
      case "hotel":
        text = "A hotel and transfers, when necessary";
        break;
    }
    lines.push(`- ${text}${cite ? ` (${cite})` : ""}${conds.length ? `, ${conds.join(" and ")}` : ""}.`);
  }
  return lines;
}

/**
 * What every claim letter also asks, in one sentence: the reason in writing (3.10.3, for a cancellation or a delay) and
 * payment of any compensation in cash or by bank transfer (3.7.1, when cash is open). One sentence, so the letter stays
 * short enough for an email link.
 */
export function extraRequests(i: LetterInput, cashOpen: boolean): string[] {
  const o = i.outcome;
  const reason = (o.event === "cancellation" || o.event === "delay") && Boolean(i.rules.clauses["3.10.3"]);
  const pay = cashOpen && Boolean(i.rules.clauses["3.7.1"]);
  if (reason && pay) return ["Please also give me the reason in writing (para 3.10.3) and pay any compensation in cash or by bank transfer (para 3.7.1)."];
  if (reason) return ["Please also give me the reason in writing (para 3.10.3)."];
  if (pay) return ["Please pay any compensation in cash or by bank transfer (para 3.7.1)."];
  return [];
}

/** The standard letter. */
export function buildLetter(i: LetterInput): string {
  const o = i.outcome;
  const reply = i.replyDays ?? REPLY_DAYS;
  const cashOpen = o.entitlements.some((e) => e.kind === "cash_compensation" && OPEN.has(e.status));
  const lead =
    o.entitlements.find((e) => e.kind === "cash_compensation" && OPEN.has(e.status) && e.amount) ?? o.entitlements.find((e) => OPEN.has(e.status));
  const q = lead ? quoteFor(lead, i.rules, cashOpen) : null;

  const parts = [
    `Dear ${i.airline.trim()} team,`,
    eventSentence(i),
    ...(cleanPnr(i.pnr) ? [`Booking reference (PNR): ${cleanPnr(i.pnr)}`] : []),
    `Under DGCA CAR Section 3, Series M, Part IV, I request:\n${askLines(i).join("\n")}`,
    ...(q ? [`The CAR says: “${q.text}” (para ${q.clauseId}).`] : []),
    ...extraRequests(i, cashOpen),
    `Please reply within ${reply} days.`,
    `Regards,\n${i.name.trim() || "[your name]"}`,
    FOOTER,
  ];
  return parts.join("\n\n");
}

export function check(i: LetterInput, text: string, extra: { allowedDates?: string[]; requiredText?: string[] } = {}): CheckResult {
  return checkLetter({
    text,
    outcome: i.outcome,
    facts: i.facts,
    rules: i.rules,
    route: i.from && i.to ? { from: i.from, to: i.to } : undefined,
    allowedDurations: [(i.replyDays ?? REPLY_DAYS) * 1440],
    ...extra,
  });
}

/** The lead entitlement's quote, shared by the claim letter and the escalation letters. */
export function leadQuote(i: LetterInput) {
  const o = i.outcome;
  const cashOpen = o.entitlements.some((e) => e.kind === "cash_compensation" && OPEN.has(e.status));
  const lead = o.entitlements.find((e) => e.kind === "cash_compensation" && OPEN.has(e.status) && e.amount) ?? o.entitlements.find((e) => OPEN.has(e.status));
  return lead ? quoteFor(lead, i.rules, cashOpen) : null;
}

export interface ChosenLetter {
  text: string;
  check: CheckResult;
  /** A candidate was offered, failed the checker, and the standard letter was used instead. */
  usedStandard: boolean;
}

/** A model-worded candidate is used only if it passes every check; otherwise the standard letter. */
export function chooseLetter(i: LetterInput, candidate?: string): ChosenLetter {
  if (candidate !== undefined) {
    const c = check(i, candidate);
    if (c.ok) return { text: candidate, check: c, usedStandard: false };
  }
  const text = buildLetter(i);
  return { text, check: check(i, text), usedStandard: candidate !== undefined };
}

export function mailtoHref(to: string | null, subject: string, body: string): string {
  const enc = (s: string) => encodeURIComponent(s.replace(/\r?\n/g, "\r\n"));
  return `mailto:${to ?? ""}?subject=${enc(subject)}&body=${enc(body)}`;
}

/** A Gmail compose window with the letter filled in. Opening it sends nothing; the passenger sends it from Gmail. */
export function gmailHref(to: string | null, subject: string, body?: string): string {
  // encodeURIComponent leaves ! ' ( ) * alone; they are encoded as well, as mail clients and chat apps that make links clickable stop at them.
  const enc = (s: string) => encodeURIComponent(s.replace(/\r\n/g, "\n")).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  // With no body (the letter is too long for a link) there is no body parameter at all: only To and the subject.
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${enc(to ?? "")}&su=${enc(subject)}${body === undefined ? "" : `&body=${enc(body)}`}`;
}

export function claimSubject(facts: Facts): string {
  return `Claim: flight ${facts.flightNumber}, ${fmtLongDate(facts.scheduledDeparture!)}`;
}

export function letterSubject(i: LetterInput): string {
  return claimSubject(i.facts);
}

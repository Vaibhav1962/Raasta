// The escalation ladder: customer care, nodal officer, appellate authority, AirSewa,
// consumer commission. Pure state and dates, no screen. The 15-day gaps are Praapya's
// reminders, not legal deadlines.

import type { AirlineEntry } from "./directory";
import { airsewa } from "./directory";
import { addMinutesLocal } from "./form";

export const GAP_DAYS = 15;

export const STEP_ORDER = ["customer_care", "nodal_officer", "appellate_authority", "airsewa", "consumer_commission"] as const;
export type StepKey = (typeof STEP_ORDER)[number];

export interface Reply {
  at: string;
  outcome: "paid" | "refused" | "more_info";
}

export interface LadderState {
  /** When each step was sent or filed, "YYYY-MM-DDTHH:MM". */
  sent: Partial<Record<StepKey, string>>;
  /** Air India's Case ID, needed for step 2. */
  caseId: string;
  reply?: Reply;
}

export const emptyLadder: LadderState = { sent: {}, caseId: "" };

export type StepStatus = "sent" | "ready" | "waiting" | "blocked" | "upcoming" | "last" | "resolved";

export interface StepView {
  key: StepKey;
  number: number;
  status: StepStatus;
  sentAt?: string;
  /** When the step becomes ready if there is no reply. */
  dueAt?: string;
  channel: "email" | "portal" | "web" | "info";
  /** The mailbox or web address, when the directory has a verified one. */
  address?: string;
  /** False for an airline the directory does not cover. */
  verified: boolean;
  needsCaseId: boolean;
}

export const addDays = (local: string, days: number) => addMinutesLocal(local, days * 1440);

export function nowLocal(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Records a step as sent. A new step clears any earlier reply, which no longer applies. */
export function markSent(state: LadderState, key: StepKey, at: string): LadderState {
  const { reply: _dropped, ...rest } = state;
  return { ...rest, sent: { ...state.sent, [key]: at } };
}

export function recordReply(state: LadderState, reply: Reply): LadderState {
  return { ...state, reply };
}

function dueFor(prevSent: string, reply: Reply | undefined): string {
  if (reply?.outcome === "refused") return reply.at; // a refusal makes the next step ready now
  if (reply?.outcome === "more_info") return addDays(reply.at, GAP_DAYS); // they asked for more: the gap restarts
  return addDays(prevSent, GAP_DAYS);
}

function channelFor(key: StepKey, entry: AirlineEntry | undefined): Pick<StepView, "channel" | "address" | "verified"> {
  switch (key) {
    case "customer_care":
      if (!entry) return { channel: "email", verified: false };
      return entry.customer_care.kind === "portal"
        ? { channel: "portal", address: entry.customer_care.portal_url ?? entry.customer_care.page_url, verified: true }
        : { channel: "email", address: entry.customer_care.email ?? undefined, verified: Boolean(entry.customer_care.email) };
    case "nodal_officer":
      return entry ? { channel: "email", address: entry.nodal_officer.email, verified: true } : { channel: "email", verified: false };
    case "appellate_authority":
      return entry ? { channel: "email", address: entry.appellate_authority.email, verified: true } : { channel: "email", verified: false };
    case "airsewa":
      return { channel: "web", address: airsewa.url, verified: airsewa.verified };
    case "consumer_commission":
      return { channel: "info", verified: true };
  }
}

/** The five steps and where each stands at `now` ("YYYY-MM-DDTHH:MM"). */
export function buildLadder(entry: AirlineEntry | undefined, state: LadderState, now: string): StepView[] {
  const actionable = STEP_ORDER.slice(0, 4);
  const current = actionable.findIndex((k) => !state.sent[k]);
  const resolved = state.reply?.outcome === "paid";

  return STEP_ORDER.map((key, i) => {
    const number = i + 1;
    const base = { key, number, ...channelFor(key, entry) };
    const needsCaseId = entry?.customer_care.case_id_needed_for === key && state.caseId.trim() === "";
    const sentAt = state.sent[key];
    if (sentAt) return { ...base, status: "sent" as const, sentAt, needsCaseId: false };
    if (resolved) return { ...base, status: "resolved" as const, needsCaseId: false };

    if (key === "consumer_commission") {
      const prev = state.sent.appellate_authority;
      return { ...base, status: "last" as const, ...(prev ? { dueAt: dueFor(prev, state.reply) } : {}), needsCaseId: false };
    }
    if (i === current) {
      if (i === 0) return { ...base, status: "ready" as const, needsCaseId: false };
      const dueAt = dueFor(state.sent[STEP_ORDER[i - 1]!]!, state.reply);
      const reached = now >= dueAt;
      const status: StepStatus = reached ? (needsCaseId ? "blocked" : "ready") : "waiting";
      return { ...base, status, dueAt, needsCaseId };
    }
    return { ...base, status: "upcoming" as const, needsCaseId: false };
  });
}

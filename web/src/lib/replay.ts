// Replay days: a real date with its public facts, and sample passengers run through the same
// pipeline a real passenger goes through: parse the message, fill in what the message
// cannot say, ask the engine. The passengers are samples written from reported events.

import raw from "../../../data/replays.json";
import { evaluate, formFromParsed, type Form, type Sources } from "./form";
import { parseMessage, type ParsedMessage } from "./parseMessage";
import type { Decision, Facts } from "../../../rules";

export interface Bilingual {
  en: string;
  hi: string;
}
export interface ReplayFact {
  text: Bilingual;
  source_title: string;
  source_url: string;
  verified: boolean;
}
export interface ReplayPassenger {
  id: string;
  /** When the message reached the passenger, "YYYY-MM-DDTHH:MM". */
  received: string;
  message: string;
  /** Scheduled arrival, which an SMS rarely gives. */
  arrival: string;
  contact: "yes" | "no";
  checkedIn?: "yes" | "no";
  expected: {
    refund?: string;
    cash?: { status: string; inr?: number; upTo?: boolean };
    meals?: string;
    hotel?: string;
  };
}
export interface ReplayDay {
  id: string;
  date: string;
  airport: string;
  title: Bilingual;
  facts: ReplayFact[];
  passengers: ReplayPassenger[];
}

const file = raw as unknown as { days: ReplayDay[]; checked_date: string; source_note: string };

export const replayDays = (): ReplayDay[] => file.days;
export const dayById = (id: string): ReplayDay | undefined => file.days.find((d) => d.id === id);

export interface PassengerState {
  parsed: ParsedMessage;
  form: Form;
  sources: Sources;
  facts: Facts;
  decision: Decision;
}

/** Runs one sample passenger through parse, confirm and decide. */
export function passengerState(day: ReplayDay, p: ReplayPassenger): PassengerState {
  const [y, m, d] = day.date.split("-").map(Number) as [number, number, number];
  const parsed = parseMessage(p.message, { y, m, d });
  const { form, sources } = formFromParsed(parsed);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    form[key] = value;
    sources[key] = "entered";
  };
  set("arr", p.arrival);
  if (form.event === "cancellation") {
    set("told", p.received);
    set("contact", p.contact);
  }
  if (form.event === "delay" && p.checkedIn) set("checkedIn", p.checkedIn);
  const { facts, decision } = evaluate(form);
  return { parsed, form, sources, facts, decision };
}

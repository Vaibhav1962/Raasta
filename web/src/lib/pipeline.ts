// One message through the whole pipeline a passenger goes through: read it, fill in what a message
// cannot say, ask the engine. Replay passengers and the start-screen samples both use this.

import type { Decision, Facts } from "../../../rules";
import { evaluate, formFromParsed, type Form, type Sources } from "./form";
import { parseMessage, type ParsedMessage, type Today } from "./parseMessage";

/** What the message cannot say: confirmed by the passenger on the confirm screen. */
export interface MessageContext {
  /** Scheduled arrival, "YYYY-MM-DDTHH:MM". */
  arrival: string;
  /** When the message reached the passenger (cancellations). */
  told?: string;
  contact?: "yes" | "no";
  checkedIn?: "yes" | "no";
}

export interface PipelineResult {
  parsed: ParsedMessage;
  form: Form;
  sources: Sources;
  facts: Facts;
  decision: Decision;
}

export function runMessage(message: string, today: Today, ctx: MessageContext): PipelineResult {
  const parsed = parseMessage(message, today);
  const { form, sources } = formFromParsed(parsed);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    form[key] = value;
    sources[key] = "entered";
  };
  set("arr", ctx.arrival);
  if (form.event === "cancellation") {
    if (ctx.told) set("told", ctx.told);
    if (ctx.contact) set("contact", ctx.contact);
  }
  if (form.event === "delay" && ctx.checkedIn) set("checkedIn", ctx.checkedIn);
  const { facts, decision } = evaluate(form);
  return { parsed, form, sources, facts, decision };
}

// The three one-tap samples on the start screen. Each is a message run through the real
// pipeline, dated tomorrow so it never shows a flight in the past. They are labelled samples.

import raw from "../../../data/samples.json";
import { runMessage, type PipelineResult } from "./pipeline";
import type { Today } from "./parseMessage";

export interface Sample {
  id: string;
  label: { en: string; hi: string };
  message: string;
  context: { arrival: string; received?: string; contact?: "yes" | "no"; checkedIn?: "yes" | "no" };
}

/** The id the sample reference uses where a replay uses a day id. */
export const SAMPLES_ID = "samples";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

export const sampleList = (): Sample[] => (raw as unknown as { samples: Sample[] }).samples;

/** The day after `today`. */
export function tomorrow(today: Today): Today {
  const t = new Date(Date.UTC(today.y, today.m - 1, today.d + 1));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

function dated(text: string, day: Today): string {
  return text.replace("{date}", `${day.d} ${MONTHS[day.m - 1]}`).replace("{iso}", `${day.y}-${pad(day.m)}-${pad(day.d)}`);
}

export interface SampleRun extends PipelineResult {
  message: string;
}

/** Runs a sample, dated the day after `today`, through the real parser and engine. */
export function runSample(s: Sample, today: Today): SampleRun {
  const day = tomorrow(today);
  const message = dated(s.message, day);
  const c = s.context;
  const result = runMessage(message, today, {
    arrival: dated(c.arrival, day),
    ...(c.received ? { told: dated(c.received, day) } : {}),
    ...(c.contact ? { contact: c.contact } : {}),
    ...(c.checkedIn ? { checkedIn: c.checkedIn } : {}),
  });
  return { ...result, message };
}

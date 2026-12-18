// POST /decide: the rules engine behind a function URL. The body is the engine's own input (Facts) and the
// response is the engine's own output (a Decision), so a caller gets exactly what the browser engine gives.
// The rules file is the one in the repo, bundled into the function. Nothing is stored and nothing is logged.

import { decide, defaultRules, type Facts } from "../rules";
import { bodyOf, byteLength, json, methodOf, type FunctionUrlEvent, type FunctionUrlResult } from "./http";

export const MAX_BODY_BYTES = 4096;

type Kind = "string" | "boolean" | "number";
// Every key the engine reads, with its type and the longest text it may hold. Anything else is refused.
const FIELDS: Record<keyof Facts, { kind: Kind; max?: number; required?: boolean }> = {
  event: { kind: "string", max: 20, required: true },
  airline: { kind: "string", max: 60, required: true },
  flightNumber: { kind: "string", max: 12, required: true },
  scheduledDeparture: { kind: "string", max: 40 },
  scheduledArrival: { kind: "string", max: 40 },
  toldAt: { kind: "string", max: 40 },
  reason: { kind: "string", max: 500 },
  contactGiven: { kind: "boolean" },
  baseFarePlusFuelInr: { kind: "number" },
  delayedDeparture: { kind: "string", max: 40 },
  checkedInOnTime: { kind: "boolean" },
  domestic: { kind: "boolean" },
  alternateDeparture: { kind: "string", max: 40 },
  deniedDueToOverbooking: { kind: "boolean" },
};

export type Parsed = { facts: Facts } | { error: string };

/** Checks the shape and size of the input. Whether the values make sense is the engine's job, and it answers a Rejection for those. */
export function parseFacts(value: unknown): Parsed {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return { error: "the body must be a JSON object of facts" };
  const o = value as Record<string, unknown>;
  for (const key of Object.keys(o)) {
    if (!Object.hasOwn(FIELDS, key)) return { error: "the body has a field the engine does not read" };
  }
  for (const [key, spec] of Object.entries(FIELDS)) {
    const v = o[key];
    if (v === undefined || v === null) {
      if (spec.required && v === undefined) return { error: `${key} is required` };
      continue;
    }
    if (typeof v !== spec.kind) return { error: `${key} must be a ${spec.kind}` };
    if (spec.kind === "string" && (v as string).length > spec.max!) return { error: `${key} is too long` };
    if (spec.kind === "number" && !Number.isFinite(v as number)) return { error: `${key} must be a finite number` };
  }
  return { facts: o as unknown as Facts };
}

/** The whole request in one function, so a test can call it without an event. */
export function decideResponse(raw: string): FunctionUrlResult {
  if (byteLength(raw) > MAX_BODY_BYTES) return json(413, { error: `the body can be at most ${MAX_BODY_BYTES} bytes` });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: "the body must be JSON" });
  }
  const parsed = parseFacts(body);
  if ("error" in parsed) return json(400, { error: parsed.error });
  // Both kinds of Decision are answers: a Rejection says what is missing or unusable.
  return json(200, decide(parsed.facts, defaultRules));
}

export async function handler(event: FunctionUrlEvent): Promise<FunctionUrlResult> {
  if (methodOf(event) !== "POST") return json(405, { error: "POST only" });
  return decideResponse(bodyOf(event));
}

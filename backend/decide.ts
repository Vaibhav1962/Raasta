// POST /decide: the rules engine behind a function URL. The body is the engine's own input (Facts) and the
// response is the engine's own output (a Decision), so a caller gets exactly what the browser engine gives.
// The rules file is the one in the repo, bundled into the function. Nothing is stored. The only thing logged is
// one counter line per request (backend/metrics.ts): a case or a kind from a closed list, never the request.

import { decide, defaultRules, type Facts } from "../rules";
import { caseOf, recordMetric, type BadRequestKind, type MetricEvent } from "./metrics";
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

/** A refusal says why in words for the caller, and in one word of a closed list for the counter. */
export type Parsed = { facts: Facts } | { error: string; kind: BadRequestKind };
const bad = (kind: BadRequestKind, error: string): Parsed => ({ error, kind });

/** Checks the shape and size of the input. Whether the values make sense is the engine's job, and it answers a Rejection for those. */
export function parseFacts(value: unknown): Parsed {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return bad("wrong_type", "the body must be a JSON object of facts");
  const o = value as Record<string, unknown>;
  for (const key of Object.keys(o)) {
    if (!Object.hasOwn(FIELDS, key)) return bad("unknown_field", "the body has a field the engine does not read");
  }
  for (const [key, spec] of Object.entries(FIELDS)) {
    const v = o[key];
    if (v === undefined || v === null) {
      if (spec.required && v === undefined) return bad("missing_required", `${key} is required`);
      continue;
    }
    if (typeof v !== spec.kind) return bad("wrong_type", `${key} must be a ${spec.kind}`);
    if (spec.kind === "string" && (v as string).length > spec.max!) return bad("too_long", `${key} is too long`);
    if (spec.kind === "number" && !Number.isFinite(v as number)) return bad("wrong_type", `${key} must be a finite number`);
  }
  return { facts: o as unknown as Facts };
}

/** The whole request in one function, so a test can call it without an event. */
export function decideResponse(raw: string, count: (m: MetricEvent) => void = () => undefined): FunctionUrlResult {
  const refuse = (status: number, kind: BadRequestKind, error: string) => {
    count({ name: "BadRequests", dimension: "Kind", value: kind });
    return json(status, { error });
  };
  if (byteLength(raw) > MAX_BODY_BYTES) return refuse(413, "too_big", `the body can be at most ${MAX_BODY_BYTES} bytes`);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return refuse(400, "bad_json", "the body must be JSON");
  }
  const parsed = parseFacts(body);
  if ("error" in parsed) return refuse(400, parsed.kind, parsed.error);
  // Both kinds of Decision are answers: a Rejection says what is missing or unusable.
  const decision = decide(parsed.facts, defaultRules);
  count({ name: "Decisions", dimension: "Case", value: caseOf(decision) });
  return json(200, decision);
}

export async function handler(event: FunctionUrlEvent): Promise<FunctionUrlResult> {
  if (methodOf(event) !== "POST") return json(405, { error: "POST only" });
  return decideResponse(bodyOf(event), recordMetric);
}

// The claim ladder's one task: LadderStep. A Step Functions execution (one per claim, see design/ladder.md) calls it
// to move a claim's record on. It writes the claim's stage and due time, and keeps the task token the execution is
// waiting on. It sends nothing to anyone, calls nothing but DynamoDB, and logs nothing.
//
// What it may write, on a claim that already exists (it can never create one):
//   stage, nextStepAt, expiresAt   three of the seven public fields
//   wait                           the internal token attribute (see backend/claims.ts)
// Everything it is given is checked first: a claim id of the right shape, an operation and a stage from closed
// lists, whole numbers in range, and no field it does not know.

import { ID_PATTERN, KEEP_DAYS, STAGES, type Stage } from "./claims";

export const OPS = ["sent", "register", "ready", "resolved", "lapsed"] as const;
export type Op = (typeof OPS)[number];
/** What a waiting execution is waiting for: the airline's reply, or her saying she sent the next letter. */
export const WAIT_KINDS = ["reply", "sent"] as const;
export type WaitKind = (typeof WAIT_KINDS)[number];
/** The words the passenger can send, by what the execution is waiting for. */
export const EVENTS = ["sent", "paid", "refused", "more_info"] as const;
export type LadderEventName = (typeof EVENTS)[number];
export const EVENTS_FOR: Record<WaitKind, readonly LadderEventName[]> = { reply: ["paid", "refused", "more_info"], sent: ["sent", "paid"] };

export const MAX_GAP_SECONDS = 31 * 86_400;
export const MAX_TOKEN_CHARS = 4096;
const DAY_MS = 86_400_000;
/** The last rung has no next step, so it has no gap. */
export const LAST_STAGE: Stage = "consumer_commission";

export type StepInput =
  | { op: "sent"; claimId: string; stage: Stage; gapSeconds: number }
  | { op: "register"; claimId: string; kind: WaitKind; token: string }
  | { op: "ready" | "resolved" | "lapsed"; claimId: string };

/** What a step changes. null means remove the attribute. */
export interface Change {
  stage?: Stage;
  nextStepAt?: string | null;
  expiresAt?: number;
  wait?: { token: string; kind: WaitKind } | null;
}

export interface StepStore {
  /** Applies the change to an existing claim. Throws Error("ClaimMissing") if there is no such claim. */
  update(claimId: string, change: Change): Promise<void>;
}

const ALLOWED: Record<Op, readonly string[]> = {
  sent: ["op", "claimId", "stage", "gapSeconds"],
  register: ["op", "claimId", "kind", "token"],
  ready: ["op", "claimId"],
  resolved: ["op", "claimId"],
  lapsed: ["op", "claimId"],
};

export function parseStep(value: unknown): StepInput | { error: string } {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return { error: "input must be an object" };
  const o = value as Record<string, unknown>;
  const op = o.op;
  if (typeof op !== "string" || !(OPS as readonly string[]).includes(op)) return { error: "op must be one of the operations" };
  for (const k of Object.keys(o)) if (!ALLOWED[op as Op].includes(k)) return { error: "input has a field this operation does not take" };
  if (typeof o.claimId !== "string" || !ID_PATTERN.test(o.claimId)) return { error: "claimId must be a claim id" };
  if (op === "sent") {
    if (typeof o.stage !== "string" || !(STAGES as readonly string[]).includes(o.stage)) return { error: "stage must be one of the ladder steps" };
    if (typeof o.gapSeconds !== "number" || !Number.isInteger(o.gapSeconds) || o.gapSeconds < 1 || o.gapSeconds > MAX_GAP_SECONDS) return { error: "gapSeconds must be a whole number of seconds up to 31 days" };
    return { op, claimId: o.claimId, stage: o.stage as Stage, gapSeconds: o.gapSeconds };
  }
  if (op === "register") {
    if (typeof o.kind !== "string" || !(WAIT_KINDS as readonly string[]).includes(o.kind)) return { error: "kind must be reply or sent" };
    if (typeof o.token !== "string" || o.token.length < 1 || o.token.length > MAX_TOKEN_CHARS) return { error: "token must be a task token" };
    return { op, claimId: o.claimId, kind: o.kind as WaitKind, token: o.token };
  }
  return { op: op as "ready" | "resolved" | "lapsed", claimId: o.claimId };
}

/** "2026-12-19T06:00:10Z": whole seconds, in the form the claim functions already use. */
export const isoSeconds = (ms: number): string => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
const ttl = (ms: number) => Math.floor((ms + KEEP_DAYS * DAY_MS) / 1000);

/** What each operation writes. Pure, so a test can read it without a table. */
export function changeFor(step: StepInput, nowMs: number): Change {
  switch (step.op) {
    case "sent":
      // The claim moves to this step; its next step is due one gap later (none after the last). The time to live restarts,
      // so a claim cannot expire under an execution that is still waiting.
      return { stage: step.stage, nextStepAt: step.stage === LAST_STAGE ? null : isoSeconds(nowMs + step.gapSeconds * 1000), expiresAt: ttl(nowMs), wait: null };
    case "register":
      return { wait: { token: step.token, kind: step.kind } };
    case "ready":
      return { nextStepAt: isoSeconds(nowMs), wait: null };
    case "resolved":
      return { nextStepAt: null, expiresAt: ttl(nowMs), wait: null };
    case "lapsed":
      return { wait: null };
  }
}

export function ladderStepHandler({ store, now = () => Date.now() }: { store: StepStore; now?: () => number }) {
  return async (event: unknown): Promise<{ ok: true }> => {
    const step = parseStep(event);
    // Not echoed: the input holds a claim id and a task token. The execution sees only that the step failed.
    if ("error" in step) throw new Error("LadderStep: bad input");
    await store.update(step.claimId, changeFor(step, now()));
    return { ok: true };
  };
}

// ---- DynamoDB ------------------------------------------------------------------------------------

type Attr = { S?: string; N?: string; M?: Record<string, Attr> };

/** The parts of the AWS SDK that are used, so a test can supply a fake. */
export interface UpdateSdk {
  DynamoDBClient: new (config: { region: string }) => { send(cmd: unknown): Promise<unknown> };
  UpdateItemCommand: new (input: Record<string, unknown>) => unknown;
}

/** The UpdateItem input for a change: SET what has a value, REMOVE what is null, and only if the claim exists. */
export function updateInput(table: string, claimId: string, change: Change): Record<string, unknown> {
  const names: Record<string, string> = {};
  const values: Record<string, Attr> = {};
  const set: string[] = [];
  const remove: string[] = [];
  const put = (field: string, value: Attr | null | undefined) => {
    if (value === undefined) return;
    names[`#${field}`] = field;
    if (value === null) remove.push(`#${field}`);
    else {
      values[`:${field}`] = value;
      set.push(`#${field} = :${field}`);
    }
  };
  put("stage", change.stage === undefined ? undefined : { S: change.stage });
  put("nextStepAt", change.nextStepAt === undefined ? undefined : change.nextStepAt === null ? null : { S: change.nextStepAt });
  put("expiresAt", change.expiresAt === undefined ? undefined : { N: String(change.expiresAt) });
  put("wait", change.wait === undefined ? undefined : change.wait === null ? null : { M: { token: { S: change.wait.token }, kind: { S: change.wait.kind } } });
  const expression = [set.length ? `SET ${set.join(", ")}` : "", remove.length ? `REMOVE ${remove.join(", ")}` : ""].filter(Boolean).join(" ");
  return {
    TableName: table,
    Key: { claimId: { S: claimId } },
    UpdateExpression: expression,
    ConditionExpression: "attribute_exists(claimId)",
    ExpressionAttributeNames: names,
    ...(Object.keys(values).length ? { ExpressionAttributeValues: values } : {}),
  };
}

/** The real table. The SDK is loaded on first use; the Lambda runtime already has it. */
export function dynamoStepStore(table: string, load: () => Promise<UpdateSdk> = () => import("@aws-sdk/client-dynamodb") as unknown as Promise<UpdateSdk>): StepStore {
  let client: InstanceType<UpdateSdk["DynamoDBClient"]> | undefined;
  return {
    async update(claimId, change) {
      const m = await load();
      client ??= new m.DynamoDBClient({ region: "us-east-1" });
      try {
        await client.send(new m.UpdateItemCommand(updateInput(table, claimId, change)));
      } catch (e) {
        if ((e as { name?: string }).name === "ConditionalCheckFailedException") throw new Error("ClaimMissing");
        throw e;
      }
    },
  };
}

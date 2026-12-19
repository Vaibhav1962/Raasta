// Claim state: what the app needs to remember about a claim between visits, and nothing else.
//
// The record holds exactly these seven public fields, and one internal one:
//   claimId     random, chosen by the server, 128 bits: whoever has it can read the claim, so it is the link
//   airline     the airline's two-character code, e.g. "6E"
//   stage       the ladder step she is on
//   createdAt   when the record was made (the server's clock)
//   nextStepAt  when her next step is due, or absent on the last one
//   cases       which kinds of airline reply were matched, as five true/false flags
//   expiresAt   the time to live, in epoch seconds: DynamoDB deletes the record after this
//   wait        INTERNAL (the claim ladder, backend/ladder.ts): the Step Functions task token the claim's execution
//               is waiting on, and what it waits for. It is a key to resume an execution, not a fact about the
//               passenger. It is never read back out: fromItem copies the seven public fields and nothing else, so no
//               response from any function can carry it, and a test checks that.
//
// There is no place to put a name, phone number, PNR, email address, flight number, or anything she
// pasted, and the create function refuses a request that has any field outside this list. Nothing is logged.

import { randomBytes } from "node:crypto";
import { bodyOf, byteLength, json, methodOf, type FunctionUrlEvent, type FunctionUrlResult } from "./http";

export const CLAIM_FIELDS = ["claimId", "airline", "stage", "createdAt", "nextStepAt", "cases", "expiresAt"] as const;
/** Stored on the item, written only by the ladder's LadderStep function, and never returned by any function. */
export const INTERNAL_FIELDS = ["wait"] as const;

/** Mirrors STEP_ORDER in web/src/lib/ladder.ts; a test keeps the two the same. */
export const STAGES = ["customer_care", "nodal_officer", "appellate_authority", "airsewa", "consumer_commission"] as const;
export type Stage = (typeof STAGES)[number];

/** Mirrors CASE_ORDER in web/src/lib/replyReader.ts; a test keeps the two the same. */
export const CASE_IDS = ["extraordinary", "voucher", "refund_only", "rejection", "documents"] as const;
export type CaseFlags = Record<(typeof CASE_IDS)[number], boolean>;

export interface Claim {
  claimId: string;
  airline: string;
  stage: Stage;
  createdAt: string;
  /** Absent when there is no next step. */
  nextStepAt?: string;
  cases: CaseFlags;
  /** Epoch seconds. */
  expiresAt: number;
}

export const MAX_BODY_BYTES = 512;
/** How long a claim is kept: the ladder's last step is about 60 days after the first. */
export const KEEP_DAYS = 180;
const DAY_MS = 86_400_000;

export interface ClaimStore {
  /** Writes the claim only if no claim has that id. */
  put(claim: Claim): Promise<"created" | "exists">;
  get(claimId: string): Promise<Claim | null>;
}

export interface Deps {
  store: ClaimStore;
  now?: () => Date;
  newId?: () => string;
}

export const newClaimId = (): string => randomBytes(16).toString("base64url");
export const ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

// ---- create --------------------------------------------------------------------------------------

const AIRLINE = /^[A-Z0-9]{2}$/;
const WHEN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/;
const ALLOWED_IN = ["airline", "stage", "nextStepAt", "cases"];

export type Parsed = { airline: string; stage: Stage; nextStepAt?: string; cases: CaseFlags } | { error: string };

export function parseCreate(value: unknown, now: Date): Parsed {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return { error: "the body must be a JSON object" };
  const o = value as Record<string, unknown>;
  // Strict: a field that is not on the list is refused, so nothing else can be stored by accident or on purpose.
  for (const k of Object.keys(o)) if (!ALLOWED_IN.includes(k)) return { error: "the body has a field a claim does not store" };

  if (typeof o.airline !== "string" || !AIRLINE.test(o.airline)) return { error: "airline must be the two-character airline code, like 6E" };
  if (typeof o.stage !== "string" || !(STAGES as readonly string[]).includes(o.stage)) return { error: "stage must be one of the ladder steps" };

  let nextStepAt: string | undefined;
  const when = o.nextStepAt;
  if (when !== undefined && when !== null) {
    const t = typeof when === "string" && WHEN.test(when) ? Date.parse(when) : NaN;
    if (Number.isNaN(t)) return { error: "nextStepAt must be a date and time with a time zone" };
    if (t < now.getTime() - DAY_MS || t > now.getTime() + 400 * DAY_MS) return { error: "nextStepAt must be within the next 400 days" };
    nextStepAt = when as string; // a string: the check above rejects anything else
  }

  const cases = Object.fromEntries(CASE_IDS.map((id) => [id, false])) as CaseFlags;
  if (o.cases !== undefined) {
    if (o.cases === null || typeof o.cases !== "object" || Array.isArray(o.cases)) return { error: "cases must be an object of true/false flags" };
    for (const [k, v] of Object.entries(o.cases)) {
      if (!(CASE_IDS as readonly string[]).includes(k)) return { error: "cases has a flag that is not one of the five" };
      if (typeof v !== "boolean") return { error: "each case flag must be true or false" };
      cases[k as keyof CaseFlags] = v;
    }
  }
  return { airline: o.airline, stage: o.stage as Stage, ...(nextStepAt ? { nextStepAt } : {}), cases };
}

export function createClaimHandler({ store, now = () => new Date(), newId = newClaimId }: Deps) {
  return async (event: FunctionUrlEvent): Promise<FunctionUrlResult> => {
    if (methodOf(event) !== "POST") return json(405, { error: "POST only" });
    const raw = bodyOf(event);
    if (byteLength(raw) > MAX_BODY_BYTES) return json(413, { error: `the body can be at most ${MAX_BODY_BYTES} bytes` });
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(400, { error: "the body must be JSON" });
    }
    const at = now();
    const parsed = parseCreate(body, at);
    if ("error" in parsed) return json(400, { error: parsed.error });

    // The id, the creation time and the expiry are the server's. A write that finds the id already taken
    // is refused by the store, and the function tries a new id.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const claim: Claim = {
        claimId: newId(),
        airline: parsed.airline,
        stage: parsed.stage,
        createdAt: at.toISOString(),
        ...(parsed.nextStepAt ? { nextStepAt: parsed.nextStepAt } : {}),
        cases: parsed.cases,
        expiresAt: Math.floor((at.getTime() + KEEP_DAYS * DAY_MS) / 1000),
      };
      try {
        if ((await store.put(claim)) === "created") return json(201, claim);
      } catch {
        return json(502, { error: "the claim could not be saved" }); // the reason can name the account or the table
      }
    }
    return json(503, { error: "the claim could not be saved, try again" });
  };
}

// ---- read ----------------------------------------------------------------------------------------

export function readClaimHandler({ store, now = () => new Date() }: Deps) {
  return async (event: FunctionUrlEvent): Promise<FunctionUrlResult> => {
    if (methodOf(event) !== "GET") return json(405, { error: "GET only" });
    const id = event.queryStringParameters?.id;
    if (typeof id !== "string" || !ID_PATTERN.test(id)) return json(400, { error: "id must be a claim id" });
    let claim: Claim | null;
    try {
      claim = await store.get(id);
    } catch {
      return json(502, { error: "the claim could not be read" });
    }
    // DynamoDB deletes expired items some time after their expiry, so an old one can still be there.
    if (!claim || claim.expiresAt * 1000 <= now().getTime()) return json(404, { error: "no such claim" });
    return json(200, claim);
  };
}

// ---- DynamoDB ------------------------------------------------------------------------------------

/** The parts of the AWS SDK that are used, so a test can supply a fake. */
export interface DynamoSdk {
  DynamoDBClient: new (config: { region: string }) => { send(cmd: unknown): Promise<{ Item?: Record<string, Attr> }> };
  PutItemCommand: new (input: Record<string, unknown>) => unknown;
  GetItemCommand: new (input: Record<string, unknown>) => unknown;
}
type Attr = { S?: string; N?: string; BOOL?: boolean; M?: Record<string, Attr> };

export const toItem = (c: Claim): Record<string, Attr> => ({
  claimId: { S: c.claimId },
  airline: { S: c.airline },
  stage: { S: c.stage },
  createdAt: { S: c.createdAt },
  ...(c.nextStepAt ? { nextStepAt: { S: c.nextStepAt } } : {}),
  cases: { M: Object.fromEntries(CASE_IDS.map((id) => [id, { BOOL: c.cases[id] }])) },
  expiresAt: { N: String(c.expiresAt) },
});

export function fromItem(i: Record<string, Attr>): Claim | null {
  const s = (k: string) => i[k]?.S;
  const stage = s("stage");
  const n = i.expiresAt?.N;
  if (!s("claimId") || !s("airline") || !stage || !(STAGES as readonly string[]).includes(stage) || !s("createdAt") || n === undefined) return null;
  const cases = Object.fromEntries(CASE_IDS.map((id) => [id, i.cases?.M?.[id]?.BOOL === true])) as CaseFlags;
  return { claimId: s("claimId")!, airline: s("airline")!, stage: stage as Stage, createdAt: s("createdAt")!, ...(s("nextStepAt") ? { nextStepAt: s("nextStepAt")! } : {}), cases, expiresAt: Number(n) };
}

/** The real table. The SDK is loaded on first use; the Lambda runtime already has it. */
export function dynamoStore(table: string, load: () => Promise<DynamoSdk> = () => import("@aws-sdk/client-dynamodb") as unknown as Promise<DynamoSdk>): ClaimStore {
  let client: InstanceType<DynamoSdk["DynamoDBClient"]> | undefined;
  const sdk = async () => {
    const m = await load();
    client ??= new m.DynamoDBClient({ region: "us-east-1" });
    return { m, client };
  };
  return {
    async put(claim) {
      const { m, client } = await sdk();
      try {
        await client.send(new m.PutItemCommand({ TableName: table, Item: toItem(claim), ConditionExpression: "attribute_not_exists(claimId)" }));
        return "created";
      } catch (e) {
        if ((e as { name?: string }).name === "ConditionalCheckFailedException") return "exists";
        throw e;
      }
    },
    async get(claimId) {
      const { m, client } = await sdk();
      const out = await client.send(new m.GetItemCommand({ TableName: table, Key: { claimId: { S: claimId } }, ConsistentRead: true }));
      return out.Item ? fromItem(out.Item) : null;
    },
  };
}

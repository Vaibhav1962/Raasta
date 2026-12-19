// The two public doors of the claim ladder (design/ladder.md). Both are function URLs; neither sends anything to anyone.
//
//   LadderStart   POST {claimId}           starts that claim's execution of the state machine. GET says whether the
//                                          server is in demo timing, so the page can show its badge.
//   LadderEvent   POST {claimId, event}    hands one word from the passenger to the execution that is waiting for it:
//                                          sent, paid, refused or more_info. Nothing else goes in.
//
// Every input is checked first (method, size, shape, a claim id of the right form, a word from the closed list), and
// every answer is a short fixed sentence: nothing the caller sent, and never the task token, is echoed back.
// The claim id is the only credential, as it already is for reading a claim.

import { ID_PATTERN, type Claim } from "./claims";
import { bodyOf, byteLength, json, methodOf, type FunctionUrlEvent, type FunctionUrlResult } from "./http";
import { EVENTS, EVENTS_FOR, WAIT_KINDS, type LadderEventName, type WaitKind } from "./ladder";

export const MAX_START_BYTES = 128;
export const MAX_EVENT_BYTES = 192;
export const DEFAULT_MAX_RUNNING = 200;
/** ListExecutions returns at most this many in a page, so the cap cannot be larger. */
export const MAX_CAP = 1000;

export interface Timing {
  demo: boolean;
  gapSeconds: number;
  waitSentSeconds: number;
}

export interface Machine {
  /** How many executions are running, counted up to `limit`. */
  running(limit: number): Promise<number>;
  /** Starts the execution named `name`. "exists" if there already is one by that name. */
  start(name: string, input: string): Promise<"started" | "exists">;
}

/** A body that is a JSON object with exactly these keys, or a reason in one fixed sentence. */
function parseBody(raw: string, max: number, keys: string[]): Record<string, unknown> | { error: string; status: number } {
  if (byteLength(raw) > max) return { status: 413, error: `the body can be at most ${max} bytes` };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { status: 400, error: "the body must be JSON" };
  }
  if (v === null || typeof v !== "object" || Array.isArray(v)) return { status: 400, error: "the body must be a JSON object" };
  const o = v as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!keys.includes(k)) return { status: 400, error: "the body has a field this does not take" };
  return o;
}
const isError = (x: unknown): x is { error: string; status: number } => typeof x === "object" && x !== null && "error" in x && "status" in x;

// ---- start ---------------------------------------------------------------------------------------

export interface StartDeps {
  claims: { get(claimId: string): Promise<Claim | null> };
  machine: Machine;
  timing: Timing;
  maxRunning?: number;
  now?: () => Date;
}

export function startHandler({ claims, machine, timing, maxRunning = DEFAULT_MAX_RUNNING, now = () => new Date() }: StartDeps) {
  const cap = Math.min(Math.max(1, Math.floor(maxRunning)), MAX_CAP);
  return async (event: FunctionUrlEvent): Promise<FunctionUrlResult> => {
    const method = methodOf(event);
    if (method === "GET") return json(200, { demo: timing.demo });
    if (method !== "POST") return json(405, { error: "GET or POST only" });

    const body = parseBody(bodyOf(event), MAX_START_BYTES, ["claimId"]);
    if (isError(body)) return json(body.status, { error: body.error });
    const id = body.claimId;
    if (typeof id !== "string" || !ID_PATTERN.test(id)) return json(400, { error: "claimId must be a claim id" });

    let claim: Claim | null;
    try {
      claim = await claims.get(id);
    } catch {
      return json(502, { error: "the claim could not be read" });
    }
    if (!claim || claim.expiresAt * 1000 <= now().getTime()) return json(404, { error: "no such claim" });

    // The brake: at most `cap` executions running at once. The count is not atomic with the start, so a burst can
    // overshoot by a few; it is a limit on cost and clutter, not a wall.
    let running: number;
    try {
      running = await machine.running(cap);
    } catch {
      return json(502, { error: "the ladder could not be started" });
    }
    if (running >= cap) return json(503, { error: "too many claims are being followed right now, try again later" });

    try {
      const input = JSON.stringify({ claimId: id, gapSeconds: timing.gapSeconds, waitSentSeconds: timing.waitSentSeconds });
      if ((await machine.start(id, input)) === "exists") return json(409, { error: "this claim is already being followed" });
    } catch {
      return json(502, { error: "the ladder could not be started" });
    }
    return json(202, { started: true, demo: timing.demo });
  };
}

// ---- event ---------------------------------------------------------------------------------------

export interface EventDeps {
  /** What the claim's execution is waiting for, or null if it is waiting for nothing. */
  waits: { get(claimId: string): Promise<{ token: string; kind: WaitKind } | null> };
  tasks: {
    /** Resumes the waiting task. "gone" if that wait is over (answered, timed out or the execution ended). */
    succeed(token: string, output: string): Promise<"ok" | "gone">;
  };
}

export function eventHandler({ waits, tasks }: EventDeps) {
  return async (event: FunctionUrlEvent): Promise<FunctionUrlResult> => {
    if (methodOf(event) !== "POST") return json(405, { error: "POST only" });
    const body = parseBody(bodyOf(event), MAX_EVENT_BYTES, ["claimId", "event"]);
    if (isError(body)) return json(body.status, { error: body.error });
    const id = body.claimId;
    if (typeof id !== "string" || !ID_PATTERN.test(id)) return json(400, { error: "claimId must be a claim id" });
    const word = body.event;
    if (typeof word !== "string" || !(EVENTS as readonly string[]).includes(word)) return json(400, { error: "event must be one of the four words" });

    let wait: { token: string; kind: WaitKind } | null;
    try {
      wait = await waits.get(id);
    } catch {
      return json(502, { error: "the claim could not be read" });
    }
    // The same answer whether the claim is unknown or just not waiting, so this cannot be used to find claims.
    if (!wait) return json(409, { error: "this claim is not waiting for that right now" });
    if (!EVENTS_FOR[wait.kind].includes(word as LadderEventName)) return json(409, { error: "this claim is not waiting for that right now" });
    try {
      if ((await tasks.succeed(wait.token, JSON.stringify({ event: word }))) === "gone") return json(409, { error: "this claim is not waiting for that right now" });
    } catch {
      return json(502, { error: "the word could not be passed on" });
    }
    return json(202, { accepted: true });
  };
}

// ---- AWS -----------------------------------------------------------------------------------------

type Attr = { S?: string; N?: string; M?: Record<string, Attr> };
export interface SfnSdk {
  SFNClient: new (config: { region: string }) => { send(cmd: unknown): Promise<{ executions?: unknown[] }> };
  StartExecutionCommand: new (input: Record<string, unknown>) => unknown;
  ListExecutionsCommand: new (input: Record<string, unknown>) => unknown;
  SendTaskSuccessCommand: new (input: Record<string, unknown>) => unknown;
}
export interface WaitSdk {
  DynamoDBClient: new (config: { region: string }) => { send(cmd: unknown): Promise<{ Item?: Record<string, Attr> }> };
  GetItemCommand: new (input: Record<string, unknown>) => unknown;
}

const nameOf = (e: unknown) => (e as { name?: string }).name ?? "";
const loadSfn = () => import("@aws-sdk/client-sfn") as unknown as Promise<SfnSdk>;

/** The real machine, by its address. The SDK is loaded on first use; the Lambda runtime already has it. */
export function sfnMachine(machineArn: string, load: () => Promise<SfnSdk> = loadSfn): Machine {
  let client: InstanceType<SfnSdk["SFNClient"]> | undefined;
  const sdk = async () => {
    const m = await load();
    client ??= new m.SFNClient({ region: "us-east-1" });
    return { m, client };
  };
  return {
    async running(limit) {
      const { m, client } = await sdk();
      const out = await client.send(new m.ListExecutionsCommand({ stateMachineArn: machineArn, statusFilter: "RUNNING", maxResults: limit }));
      return out.executions?.length ?? 0;
    },
    async start(name, input) {
      const { m, client } = await sdk();
      try {
        await client.send(new m.StartExecutionCommand({ stateMachineArn: machineArn, name, input }));
        return "started";
      } catch (e) {
        if (nameOf(e) === "ExecutionAlreadyExists") return "exists";
        throw e;
      }
    },
  };
}

/** Resumes a waiting task by its token. */
export function sfnTasks(load: () => Promise<SfnSdk> = loadSfn): EventDeps["tasks"] {
  let client: InstanceType<SfnSdk["SFNClient"]> | undefined;
  return {
    async succeed(token, output) {
      const m = await load();
      client ??= new m.SFNClient({ region: "us-east-1" });
      try {
        await client.send(new m.SendTaskSuccessCommand({ taskToken: token, output }));
        return "ok";
      } catch (e) {
        if (["TaskDoesNotExist", "InvalidToken", "TaskTimedOut"].includes(nameOf(e))) return "gone";
        throw e;
      }
    },
  };
}

/** Reads only the internal wait attribute of a claim (the one place outside LadderStep that touches it). */
export function dynamoWaits(table: string, load: () => Promise<WaitSdk> = () => import("@aws-sdk/client-dynamodb") as unknown as Promise<WaitSdk>): EventDeps["waits"] {
  let client: InstanceType<WaitSdk["DynamoDBClient"]> | undefined;
  return {
    async get(claimId) {
      const m = await load();
      client ??= new m.DynamoDBClient({ region: "us-east-1" });
      const out = await client.send(new m.GetItemCommand({ TableName: table, Key: { claimId: { S: claimId } }, ConsistentRead: true, ProjectionExpression: "#w", ExpressionAttributeNames: { "#w": "wait" } }));
      const token = out.Item?.wait?.M?.token?.S;
      const kind = out.Item?.wait?.M?.kind?.S;
      return token && kind && (WAIT_KINDS as readonly string[]).includes(kind) ? { token, kind: kind as WaitKind } : null;
    },
  };
}

/** The deploy's settings, read from the function's environment. A wrong value stops the function rather than being guessed at. */
export function settingsFrom(env: Record<string, string | undefined>): { timing: Timing; maxRunning: number } {
  const whole = (name: string, lo: number, hi: number): number => {
    const n = Number(env[name]);
    if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${name} is not set right`);
    return n;
  };
  return {
    timing: { demo: env.DEMO === "1", gapSeconds: whole("GAP_SECONDS", 1, 31 * 86_400), waitSentSeconds: whole("WAIT_SENT_SECONDS", 1, 90 * 86_400) },
    maxRunning: whole("MAX_RUNNING", 1, MAX_CAP),
  };
}

// The claim ladder state machine: the state machine's definition run against the real LadderStep handler on a fake clock, every
// route through it, what LadderStep may write, and that the internal token never leaves the table.
//
// The interpreter below is mine, not AWS's: it knows only the state types the definition uses (Task, Choice, Fail),
// JSONPath of the "$.a.b" and "$$.Task.Token" kind, Catch for States.Timeout and States.ALL, and the timeout of a
// task-token wait. Races at the instant of a timeout can only be seen on the real service.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CLAIM_FIELDS, createClaimHandler, dynamoStore, INTERNAL_FIELDS, parseCreate, readClaimHandler, STAGES, toItem, type Claim, type DynamoSdk } from "../backend/claims";
import { changeFor, dynamoStepStore, EVENTS_FOR, isoSeconds, ladderStepHandler, MAX_GAP_SECONDS, parseStep, updateInput, type Change, type StepStore, type UpdateSdk } from "../backend/ladder";
import { ladderDefinition, RUNGS } from "../infra/lib/ladder-definition";
import { DEMO, ladderTiming, REAL } from "../infra/lib/ladder-timing";
import { STEP_ORDER } from "../web/src/lib/ladder";

const ID = "AAAAAAAAAAAAAAAAAAAAAA";
const T0 = Date.UTC(2026, 11, 19, 6, 0, 0);
const DAY = 86_400;
const STEP_ARN = "arn:aws:lambda:us-east-1:111111111111:function:LadderStep";
const def = ladderDefinition(STEP_ARN);

// ---- a small interpreter ----------------------------------------------------------------------------

type Json = Record<string, unknown>;
const get = (root: unknown, path: string): unknown => path.split(".").slice(1).reduce<unknown>((v, k) => (v as Json | undefined)?.[k], root);
function resolve(value: unknown, input: Json, ctx: Json): unknown {
  if (Array.isArray(value)) return value.map((v) => resolve(v, input, ctx));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Json).map(([k, v]) => {
        if (!k.endsWith(".$")) return [k, resolve(v, input, ctx)];
        const p = v as string;
        return [k.slice(0, -2), p.startsWith("$$") ? get(ctx, p.slice(1)) : get(input, p)];
      }),
    );
  }
  return value;
}

interface Driver {
  /** What happens at a token wait: the word arrives after this many seconds, or nothing arrives (null). */
  at(state: string): { afterSeconds: number; event: string } | null;
}
interface Run {
  trace: string[];
  end: "ended" | "failed";
  elapsed: number;
  store: Memory;
  tokens: string[];
}

class Memory implements StepStore {
  item: Record<string, unknown> | null;
  constructor(item: Record<string, unknown> | null) {
    this.item = item;
  }
  async update(claimId: string, c: Change) {
    if (!this.item || this.item.claimId !== claimId) throw new Error("ClaimMissing");
    for (const [k, v] of Object.entries(c)) {
      if (v === null) delete this.item[k];
      else this.item[k] = v;
    }
  }
}

const freshClaim = (): Record<string, unknown> => ({ claimId: ID, airline: "6E", stage: "customer_care", createdAt: "2026-12-19T06:00:00Z", cases: {}, expiresAt: 0 });

async function run(driver: Driver, input: Json, opts: { claim?: Record<string, unknown> | null; timing?: { gap: number; sent: number } } = {}): Promise<Run> {
  const store = new Memory(opts.claim === undefined ? freshClaim() : opts.claim);
  let clock = T0;
  const handler = ladderStepHandler({ store, now: () => clock });
  const trace: string[] = [];
  const tokens: string[] = [];
  let name = def.StartAt;
  let data: Json = { ...input };
  for (let guard = 0; guard < 200; guard += 1) {
    trace.push(name);
    const st = def.States[name] as Json;
    if (st.Type === "Fail") return { trace, end: "failed", elapsed: (clock - T0) / 1000, store, tokens };
    if (st.Type === "Choice") {
      const hit = (st.Choices as Json[]).find((c) => get(data, c.Variable as string) === c.StringEquals);
      name = (hit?.Next ?? st.Default) as string;
      continue;
    }
    expect(st.Type).toBe("Task");
    const isWait = String(st.Resource).endsWith(".waitForTaskToken");
    const token = `token-${tokens.length}`;
    const params = resolve(st.Parameters, data, { Task: { Token: token } }) as { FunctionName: string; Payload: Json };
    expect(params.FunctionName).toBe(STEP_ARN);
    const catches = (st.Catch as Json[]).map((c) => ({ errors: c.ErrorEquals as string[], next: c.Next as string, path: c.ResultPath as string | undefined }));
    try {
      await handler(params.Payload);
    } catch {
      name = catches.find((c) => c.errors.includes("States.ALL"))!.next;
      continue;
    }
    if (!isWait) {
      name = st.End ? "" : (st.Next as string);
      if (!name) return { trace, end: "ended", elapsed: (clock - T0) / 1000, store, tokens };
      continue;
    }
    tokens.push(token);
    const timeout = get(data, st.TimeoutSecondsPath as string) as number;
    const heard = driver.at(name);
    if (heard && heard.afterSeconds < timeout) {
      clock += heard.afterSeconds * 1000;
      data = { ...data, reply: { event: heard.event } };
      name = st.Next as string;
    } else {
      clock += timeout * 1000;
      const c = catches.find((x) => x.errors.includes("States.Timeout"))!;
      data = { ...data, timedOut: { Error: "States.Timeout" } };
      name = c.next;
    }
  }
  throw new Error("the execution did not end");
}

const INPUT = (t = REAL): Json => ({ claimId: ID, gapSeconds: t.gapSeconds, waitSentSeconds: t.waitSentSeconds });
const at = (secs: number, event: string) => ({ afterSeconds: secs, event });
/** The passenger who sends every next letter a day after it is ready, and never hears back. */
const sendsEachNext = (name: string) => (name.startsWith("WaitSent_") ? at(DAY, "sent") : null);

// ---- the definition -----------------------------------------------------------------------------------

describe("the definition", () => {
  const states = Object.entries(def.States) as [string, Json][];
  const targets = (s: Json): string[] => [s.Next, s.Default, ...((s.Choices as Json[] | undefined) ?? []).map((c) => c.Next), ...((s.Catch as Json[] | undefined) ?? []).map((c) => c.Next)].filter((x): x is string => typeof x === "string");

  it("every state is reachable, every target exists, and every path ends", () => {
    const seen = new Set<string>();
    const walk = (n: string) => {
      if (seen.has(n)) return;
      seen.add(n);
      for (const t of targets(def.States[n] as Json)) {
        expect(def.States[t], `${n} -> ${t}`).toBeDefined();
        walk(t);
      }
    };
    walk(def.StartAt);
    expect([...seen].sort()).toEqual(Object.keys(def.States).sort());
    for (const [n, s] of states) expect(Boolean(s.End) || s.Type === "Fail" || targets(s).length > 0, n).toBe(true);
  });

  it("its only resource is the LadderStep function (and its task-token form); nothing is sent anywhere", () => {
    const resources = new Set(states.map(([, s]) => s.Resource).filter(Boolean));
    expect(resources).toEqual(new Set(["arn:aws:states:::lambda:invoke", "arn:aws:states:::lambda:invoke.waitForTaskToken"]));
    for (const [n, s] of states.filter(([, s]) => s.Type === "Task")) expect((s.Parameters as Json).FunctionName, n).toBe(STEP_ARN);
    expect(JSON.stringify(def)).not.toMatch(/sns|ses:|sqs|events:|http|email|states:::(aws-sdk|sns|sqs|events)/i);
    expect(new Set(states.map(([, s]) => s.Type))).toEqual(new Set(["Task", "Choice", "Fail"]));
  });

  it("the rungs are the ladder's, in order", () => {
    expect([...RUNGS]).toEqual([...STEP_ORDER]);
    expect([...RUNGS]).toEqual([...STAGES]);
    for (const r of RUNGS) expect(def.States[`Sent_${r}`], r).toBeDefined();
  });

  it("every wait has a timeout, and the passenger's words at each wait are the ones LadderEvent allows", () => {
    for (const [n, s] of states.filter(([, s]) => String(s.Resource).endsWith("waitForTaskToken"))) {
      expect(s.TimeoutSecondsPath, n).toMatch(/^\$\.(gapSeconds|waitSentSeconds)$/);
      const kind = ((s.Parameters as Json).Payload as Json).kind as "reply" | "sent";
      const route = def.States[(s.Next as string)] as Json;
      const words = (route.Choices as Json[]).map((c) => c.StringEquals as string).sort();
      expect(words, n).toEqual([...EVENTS_FOR[kind]].sort());
      expect(route.Default, n).toBe("Cleanup");
    }
  });
});

// ---- every route --------------------------------------------------------------------------------------

describe("the routes", () => {
  it("no reply, every next letter sent: all five rungs, the claim ends on the last, with no due time and no token", async () => {
    const r = await run({ at: sendsEachNext }, INPUT());
    expect(r.end).toBe("ended");
    expect(r.trace.filter((n) => n.startsWith("Sent_"))).toEqual(RUNGS.map((x) => `Sent_${x}`));
    expect(r.trace.at(-1)).toBe("Sent_consumer_commission");
    expect(r.store.item).toMatchObject({ claimId: ID, stage: "consumer_commission" });
    expect(r.store.item).not.toHaveProperty("nextStepAt");
    expect(r.store.item).not.toHaveProperty("wait");
    // four full gaps and four days of her sending, well inside the overall timeout
    expect(r.elapsed).toBe(4 * (15 * DAY + DAY));
    expect(r.elapsed).toBeLessThan(REAL.executionTimeoutSeconds);
  });

  it("the due time is one gap after the step is sent, and the stage moves with it", async () => {
    const r = await run({ at: () => null }, INPUT());
    // nothing is said and she never sends the next one: the claim lapses after the first gap and the send-wait
    expect(r.trace).toEqual(["Sent_customer_care", "WaitReply_customer_care", "Ready_customer_care", "WaitSent_nodal_officer", "Lapsed"]);
    expect(r.store.item).toMatchObject({ stage: "customer_care", nextStepAt: isoSeconds(T0 + 15 * DAY * 1000) });
    expect(r.elapsed).toBe(15 * DAY + 20 * DAY);
  });

  it("paid after three days ends the claim then, not after the gap", async () => {
    const r = await run({ at: (n) => (n === "WaitReply_customer_care" ? at(3 * DAY, "paid") : null) }, INPUT());
    expect(r.trace).toEqual(["Sent_customer_care", "WaitReply_customer_care", "Route_customer_care", "Resolved"]);
    expect(r.elapsed).toBe(3 * DAY);
    expect(r.store.item).not.toHaveProperty("nextStepAt");
    expect(r.store.item).not.toHaveProperty("wait");
  });

  it("refused after two days makes the next rung ready now", async () => {
    const r = await run({ at: (n) => (n === "WaitReply_customer_care" ? at(2 * DAY, "refused") : n === "WaitSent_nodal_officer" ? at(DAY, "sent") : null) }, INPUT());
    expect(r.trace.slice(0, 6)).toEqual(["Sent_customer_care", "WaitReply_customer_care", "Route_customer_care", "Ready_customer_care", "WaitSent_nodal_officer", "RouteSent_nodal_officer"]);
    expect(r.trace[6]).toBe("Sent_nodal_officer");
  });

  it("refused: the record says ready at the time of the refusal", async () => {
    const claim = freshClaim();
    const store = new Memory(claim);
    let clock = T0;
    const h = ladderStepHandler({ store, now: () => clock });
    await h({ op: "sent", claimId: ID, stage: "customer_care", gapSeconds: 15 * DAY });
    clock += 2 * DAY * 1000;
    await h({ op: "ready", claimId: ID });
    expect(claim.nextStepAt).toBe(isoSeconds(T0 + 2 * DAY * 1000));
  });

  it("more info starts the gap again on the same rung", async () => {
    let first = true;
    const r = await run({ at: (n) => (n === "WaitReply_customer_care" ? (first ? ((first = false), at(5 * DAY, "more_info")) : null) : null) }, INPUT());
    expect(r.trace.filter((n) => n === "Sent_customer_care")).toHaveLength(2);
    expect(r.trace.slice(0, 5)).toEqual(["Sent_customer_care", "WaitReply_customer_care", "Route_customer_care", "Sent_customer_care", "WaitReply_customer_care"]);
    expect(r.store.item).toMatchObject({ stage: "customer_care" });
    expect(r.elapsed).toBe(5 * DAY + 15 * DAY + 20 * DAY);
  });

  it("paid while waiting to send the next letter also ends the claim", async () => {
    const r = await run({ at: (n) => (n === "WaitSent_nodal_officer" ? at(4 * DAY, "paid") : null) }, INPUT());
    expect(r.trace.at(-1)).toBe("Resolved");
    expect(r.store.item).not.toHaveProperty("nextStepAt");
  });

  it("a word the wait does not take fails the execution, and a missing claim fails it too", async () => {
    const odd = await run({ at: (n) => (n === "WaitReply_customer_care" ? at(DAY, "sent") : null) }, INPUT());
    expect(odd.end).toBe("failed");
    expect(odd.trace.slice(-3)).toEqual(["Route_customer_care", "Cleanup", "Failed"]);
    expect(odd.store.item).not.toHaveProperty("wait"); // a dead execution leaves no token behind
    const none = await run({ at: () => null }, INPUT(), { claim: null });
    expect(none).toMatchObject({ end: "failed", trace: ["Sent_customer_care", "Cleanup", "Failed"] });
  });

  it("the demo timing runs the same path in seconds", async () => {
    // a send a day late is past the 120-second send-wait: the claim lapses, as it should
    const late = await run({ at: sendsEachNext }, INPUT(DEMO));
    expect(late.trace.at(-1)).toBe("Lapsed");
    expect(late.elapsed).toBe(10 + 120);
    const quick = await run({ at: (n) => (n.startsWith("WaitSent_") ? at(3, "sent") : null) }, INPUT(DEMO));
    expect(quick.elapsed).toBe(4 * (10 + 3));
    expect(quick.elapsed).toBeLessThan(DEMO.executionTimeoutSeconds);
  });

  it("every call the machine makes passes LadderStep's own input check, with nothing but the allowed fields", async () => {
    const payloads: unknown[] = [];
    const r = await run({ at: sendsEachNext }, INPUT());
    expect(r.end).toBe("ended");
    // Re-walk the definition's payloads for every task state
    for (const [n, s] of Object.entries(def.States) as [string, Json][]) {
      if (s.Type !== "Task") continue;
      const p = resolve((s.Parameters as Json).Payload, { claimId: ID, gapSeconds: 10, waitSentSeconds: 120 }, { Task: { Token: "t" } });
      payloads.push(p);
      expect("error" in (parseStep(p) as Json), n).toBe(false);
    }
    expect(payloads.length).toBeGreaterThanOrEqual(15);
  });
});

// ---- LadderStep ----------------------------------------------------------------------------------------

describe("LadderStep's input and writes", () => {
  const ok = { op: "sent", claimId: ID, stage: "customer_care", gapSeconds: 10 };

  it("refuses anything outside the lists, and any extra field", () => {
    const bad: unknown[] = [
      null, [], "x", {}, { ...ok, op: "send" }, { ...ok, claimId: "short" }, { ...ok, claimId: "!".repeat(22) }, { ...ok, stage: "court" },
      { ...ok, gapSeconds: 0 }, { ...ok, gapSeconds: 1.5 }, { ...ok, gapSeconds: "10" }, { ...ok, gapSeconds: MAX_GAP_SECONDS + 1 },
      { ...ok, name: "A. Passenger" }, { op: "ready", claimId: ID, stage: "customer_care" },
      { op: "register", claimId: ID, kind: "other", token: "t" }, { op: "register", claimId: ID, kind: "reply" }, { op: "register", claimId: ID, kind: "reply", token: "" },
      { op: "register", claimId: ID, kind: "reply", token: "t".repeat(4097) }, { op: "register", claimId: ID, kind: "reply", token: "t", extra: 1 },
    ];
    for (const b of bad) expect(parseStep(b), JSON.stringify(b)?.slice(0, 60)).toHaveProperty("error");
    expect(parseStep(ok)).toEqual(ok);
    expect(parseStep({ op: "resolved", claimId: ID })).toEqual({ op: "resolved", claimId: ID });
  });

  it("a refusal throws without echoing the claim id or the token", async () => {
    const h = ladderStepHandler({ store: new Memory(freshClaim()) });
    const err = await h({ op: "register", claimId: ID, kind: "reply", token: "SECRET-TOKEN", extra: 1 }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect(String((err as Error).message)).not.toMatch(/SECRET|AAAA/);
  });

  it("each operation writes only stage, due time, time to live and the token", () => {
    const writes: Change[] = [
      changeFor({ op: "sent", claimId: ID, stage: "nodal_officer", gapSeconds: 100 }, T0),
      changeFor({ op: "sent", claimId: ID, stage: "consumer_commission", gapSeconds: 1 }, T0),
      changeFor({ op: "register", claimId: ID, kind: "sent", token: "t" }, T0),
      changeFor({ op: "ready", claimId: ID }, T0),
      changeFor({ op: "resolved", claimId: ID }, T0),
      changeFor({ op: "lapsed", claimId: ID }, T0),
    ];
    for (const w of writes) for (const k of Object.keys(w)) expect(["stage", "nextStepAt", "expiresAt", "wait"]).toContain(k);
    expect(writes[0]).toEqual({ stage: "nodal_officer", nextStepAt: isoSeconds(T0 + 100_000), expiresAt: Math.floor(T0 / 1000) + 180 * DAY, wait: null });
    expect(writes[1]!.nextStepAt).toBeNull(); // the last rung has no next step
    expect(writes[2]).toEqual({ wait: { token: "t", kind: "sent" } });
    expect(isoSeconds(T0)).toBe("2026-12-19T06:00:00Z");
  });

  it("the UpdateItem is conditional on the claim existing and names only those attributes", () => {
    const i = updateInput("T", ID, changeFor({ op: "sent", claimId: ID, stage: "customer_care", gapSeconds: 10 }, T0)) as Record<string, any>;
    expect(i.ConditionExpression).toBe("attribute_exists(claimId)");
    expect(i.Key).toEqual({ claimId: { S: ID } });
    expect(Object.values(i.ExpressionAttributeNames).sort()).toEqual(["expiresAt", "nextStepAt", "stage", "wait"]);
    expect(i.UpdateExpression).toMatch(/^SET .*REMOVE #wait$/);
    const r = updateInput("T", ID, { nextStepAt: null, wait: null }) as Record<string, any>;
    expect(r.UpdateExpression).toBe("REMOVE #nextStepAt, #wait");
    expect(r.ExpressionAttributeValues).toBeUndefined();
    const w = updateInput("T", ID, { wait: { token: "tok", kind: "reply" } }) as Record<string, any>;
    expect(w.ExpressionAttributeValues[":wait"]).toEqual({ M: { token: { S: "tok" }, kind: { S: "reply" } } });
  });

  it("the real store sends that update, and a claim that is not there is ClaimMissing", async () => {
    const sent: unknown[] = [];
    let fail = false;
    class Client {
      constructor(public c: { region: string }) {}
      async send(cmd: unknown) {
        sent.push(cmd);
        if (fail) throw Object.assign(new Error("x"), { name: "ConditionalCheckFailedException" });
        return {};
      }
    }
    const sdk: UpdateSdk = { DynamoDBClient: Client as unknown as UpdateSdk["DynamoDBClient"], UpdateItemCommand: class { constructor(public input: Record<string, unknown>) {} } as unknown as UpdateSdk["UpdateItemCommand"] };
    const store = dynamoStepStore("T", async () => sdk);
    await store.update(ID, { wait: null });
    expect((sent[0] as { input: Record<string, unknown> }).input).toMatchObject({ TableName: "T", UpdateExpression: "REMOVE #wait" });
    fail = true;
    await expect(store.update(ID, { wait: null })).rejects.toThrow("ClaimMissing");
  });
});

// ---- the token never leaves the table ------------------------------------------------------------------

describe("the internal token", () => {
  const claim: Claim = { claimId: ID, airline: "6E", stage: "customer_care", createdAt: "2026-12-19T06:00:00Z", nextStepAt: "2027-01-03T06:00:00Z", cases: { extraordinary: false, voucher: false, refund_only: false, rejection: false, documents: false }, expiresAt: Math.floor(T0 / 1000) + 180 * DAY };
  const SECRET = "AQCSECRETTASKTOKEN-0123456789";

  it("is documented as one internal field beside the seven public ones", () => {
    expect([...CLAIM_FIELDS]).toEqual(["claimId", "airline", "stage", "createdAt", "nextStepAt", "cases", "expiresAt"]);
    expect([...INTERNAL_FIELDS]).toEqual(["wait"]);
    expect(readFileSync("backend/claims.ts", "utf8")).toMatch(/seven public fields, and one internal one[\s\S]*wait\s+INTERNAL/);
  });

  it("a claim item that has the token is read back without it, by the real read function", async () => {
    const item = { ...toItem(claim), wait: { M: { token: { S: SECRET }, kind: { S: "reply" } } } };
    class Client {
      constructor(public c: { region: string }) {}
      async send() {
        return { Item: item };
      }
    }
    const sdk = { DynamoDBClient: Client, GetItemCommand: class { constructor(public i: unknown) {} }, PutItemCommand: class { constructor(public i: unknown) {} } } as unknown as DynamoSdk;
    const res = await readClaimHandler({ store: dynamoStore("T", async () => sdk), now: () => new Date(T0) })({ requestContext: { http: { method: "GET" } }, queryStringParameters: { id: ID } });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain(SECRET);
    expect(res.body).not.toContain("wait");
    expect(Object.keys(JSON.parse(res.body)).sort()).toEqual([...CLAIM_FIELDS].sort());
  });

  it("cannot be written by a caller: the create function refuses a wait field, and writes none", async () => {
    expect(parseCreate({ airline: "6E", stage: "customer_care", wait: { token: "x", kind: "reply" } }, new Date(T0))).toHaveProperty("error");
    const puts: Claim[] = [];
    const res = await createClaimHandler({ store: { put: async (c) => (puts.push(c), "created"), get: async () => null }, now: () => new Date(T0) })({ requestContext: { http: { method: "POST" } }, body: JSON.stringify({ airline: "6E", stage: "customer_care", wait: "x" }) });
    expect(res.statusCode).toBe(400);
    expect(puts).toHaveLength(0);
    expect(Object.keys(toItem(claim))).not.toContain("wait");
  });

  it("only LadderStep touches it", () => {
    const files = ["backend/claim-create.ts", "backend/claim-read.ts", "backend/decide.ts", "backend/audio.ts", "backend/rule-watch.ts"];
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/\bwait\b\s*[:=]|token/i);
  });
});

// ---- the deploy ----------------------------------------------------------------------------------------

describe("deploy settings", () => {
  const stack = readFileSync("infra/lib/backend-stack.ts", "utf8");

  it("real timing by default (15 days), demo only when asked, and nothing else is accepted", () => {
    expect(ladderTiming({})).toEqual(REAL);
    expect(ladderTiming({ PRAAPYA_LADDER_DEMO: "" })).toEqual(REAL);
    expect(ladderTiming({ PRAAPYA_LADDER_DEMO: "1" })).toEqual(DEMO);
    expect(() => ladderTiming({ PRAAPYA_LADDER_DEMO: "yes" })).toThrow();
    expect(REAL.gapSeconds).toBe(15 * DAY);
    expect(DEMO.gapSeconds).toBe(10);
    expect(REAL.executionTimeoutSeconds).toBeGreaterThan(4 * (REAL.gapSeconds + REAL.waitSentSeconds));
  });

  it("LadderStep can update the claims table and nothing else; the machine can invoke it and nothing else; no execution data is logged", () => {
    expect(stack).toMatch(/ladderStep\.addToRolePolicy\(new PolicyStatement\(\{ actions: \["dynamodb:UpdateItem"\], resources: \[claims\.tableArn\] \}\)\)/);
    expect(stack).toMatch(/ladderStep\.grantInvoke\(ladder\)/);
    expect(stack).toMatch(/StateMachineType\.STANDARD/);
    expect(stack).toMatch(/timeout: Duration\.seconds\(timing\.executionTimeoutSeconds\)/);
    expect(stack).toMatch(/includeExecutionData: false/);
    expect(stack).not.toMatch(/addPublicUrl\(this, "LadderStep"/);
  });

  it("the ladder's files import nothing that can send", () => {
    for (const f of ["backend/ladder.ts", "backend/ladder-step.ts", "infra/lib/ladder-definition.ts", "infra/lib/ladder-timing.ts"]) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/client-(ses|sesv2|sns|sqs|eventbridge|scheduler)|nodemailer|\bfetch\(|https?\.request/);
    }
  });
});

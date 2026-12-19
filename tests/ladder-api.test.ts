// LadderStart and LadderEvent: input validation, the cap on running executions, the closed list of words, answers that
// never echo the caller or leak the task token, and the AWS calls they make.

import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Claim } from "../backend/claims";
import { dynamoWaits, eventHandler, MAX_CAP, MAX_EVENT_BYTES, MAX_START_BYTES, settingsFrom, sfnMachine, sfnTasks, startHandler, type EventDeps, type Machine, type SfnSdk, type Timing, type WaitSdk } from "../backend/ladder-api";
import { EVENTS, EVENTS_FOR } from "../backend/ladder";
import { ladderCap, ladderTiming } from "../infra/lib/ladder-timing";

const ID = "AAAAAAAAAAAAAAAAAAAAAA";
const NOW = new Date("2026-12-19T06:00:00Z");
const claim: Claim = { claimId: ID, airline: "6E", stage: "customer_care", createdAt: "2026-12-19T05:59:00Z", cases: { extraordinary: false, voucher: false, refund_only: false, rejection: false, documents: false }, expiresAt: Math.floor(NOW.getTime() / 1000) + 86_400 };
const DEMO: Timing = { demo: true, gapSeconds: 10, waitSentSeconds: 120 };
const REAL: Timing = { demo: false, gapSeconds: 1_296_000, waitSentSeconds: 1_728_000 };
const post = (body: string) => ({ requestContext: { http: { method: "POST" } }, body, isBase64Encoded: false });
const method = (m: string) => ({ requestContext: { http: { method: m } } });
const TOKEN = "AQCsecretTOKEN/0123456789+abc=";

function machine(running = 0, startResult: "started" | "exists" | Error = "started") {
  const calls = { running: [] as number[], started: [] as { name: string; input: string }[] };
  const m: Machine = {
    running: async (limit) => (calls.running.push(limit), running),
    start: async (name, input) => {
      calls.started.push({ name, input });
      if (startResult instanceof Error) throw startResult;
      return startResult;
    },
  };
  return { m, calls };
}
const start = (m: Machine, over: { timing?: Timing; cap?: number; claim?: Claim | null | Error } = {}) =>
  startHandler({
    claims: { get: async () => { const c = over.claim === undefined ? claim : over.claim; if (c instanceof Error) throw c; return c; } },
    machine: m,
    timing: over.timing ?? DEMO,
    maxRunning: over.cap,
    now: () => NOW,
  });

describe("LadderStart", () => {
  it("starts the claim's execution with the deploy's timing, and says so", async () => {
    const { m, calls } = machine();
    const res = await start(m)(post(JSON.stringify({ claimId: ID })));
    expect(res.statusCode).toBe(202);
    expect(JSON.parse(res.body)).toEqual({ started: true, demo: true });
    expect(calls.started).toEqual([{ name: ID, input: JSON.stringify({ claimId: ID, gapSeconds: 10, waitSentSeconds: 120 }) }]);
  });

  it("real timing by default: a caller cannot ask for a shorter wait", async () => {
    const { m, calls } = machine();
    const res = await start(m, { timing: REAL })(post(JSON.stringify({ claimId: ID })));
    expect(JSON.parse(res.body).demo).toBe(false);
    expect(JSON.parse(calls.started[0]!.input).gapSeconds).toBe(15 * 86_400);
    for (const extra of [{ gapSeconds: 1 }, { demo: true }, { waitSentSeconds: 1 }, { stage: "airsewa" }]) {
      const r = await start(m, { timing: REAL })(post(JSON.stringify({ claimId: ID, ...extra })));
      expect(r.statusCode, JSON.stringify(extra)).toBe(400);
    }
    expect(calls.started).toHaveLength(1);
  });

  it("GET reports demo timing, for the page's badge, and asks nothing of AWS", async () => {
    const { m, calls } = machine();
    expect(JSON.parse((await start(m, { timing: DEMO })(method("GET"))).body)).toEqual({ demo: true });
    expect(JSON.parse((await start(m, { timing: REAL })(method("GET"))).body)).toEqual({ demo: false });
    expect(calls.running).toHaveLength(0);
    expect((await start(m)(method("PUT"))).statusCode).toBe(405);
    expect((await start(m)(method("DELETE"))).statusCode).toBe(405);
  });

  it("checks the input before anything else happens", async () => {
    const { m, calls } = machine();
    const bad = ["", "nope", "[]", "null", "12", '"x"', "{}", '{"claimId":5}', '{"claimId":"short"}', `{"claimId":"${"!".repeat(22)}"}`, `{"claimId":"${ID}","x":1}`, `{"claimId":["${ID}"]}`];
    for (const b of bad) expect((await start(m)(post(b))).statusCode, b).toBe(400);
    expect((await start(m)(post(JSON.stringify({ claimId: ID, pad: "x".repeat(MAX_START_BYTES) })))).statusCode).toBe(413);
    expect(calls.started).toHaveLength(0);
    expect(calls.running).toHaveLength(0);
  });

  it("a claim that is unknown or has expired is a 404; an unreadable one a 502", async () => {
    const { m, calls } = machine();
    expect((await start(m, { claim: null })(post(JSON.stringify({ claimId: ID })))).statusCode).toBe(404);
    expect((await start(m, { claim: { ...claim, expiresAt: Math.floor(NOW.getTime() / 1000) - 1 } })(post(JSON.stringify({ claimId: ID })))).statusCode).toBe(404);
    const err = await start(m, { claim: new Error("arn:aws:dynamodb:secret") })(post(JSON.stringify({ claimId: ID })));
    expect(err.statusCode).toBe(502);
    expect(err.body).not.toMatch(/arn:|secret/);
    expect(calls.started).toHaveLength(0);
  });

  it("refuses to start another execution at the cap, and counts only up to the cap", async () => {
    const full = machine(5);
    const res = await start(full.m, { cap: 5 })(post(JSON.stringify({ claimId: ID })));
    expect(res.statusCode).toBe(503);
    expect(full.calls.started).toHaveLength(0);
    expect(full.calls.running).toEqual([5]);
    const room = machine(4);
    expect((await start(room.m, { cap: 5 })(post(JSON.stringify({ claimId: ID })))).statusCode).toBe(202);
    // the cap is held to 1..1000, whatever it is given
    expect((await start(machine(0).m, { cap: 99999 })(post(JSON.stringify({ claimId: ID })))).statusCode).toBe(202);
    const big = machine(0);
    await start(big.m, { cap: 99999 })(post(JSON.stringify({ claimId: ID })));
    expect(big.calls.running).toEqual([MAX_CAP]);
    const low = machine(0);
    await start(low.m, { cap: 0 })(post(JSON.stringify({ claimId: ID })));
    expect(low.calls.running).toEqual([1]);
  });

  it("a claim already followed is a 409, and a failing machine is a 502 with nothing leaked", async () => {
    expect((await start(machine(0, "exists").m)(post(JSON.stringify({ claimId: ID })))).statusCode).toBe(409);
    const res = await start(machine(0, new Error("arn:aws:states:::stateMachine:secret")).m)(post(JSON.stringify({ claimId: ID })));
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toMatch(/arn:|secret/);
    const down: Machine = { running: async () => Promise.reject(new Error("x")), start: async () => "started" };
    expect((await start(down)(post(JSON.stringify({ claimId: ID })))).statusCode).toBe(502);
  });

  it("a base64 body works the same", async () => {
    const { m } = machine();
    const res = await start(m)({ ...post(Buffer.from(JSON.stringify({ claimId: ID })).toString("base64")), isBase64Encoded: true });
    expect(res.statusCode).toBe(202);
  });
});

// ---- LadderEvent ---------------------------------------------------------------------------------------

function events(wait: { token: string; kind: "reply" | "sent" } | null | Error, succeed: "ok" | "gone" | Error = "ok") {
  const sent: { token: string; output: string }[] = [];
  const deps: EventDeps = {
    waits: { get: async () => { if (wait instanceof Error) throw wait; return wait; } },
    tasks: { succeed: async (token, output) => { sent.push({ token, output }); if (succeed instanceof Error) throw succeed; return succeed; } },
  };
  return { h: eventHandler(deps), sent };
}
const ev = (event: unknown, claimId: unknown = ID) => post(JSON.stringify({ claimId, event }));

describe("LadderEvent", () => {
  it("passes each word the wait takes, and only as {event}", async () => {
    for (const kind of ["reply", "sent"] as const) {
      for (const word of EVENTS_FOR[kind]) {
        const { h, sent } = events({ token: TOKEN, kind });
        const res = await h(ev(word));
        expect(res.statusCode, `${kind}/${word}`).toBe(202);
        expect(sent).toEqual([{ token: TOKEN, output: JSON.stringify({ event: word }) }]);
        expect(res.body).not.toContain(TOKEN);
      }
    }
  });

  it("refuses a word the wait does not take, without resuming anything", async () => {
    for (const kind of ["reply", "sent"] as const) {
      for (const word of EVENTS.filter((w) => !EVENTS_FOR[kind].includes(w))) {
        const { h, sent } = events({ token: TOKEN, kind });
        expect((await h(ev(word))).statusCode, `${kind}/${word}`).toBe(409);
        expect(sent).toHaveLength(0);
      }
    }
  });

  it("the same answer for a claim that is not waiting and one that does not exist", async () => {
    const none = await events(null).h(ev("paid"));
    const gone = await events({ token: TOKEN, kind: "reply" }, "gone").h(ev("paid"));
    expect(none.statusCode).toBe(409);
    expect(gone.statusCode).toBe(409);
    expect(none.body).toBe(gone.body);
  });

  it("checks the input first", async () => {
    const { h, sent } = events({ token: TOKEN, kind: "reply" });
    const bad: unknown[] = ["", "nope", "[]", "null", "{}", JSON.stringify({ claimId: ID }), JSON.stringify({ event: "paid" }), JSON.stringify({ claimId: "x", event: "paid" }), JSON.stringify({ claimId: ID, event: "PAID" }), JSON.stringify({ claimId: ID, event: "lapsed" }), JSON.stringify({ claimId: ID, event: ["paid"] }), JSON.stringify({ claimId: ID, event: "paid", token: "x" }), JSON.stringify({ claimId: ID, event: "paid", note: "my name is Asha" })];
    for (const b of bad) expect((await h(post(b as string))).statusCode, String(b)).toBe(400);
    expect((await h(post(JSON.stringify({ claimId: ID, event: "paid", pad: "x".repeat(MAX_EVENT_BYTES) })))).statusCode).toBe(413);
    expect((await h(method("GET"))).statusCode).toBe(405);
    expect(sent).toHaveLength(0);
  });

  it("a failure is a 502 that says nothing about AWS or the token", async () => {
    const a = await events({ token: TOKEN, kind: "reply" }, new Error(`task ${TOKEN} arn:aws:states:secret`)).h(ev("paid"));
    expect(a.statusCode).toBe(502);
    expect(a.body).not.toMatch(/arn:|secret|AQC/);
    const b = await events(new Error("arn:aws:dynamodb:secret")).h(ev("paid"));
    expect(b.statusCode).toBe(502);
    expect(b.body).not.toMatch(/arn:|secret/);
  });

  it("for any body, never throws, and no answer holds the token or what was sent", async () => {
    const { h } = events({ token: TOKEN, kind: "reply" });
    await fc.assert(
      fc.asyncProperty(fc.oneof(fc.string({ maxLength: 220 }), fc.json(), fc.record({ claimId: fc.string({ maxLength: 30 }), event: fc.string({ maxLength: 20 }) }).map((o) => JSON.stringify(o))), async (body) => {
        const res = await h(post(body));
        expect([202, 400, 409, 413]).toContain(res.statusCode);
        expect(res.body).not.toContain(TOKEN);
        if (res.statusCode !== 202) expect(Object.keys(JSON.parse(res.body))).toEqual(["error"]);
      }),
      { numRuns: 400, seed: 20261219 },
    );
  });
});

// ---- AWS calls -----------------------------------------------------------------------------------------

describe("the AWS calls", () => {
  class Cmd {
    constructor(public input: Record<string, unknown>) {}
  }
  const sfn = (behave: (cmd: Record<string, any>) => unknown) => {
    const sent: Record<string, any>[] = [];
    class Client {
      constructor(public c: { region: string }) {}
      async send(cmd: { input: Record<string, any>; kind: string }) {
        sent.push({ kind: cmd.kind, ...cmd.input });
        return behave({ kind: cmd.kind, ...cmd.input });
      }
    }
    const k = (kind: string) => class extends Cmd { kind = kind; };
    const sdk = { SFNClient: Client, StartExecutionCommand: k("start"), ListExecutionsCommand: k("list"), SendTaskSuccessCommand: k("succeed") } as unknown as SfnSdk;
    return { sdk, sent };
  };
  const named = (name: string) => Object.assign(new Error(name), { name });

  it("counts running executions of the one machine up to the cap, and starts by claim id", async () => {
    const { sdk, sent } = sfn((c) => (c.kind === "list" ? { executions: [{}, {}, {}] } : {}));
    const m = sfnMachine("arn:machine", async () => sdk);
    expect(await m.running(7)).toBe(3);
    expect(await m.start(ID, "{}")).toBe("started");
    expect(sent[0]).toEqual({ kind: "list", stateMachineArn: "arn:machine", statusFilter: "RUNNING", maxResults: 7 });
    expect(sent[1]).toEqual({ kind: "start", stateMachineArn: "arn:machine", name: ID, input: "{}" });
  });

  it("a name already used is 'exists'; any other failure is thrown", async () => {
    expect(await sfnMachine("a", async () => sfn(() => Promise.reject(named("ExecutionAlreadyExists"))).sdk).start(ID, "{}")).toBe("exists");
    await expect(sfnMachine("a", async () => sfn(() => Promise.reject(named("AccessDenied"))).sdk).start(ID, "{}")).rejects.toThrow();
  });

  it("resumes a task by its token; a finished wait is 'gone'", async () => {
    const ok = sfn(() => ({}));
    expect(await sfnTasks(async () => ok.sdk).succeed(TOKEN, '{"event":"paid"}')).toBe("ok");
    expect(ok.sent[0]).toEqual({ kind: "succeed", taskToken: TOKEN, output: '{"event":"paid"}' });
    for (const name of ["TaskDoesNotExist", "InvalidToken", "TaskTimedOut"]) expect(await sfnTasks(async () => sfn(() => Promise.reject(named(name))).sdk).succeed(TOKEN, "{}"), name).toBe("gone");
    await expect(sfnTasks(async () => sfn(() => Promise.reject(named("ThrottlingException"))).sdk).succeed(TOKEN, "{}")).rejects.toThrow();
  });

  it("reads only the wait attribute of the claim", async () => {
    const asked: Record<string, any>[] = [];
    let item: unknown = { wait: { M: { token: { S: TOKEN }, kind: { S: "sent" } } } };
    class Client {
      constructor(public c: { region: string }) {}
      async send(cmd: { input: Record<string, any> }) {
        asked.push(cmd.input);
        return { Item: item };
      }
    }
    const sdk = { DynamoDBClient: Client, GetItemCommand: Cmd } as unknown as WaitSdk;
    const waits = dynamoWaits("T", async () => sdk);
    expect(await waits.get(ID)).toEqual({ token: TOKEN, kind: "sent" });
    expect(asked[0]).toMatchObject({ TableName: "T", Key: { claimId: { S: ID } }, ProjectionExpression: "#w", ExpressionAttributeNames: { "#w": "wait" } });
    item = {};
    expect(await waits.get(ID)).toBeNull();
    item = { wait: { M: { token: { S: TOKEN }, kind: { S: "other" } } } };
    expect(await waits.get(ID)).toBeNull();
  });
});

// ---- deploy --------------------------------------------------------------------------------------------

describe("deploy settings", () => {
  const stack = readFileSync("infra/lib/backend-stack.ts", "utf8");

  it("the function's settings come from the deploy, and a wrong one stops it", () => {
    const env = { GAP_SECONDS: "10", WAIT_SENT_SECONDS: "120", DEMO: "1", MAX_RUNNING: "200" };
    expect(settingsFrom(env)).toEqual({ timing: { demo: true, gapSeconds: 10, waitSentSeconds: 120 }, maxRunning: 200 });
    expect(settingsFrom({ ...env, DEMO: "0" }).timing.demo).toBe(false);
    for (const bad of [{ GAP_SECONDS: "0" }, { GAP_SECONDS: "x" }, { MAX_RUNNING: "0" }, { MAX_RUNNING: "1001" }, { WAIT_SENT_SECONDS: "1.5" }]) expect(() => settingsFrom({ ...env, ...bad })).toThrow();
    expect(() => settingsFrom({})).toThrow();
  });

  it("the cap defaults to 200, can be set from 1 to 1000, and nothing else", () => {
    expect(ladderCap({})).toBe(200);
    expect(ladderCap({ PRAAPYA_LADDER_MAX_RUNNING: "50" })).toBe(50);
    for (const bad of ["0", "1001", "x", "1.5"]) expect(() => ladderCap({ PRAAPYA_LADDER_MAX_RUNNING: bad })).toThrow();
    expect(ladderTiming({}).executionTimeoutSeconds).toBe(200 * 86_400);
    expect(ladderTiming({ PRAAPYA_LADDER_DEMO: "1" }).executionTimeoutSeconds).toBe(3600);
  });

  it("the roles are as designed: Start reads claims and starts and lists this machine; Event reads claims and resumes a task", () => {
    expect(stack).toMatch(/ladderStart\.addToRolePolicy\(new PolicyStatement\(\{ actions: \["dynamodb:GetItem"\], resources: \[claims\.tableArn\] \}\)\)/);
    expect(stack).toMatch(/actions: \["states:StartExecution", "states:ListExecutions"\], resources: \[ladder\.stateMachineArn\]/);
    expect(stack).toMatch(/ladderEvent\.addToRolePolicy\(new PolicyStatement\(\{ actions: \["dynamodb:GetItem"\], resources: \[claims\.tableArn\] \}\)\)/);
    expect(stack).toMatch(/actions: \["states:SendTaskSuccess"\], resources: \["\*"\]/);
    expect(stack).toMatch(/addPublicUrl\(this, "LadderStart", ladderStart, \["GET", "POST"\]\)/);
    expect(stack).toMatch(/addPublicUrl\(this, "LadderEvent", ladderEvent, \["POST"\]\)/);
    // nothing in the two doors can write a claim or send a message
    for (const f of ["backend/ladder-api.ts", "backend/ladder-start.ts", "backend/ladder-event.ts"]) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/PutItem|UpdateItem|client-(ses|sesv2|sns|sqs|eventbridge|scheduler)|nodemailer|\bfetch\(/);
    }
  });
});

// Claim state. Every value in this file is invented. The point of the tests is what a claim cannot hold:
// no name, phone number, PNR, email address, flight number or pasted text, and no way to choose the id.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CASE_IDS,
  CLAIM_FIELDS,
  createClaimHandler,
  dynamoStore,
  fromItem,
  ID_PATTERN,
  KEEP_DAYS,
  MAX_BODY_BYTES,
  newClaimId,
  parseCreate,
  readClaimHandler,
  STAGES,
  toItem,
  type Claim,
  type ClaimStore,
  type DynamoSdk,
} from "../backend/claims";
import type { FunctionUrlEvent } from "../backend/http";
import { STEP_ORDER } from "../web/src/lib/ladder";
import { CASE_ORDER } from "../web/src/lib/replyReader";

const NOW = new Date("2026-12-18T12:00:00.000Z");
const now = () => NOW;
const post = (body: unknown): FunctionUrlEvent => ({ requestContext: { http: { method: "POST" } }, body: typeof body === "string" ? body : JSON.stringify(body) });
const get = (id?: string): FunctionUrlEvent => ({ requestContext: { http: { method: "GET" } }, ...(id !== undefined ? { queryStringParameters: { id } } : {}) });
const GOOD = { airline: "6E", stage: "customer_care", nextStepAt: "2027-01-02T10:00:00+05:30", cases: { voucher: true } };

/** An in-memory table with the one behaviour that matters: a put with the same id is refused. */
function memoryStore() {
  const items = new Map<string, Claim>();
  const store: ClaimStore & { items: Map<string, Claim>; puts: number } = {
    items,
    puts: 0,
    async put(c) {
      this.puts += 1;
      if (items.has(c.claimId)) return "exists";
      items.set(c.claimId, c);
      return "created";
    },
    async get(id) {
      return items.get(id) ?? null;
    },
  };
  return store;
}

describe("the fields", () => {
  it("are exactly: id, airline, stage, created, next step, case flags and the time to live", () => {
    expect([...CLAIM_FIELDS]).toEqual(["claimId", "airline", "stage", "createdAt", "nextStepAt", "cases", "expiresAt"]);
  });

  it("the stored item has those fields and no others", async () => {
    const store = memoryStore();
    const res = await createClaimHandler({ store, now })(post(GOOD));
    expect(res.statusCode).toBe(201);
    const [claim] = [...store.items.values()];
    expect(Object.keys(claim!).sort()).toEqual([...CLAIM_FIELDS].sort());
    expect(Object.keys(toItem(claim!)).sort()).toEqual([...CLAIM_FIELDS].sort());
    expect(Object.keys(JSON.parse(res.body)).sort()).toEqual([...CLAIM_FIELDS].sort());
  });

  it("without a next step there is no nextStepAt at all, and still nothing else", async () => {
    const store = memoryStore();
    await createClaimHandler({ store, now })(post({ airline: "AI", stage: "consumer_commission" }));
    const [claim] = [...store.items.values()];
    expect(Object.keys(claim!).sort()).toEqual(CLAIM_FIELDS.filter((f) => f !== "nextStepAt").sort());
  });

  it("the stages and the cases are the ones the app uses", () => {
    expect([...STAGES]).toEqual([...STEP_ORDER]);
    expect([...CASE_IDS]).toEqual([...CASE_ORDER]);
  });
});

describe("creating a claim", () => {
  it("makes the id, the time and the expiry itself", async () => {
    const store = memoryStore();
    const res = await createClaimHandler({ store, now })(post(GOOD));
    const c = JSON.parse(res.body) as Claim;
    expect(res.statusCode).toBe(201);
    expect(c.claimId).toMatch(ID_PATTERN);
    expect(c.createdAt).toBe("2026-12-18T12:00:00.000Z");
    expect(c.expiresAt).toBe(Math.floor((NOW.getTime() + KEEP_DAYS * 86_400_000) / 1000));
    expect(c.airline).toBe("6E");
    expect(c.stage).toBe("customer_care");
    expect(c.nextStepAt).toBe(GOOD.nextStepAt);
    expect(c.cases).toEqual({ extraordinary: false, voucher: true, refund_only: false, rejection: false, documents: false });
  });

  it("ids are random: 22 URL-safe characters, never the same twice", () => {
    const ids = new Set(Array.from({ length: 500 }, newClaimId));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(id).toMatch(ID_PATTERN);
  });

  it("refuses every field that is not on the list, naming a person or not", async () => {
    const extras: Record<string, unknown>[] = [
      { name: "A Passenger" },
      { phone: "+91 98765 43210" },
      { pnr: "ABC123" },
      { email: "someone@example.invalid" },
      { flightNumber: "6E 2134" },
      { reason: "operational reasons" },
      { message: "pasted text" },
      { text: "the airline said…" },
      { from: "Delhi" },
      { claimId: "AAAAAAAAAAAAAAAAAAAAAA" },
      { createdAt: "2020-01-01T00:00:00Z" },
      { expiresAt: 4102444800 },
      { __proto__: { admin: true }, constructor: 1 },
    ];
    for (const extra of extras) {
      const store = memoryStore();
      const body = JSON.parse(JSON.stringify({ ...GOOD, ...extra }));
      const res = await createClaimHandler({ store, now })(post(JSON.stringify(body)));
      expect(res.statusCode, JSON.stringify(extra)).toBe(400);
      expect(store.items.size, "nothing was written").toBe(0);
    }
  });

  it("refuses values that are not what a field holds, so text cannot be hidden inside one", async () => {
    const bad: Record<string, unknown>[] = [
      { airline: "IndiGo" },
      { airline: "6e" },
      { airline: "A Passenger" },
      { airline: "someone@example.invalid" },
      { airline: 6 },
      { stage: "somewhere" },
      { stage: "ABC123" },
      { nextStepAt: "tomorrow" },
      { nextStepAt: "2027-01-02" },
      { nextStepAt: "2020-01-01T00:00:00Z" },
      { nextStepAt: "2030-01-01T00:00:00Z" },
      { nextStepAt: 12345 },
      { cases: { voucher: "yes" } },
      { cases: { name: true } },
      { cases: [true] },
      { cases: "voucher" },
    ];
    for (const b of bad) {
      const store = memoryStore();
      const res = await createClaimHandler({ store, now })(post({ ...GOOD, ...b }));
      expect(res.statusCode, JSON.stringify(b)).toBe(400);
      expect(store.items.size).toBe(0);
    }
  });

  it("refuses what is not JSON, not an object, or too big, and only answers POST", async () => {
    const h = createClaimHandler({ store: memoryStore(), now });
    for (const raw of ["", "nope", "[]", "null", "12", "{"]) expect((await h(post(raw))).statusCode, raw).toBe(400);
    expect((await h(post({ ...GOOD, cases: { voucher: true }, pad: "x".repeat(MAX_BODY_BYTES) }))).statusCode).toBe(413);
    for (const method of ["GET", "PUT", "DELETE", ""]) expect((await h({ requestContext: { http: { method } }, body: JSON.stringify(GOOD) })).statusCode).toBe(405);
  });

  it("never says what it was sent", async () => {
    const h = createClaimHandler({ store: memoryStore(), now });
    const res = await h(post({ ...GOOD, name: "SECRET NAME", airline: "SECRET" }));
    expect(res.body).not.toContain("SECRET");
  });

  it("every value stored is a short fixed shape: code, step name, date, flag or number", async () => {
    const store = memoryStore();
    await createClaimHandler({ store, now })(post(GOOD));
    const c = [...store.items.values()][0]!;
    expect(c.airline).toMatch(/^[A-Z0-9]{2}$/);
    expect((STAGES as readonly string[]).includes(c.stage)).toBe(true);
    expect(c.createdAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(Object.values(c.cases).every((v) => typeof v === "boolean")).toBe(true);
    expect(Number.isInteger(c.expiresAt)).toBe(true);
  });
});

describe("conditional writes", () => {
  it("an id that is already taken is not overwritten: the function tries another", async () => {
    const store = memoryStore();
    const taken: Claim = { claimId: "TAKEN-TAKEN-TAKEN-TAKE", airline: "AI", stage: "airsewa", createdAt: "2026-01-01T00:00:00.000Z", cases: Object.fromEntries(CASE_IDS.map((i) => [i, false])) as never, expiresAt: 1 };
    store.items.set(taken.claimId, taken);
    const ids = ["TAKEN-TAKEN-TAKEN-TAKE", "FRESH-FRESH-FRESH-FRES"];
    const res = await createClaimHandler({ store, now, newId: () => ids.shift()! })(post(GOOD));
    expect(res.statusCode).toBe(201);
    expect(JSON.parse(res.body).claimId).toBe("FRESH-FRESH-FRESH-FRES");
    expect(store.items.get("TAKEN-TAKEN-TAKEN-TAKE")).toBe(taken); // untouched
    expect(store.puts).toBe(2);
  });

  it("gives up after three taken ids, without writing", async () => {
    const store = memoryStore();
    store.items.set("SAME-SAME-SAME-SAME-S", { claimId: "SAME-SAME-SAME-SAME-S" } as Claim);
    const res = await createClaimHandler({ store, now, newId: () => "SAME-SAME-SAME-SAME-S" })(post(GOOD));
    expect(res.statusCode).toBe(503);
    expect(store.puts).toBe(3);
  });

  it("a store error is a 502 that says nothing about why", async () => {
    const store: ClaimStore = {
      put: async () => {
        throw new Error("AccessDenied: arn:aws:dynamodb:us-east-1:000000000000:table/x");
      },
      get: async () => null,
    };
    const res = await createClaimHandler({ store, now })(post(GOOD));
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toMatch(/arn:|AccessDenied|000000/);
  });
});

describe("reading a claim", () => {
  const made = async () => {
    const store = memoryStore();
    const res = await createClaimHandler({ store, now })(post(GOOD));
    return { store, claim: JSON.parse(res.body) as Claim };
  };

  it("returns the claim for its id", async () => {
    const { store, claim } = await made();
    const res = await readClaimHandler({ store, now })(get(claim.claimId));
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual(claim);
  });

  it("404 for an id nobody has, 400 for something that is not an id, 405 for anything but GET", async () => {
    const { store } = await made();
    const h = readClaimHandler({ store, now });
    expect((await h(get("A".repeat(22)))).statusCode).toBe(404);
    for (const bad of [undefined, "", "short", "A".repeat(21), "A".repeat(23), "../../etc/passwd" + "x".repeat(10), "A".repeat(21) + "!"]) expect((await h(get(bad as string))).statusCode, String(bad)).toBe(400);
    expect((await h({ requestContext: { http: { method: "POST" } }, queryStringParameters: { id: "A".repeat(22) } })).statusCode).toBe(405);
  });

  it("an expired claim is not returned, even if DynamoDB has not deleted it yet", async () => {
    const { store, claim } = await made();
    const later = () => new Date((claim.expiresAt + 1) * 1000);
    expect((await readClaimHandler({ store, now: later })(get(claim.claimId))).statusCode).toBe(404);
    const justBefore = () => new Date((claim.expiresAt - 1) * 1000);
    expect((await readClaimHandler({ store, now: justBefore })(get(claim.claimId))).statusCode).toBe(200);
  });
});

describe("the DynamoDB calls", () => {
  const fakeSdk = (behaviour: { putError?: { name: string }; item?: Record<string, unknown> } = {}) => {
    const sent: { kind: string; input: Record<string, unknown>; region?: string }[] = [];
    const sdk = {
      DynamoDBClient: class {
        constructor(readonly config: { region: string }) {}
        async send(cmd: { kind: string; input: Record<string, unknown> }) {
          sent.push({ kind: cmd.kind, input: cmd.input, region: this.config.region });
          if (cmd.kind === "put" && behaviour.putError) throw Object.assign(new Error("x"), behaviour.putError);
          return cmd.kind === "get" ? { Item: behaviour.item as never } : {};
        }
      },
      PutItemCommand: class {
        kind = "put";
        constructor(readonly input: Record<string, unknown>) {}
      },
      GetItemCommand: class {
        kind = "get";
        constructor(readonly input: Record<string, unknown>) {}
      },
    } as unknown as DynamoSdk;
    return { sdk, sent };
  };
  const claim: Claim = { claimId: "A".repeat(22), airline: "6E", stage: "nodal_officer", createdAt: NOW.toISOString(), nextStepAt: "2027-01-02T10:00:00+05:30", cases: { extraordinary: true, voucher: false, refund_only: false, rejection: true, documents: false }, expiresAt: 1_800_000_000 };

  it("a write is conditional on the id not existing, to the one table, in us-east-1", async () => {
    const { sdk, sent } = fakeSdk();
    expect(await dynamoStore("claims-table", async () => sdk).put(claim)).toBe("created");
    expect(sent[0]!.input.TableName).toBe("claims-table");
    expect(sent[0]!.input.ConditionExpression).toBe("attribute_not_exists(claimId)");
    expect(sent[0]!.region).toBe("us-east-1");
    expect(Object.keys(sent[0]!.input.Item as object).sort()).toEqual([...CLAIM_FIELDS].sort());
  });

  it("a refused conditional write is 'exists'; any other error is thrown", async () => {
    expect(await dynamoStore("t", async () => fakeSdk({ putError: { name: "ConditionalCheckFailedException" } }).sdk).put(claim)).toBe("exists");
    await expect(dynamoStore("t", async () => fakeSdk({ putError: { name: "AccessDeniedException" } }).sdk).put(claim)).rejects.toThrow();
  });

  it("a read asks for one key, consistently", async () => {
    const { sdk, sent } = fakeSdk({ item: toItem(claim) });
    const got = await dynamoStore("claims-table", async () => sdk).get(claim.claimId);
    expect(got).toEqual(claim);
    expect(sent[0]!.input).toEqual({ TableName: "claims-table", Key: { claimId: { S: claim.claimId } }, ConsistentRead: true });
  });

  it("an item that is missing, or does not look like a claim, reads as no claim", async () => {
    expect(await dynamoStore("t", async () => fakeSdk().sdk).get("A".repeat(22))).toBeNull();
    expect(fromItem({ claimId: { S: "x" } })).toBeNull();
    expect(fromItem({ ...toItem(claim), stage: { S: "elsewhere" } })).toBeNull();
  });

  it("marshalling round-trips", () => {
    expect(fromItem(toItem(claim))).toEqual(claim);
    const { nextStepAt: _n, ...without } = claim;
    expect(fromItem(toItem(without))).toEqual(without);
  });
});

describe("parseCreate", () => {
  it("defaults every case flag to false", () => {
    expect(parseCreate({ airline: "6E", stage: "customer_care" }, NOW)).toEqual({ airline: "6E", stage: "customer_care", cases: { extraordinary: false, voucher: false, refund_only: false, rejection: false, documents: false } });
  });
  it("a null next step is no next step", () => {
    expect(parseCreate({ airline: "6E", stage: "customer_care", nextStepAt: null }, NOW)).not.toHaveProperty("nextStepAt");
  });
});

describe("nothing is logged", () => {
  it("the claim files write nothing out and call no other service", () => {
    for (const f of ["backend/claims.ts", "backend/claim-create.ts", "backend/claim-read.ts"]) {
      const src = readFileSync(f, "utf8").replace(/^\s*\/\/.*$/gm, "");
      expect(src, f).not.toMatch(/console\.|process\.stdout|process\.stderr|fetch\(|XMLHttpRequest|localStorage|writeFile|client-polly|client-s3/);
    }
  });
});

// The rule-change watcher: what it records for every kind of answer DGCA can give, that it only ever fetches the
// one address and writes the one record, what the public status shows, and the words the page uses for it.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { defaultRules } from "../rules";
import {
  dynamoWatchStore,
  FETCH_TIMEOUT_MS,
  fromItem,
  MAX_PDF_BYTES,
  MIN_PDF_BYTES,
  publicView,
  ruleStatusHandler,
  runCheck,
  STATUS_FIELDS,
  toItem,
  USER_AGENT,
  WATCH_DOC_ID,
  WATCH_STATUSES,
  type WatchRecord,
  type WatchSdk,
  type WatchStore,
} from "../backend/rule-watch";
import { classify, fetchRuleCheck, fmtChecked } from "../web/src/lib/ruleCheck";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";
import { fill } from "../web/src/lib/format";

const URL_ = "https://www.dgca.gov.in/digigov-portal/Upload?flag=iframeAttachView&attachId=abc";
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const pdf = (n = 285_108, tag = 0): Uint8Array => {
  const b = new Uint8Array(n).fill(32 + (tag % 90));
  b.set(Buffer.from("%PDF-1.7\n"));
  return b;
};
const PDF = pdf();
const EXPECTED = sha(PDF);

const memory = (initial: WatchRecord | null = null) => {
  const s = { record: initial, puts: 0 };
  const store: WatchStore = {
    get: async () => s.record,
    put: async (r) => {
      s.record = r;
      s.puts += 1;
    },
  };
  return { s, store };
};
const reply = (body: Uint8Array | string, init: { status?: number; type?: string } = {}) =>
  new Response(body as BodyInit, { status: init.status ?? 200, headers: { "content-type": init.type ?? "application/pdf" } });
const T1 = new Date("2026-12-19T02:30:00Z");
const T2 = new Date("2026-12-20T02:30:00Z");
const T3 = new Date("2026-12-21T02:30:00Z");

describe("a daily check records what DGCA's address gave", () => {
  it("the same file: status same, hash, size, time", async () => {
    const { s, store } = memory();
    const fetchImpl = vi.fn(async () => reply(PDF));
    const r = await runCheck({ store, url: URL_, expectedSha256: EXPECTED, fetchImpl, now: () => T1 });
    expect(r).toEqual({ docId: WATCH_DOC_ID, status: "same", checkedAt: T1.toISOString(), expectedSha256: EXPECTED, sha256: EXPECTED, bytes: 285_108, lastSuccessAt: T1.toISOString(), consecutiveFailures: 0 });
    expect(s.record).toEqual(r);
  });

  it("a different valid PDF: status changed, and changedAt is when it was first seen, kept while it stays the same", async () => {
    const other = pdf(285_200, 7);
    const { s, store } = memory();
    const run = (now: Date, body = other) => runCheck({ store, url: URL_, expectedSha256: EXPECTED, fetchImpl: async () => reply(body), now: () => now });
    const a = await run(T1);
    expect(a).toMatchObject({ status: "changed", sha256: sha(other), bytes: 285_200, changedAt: T1.toISOString() });
    const b = await run(T2);
    expect(b.changedAt).toBe(T1.toISOString());
    const c = await run(T3, pdf(285_300, 9));
    expect(c.changedAt).toBe(T3.toISOString()); // a third file: a new change
    const d = await run(T3, PDF);
    expect(d.status).toBe("same");
    expect(d).not.toHaveProperty("changedAt");
    expect(s.puts).toBe(4);
  });

  it("an error page with status 200 is a bad response, never a change", async () => {
    for (const res of [
      () => reply("<html>Access denied</html>", { type: "text/html" }),
      () => reply("<html>captcha</html>".padEnd(MIN_PDF_BYTES + 10, "x"), { type: "text/html" }),
      () => reply("not a pdf".padEnd(MIN_PDF_BYTES + 10, "x"), { type: "application/pdf" }),
      () => reply(pdf(MIN_PDF_BYTES - 1)),
      () => reply(PDF, { status: 403 }),
      () => reply(PDF, { status: 503 }),
    ]) {
      const { store } = memory();
      const r = await runCheck({ store, url: URL_, expectedSha256: EXPECTED, fetchImpl: async () => res(), now: () => T1 });
      expect(r.status).toBe("bad_response");
      expect(r.sha256).toBeUndefined();
    }
  });

  it("a file over the size cap is refused without being read to the end", async () => {
    let pulled = 0;
    const big = new ReadableStream<Uint8Array>({
      pull(c) {
        pulled += 1_000_000;
        c.enqueue(new Uint8Array(1_000_000));
        if (pulled > 50_000_000) c.close();
      },
    });
    const { store } = memory();
    const r = await runCheck({ store, url: URL_, expectedSha256: EXPECTED, fetchImpl: async () => new Response(big, { headers: { "content-type": "application/pdf" } }), now: () => T1 });
    expect(r.status).toBe("bad_response");
    expect(pulled).toBeLessThanOrEqual(MAX_PDF_BYTES + 3_000_000);
    const declared = await runCheck({ store, url: URL_, expectedSha256: EXPECTED, fetchImpl: async () => new Response("x", { headers: { "content-type": "application/pdf", "content-length": String(MAX_PDF_BYTES + 1) } }), now: () => T1 });
    expect(declared.status).toBe("bad_response");
  });

  it("a network error or a timeout is unreachable; a failure keeps what the last good check said and counts up", async () => {
    const { store } = memory();
    await runCheck({ store, url: URL_, expectedSha256: EXPECTED, fetchImpl: async () => reply(PDF), now: () => T1 });
    const down = async () => {
      throw new TypeError("fetch failed");
    };
    const a = await runCheck({ store, url: URL_, expectedSha256: EXPECTED, fetchImpl: down, now: () => T2 });
    expect(a).toMatchObject({ status: "unreachable", sha256: EXPECTED, lastSuccessAt: T1.toISOString(), consecutiveFailures: 1, checkedAt: T2.toISOString() });
    const b = await runCheck({ store, url: URL_, expectedSha256: EXPECTED, fetchImpl: async () => reply("<html/>", { type: "text/html" }), now: () => T3 });
    expect(b).toMatchObject({ status: "bad_response", consecutiveFailures: 2, lastSuccessAt: T1.toISOString() });
    const c = await runCheck({ store, url: URL_, expectedSha256: EXPECTED, fetchImpl: async () => reply(PDF), now: () => T3 });
    expect(c.consecutiveFailures).toBe(0);
  });

  it("a request that never answers is cut off at the timeout", async () => {
    const hang: typeof fetch = (_u, init) => new Promise((_, reject) => init!.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
    const { store } = memory();
    const r = await runCheck({ store, url: URL_, expectedSha256: EXPECTED, fetchImpl: hang, timeoutMs: 20, now: () => T1 });
    expect(r.status).toBe("unreachable");
    expect(FETCH_TIMEOUT_MS).toBe(40_000);
  });

  it("a first failure has nothing to carry over", async () => {
    const { store } = memory();
    const r = await runCheck({ store, url: URL_, expectedSha256: EXPECTED, fetchImpl: async () => reply("x", { status: 500 }), now: () => T1 });
    expect(r).toEqual({ docId: WATCH_DOC_ID, status: "bad_response", checkedAt: T1.toISOString(), expectedSha256: EXPECTED, consecutiveFailures: 1 });
  });

  it("makes one request, to the given address only, with a plain user agent, and writes one record", async () => {
    const { s, store } = memory();
    const fetchImpl = vi.fn(async (_u: unknown, _i?: RequestInit) => reply(PDF));
    await runCheck({ store, url: URL_, expectedSha256: EXPECTED, fetchImpl: fetchImpl as unknown as typeof fetch, now: () => T1 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]![0]).toBe(URL_);
    const headers = fetchImpl.mock.calls[0]![1]!.headers as Record<string, string>;
    expect(headers["user-agent"]).toBe(USER_AGENT);
    expect(USER_AGENT).not.toMatch(/mozilla|chrome|safari|@/i);
    expect(s.puts).toBe(1);
  });

  it("a failed write is an error (so the schedule retries), and a bad expected hash is refused", async () => {
    const store: WatchStore = { get: async () => null, put: async () => Promise.reject(new Error("denied")) };
    await expect(runCheck({ store, url: URL_, expectedSha256: EXPECTED, fetchImpl: async () => reply(PDF) })).rejects.toThrow("denied");
    await expect(runCheck({ store: memory().store, url: URL_, expectedSha256: "nope", fetchImpl: async () => reply(PDF) })).rejects.toThrow(/SHA-256/);
  });

  it("the rules file records a hash the watcher can compare with", () => {
    expect(defaultRules._meta.source_pdf_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(String(defaultRules._meta.source_url)).toMatch(/^https:\/\/www\.dgca\.gov\.in\//);
  });
});

describe("the public status", () => {
  const rec: WatchRecord = { docId: WATCH_DOC_ID, status: "changed", checkedAt: T1.toISOString(), expectedSha256: EXPECTED, sha256: "a".repeat(64), bytes: 10, lastSuccessAt: T1.toISOString(), changedAt: T1.toISOString(), consecutiveFailures: 2 };
  const get = { requestContext: { http: { method: "GET" } } };

  it("shows only the listed fields", () => {
    expect(Object.keys(publicView(rec)).sort()).toEqual([...STATUS_FIELDS].filter((k) => rec[k] !== undefined).sort());
    expect(publicView(rec)).not.toHaveProperty("consecutiveFailures");
    expect(publicView(rec)).not.toHaveProperty("docId");
  });

  it("answers 200 with the record, 404 before the first check, 405 for other methods, 502 when unreadable", async () => {
    const ok = await ruleStatusHandler({ store: memory(rec).store })(get);
    expect(ok.statusCode).toBe(200);
    expect(JSON.parse(ok.body)).toEqual(publicView(rec));
    expect((await ruleStatusHandler({ store: memory().store })(get)).statusCode).toBe(404);
    expect((await ruleStatusHandler({ store: memory(rec).store })({ requestContext: { http: { method: "POST" } } })).statusCode).toBe(405);
    const broken: WatchStore = { get: async () => Promise.reject(new Error("arn:aws:dynamodb:secret")), put: async () => undefined };
    const bad = await ruleStatusHandler({ store: broken })(get);
    expect(bad.statusCode).toBe(502);
    expect(bad.body).not.toMatch(/arn:|secret/);
  });
});

describe("the DynamoDB mapping", () => {
  const rec: WatchRecord = { docId: WATCH_DOC_ID, status: "unreachable", checkedAt: T1.toISOString(), expectedSha256: EXPECTED, sha256: EXPECTED, bytes: 285_108, lastSuccessAt: T1.toISOString(), changedAt: T2.toISOString(), consecutiveFailures: 3 };

  it("round-trips, and ignores an item that is not a record", () => {
    expect(fromItem(toItem(rec))).toEqual(rec);
    const minimal: WatchRecord = { docId: WATCH_DOC_ID, status: "bad_response", checkedAt: T1.toISOString(), expectedSha256: EXPECTED, consecutiveFailures: 1 };
    expect(fromItem(toItem(minimal))).toEqual(minimal);
    expect(fromItem({})).toBeNull();
    expect(fromItem({ ...toItem(rec), status: { S: "weird" } })).toBeNull();
    expect(WATCH_STATUSES).toEqual(["same", "changed", "unreachable", "bad_response"]);
  });

  it("the store asks for the one item by key, and writes the item it is given", async () => {
    const sent: Record<string, unknown>[] = [];
    class Client {
      constructor(public config: { region: string }) {}
      async send(cmd: unknown) {
        sent.push(cmd as Record<string, unknown>);
        return (cmd as { kind: string }).kind === "get" ? { Item: toItem(rec) } : {};
      }
    }
    const sdk: WatchSdk = {
      DynamoDBClient: Client as unknown as WatchSdk["DynamoDBClient"],
      GetItemCommand: class { kind = "get"; constructor(public input: Record<string, unknown>) {} } as unknown as WatchSdk["GetItemCommand"],
      PutItemCommand: class { kind = "put"; constructor(public input: Record<string, unknown>) {} } as unknown as WatchSdk["PutItemCommand"],
    };
    const store = dynamoWatchStore("T", async () => sdk);
    expect(await store.get(WATCH_DOC_ID)).toEqual(rec);
    await store.put(rec);
    expect((sent[0] as { input: unknown }).input).toMatchObject({ TableName: "T", Key: { docId: { S: WATCH_DOC_ID } } });
    expect((sent[1] as { input: unknown }).input).toMatchObject({ TableName: "T", Item: toItem(rec) });
  });
});

describe("the infrastructure keeps the watcher to its limits", () => {
  const stack = readFileSync("infra/lib/backend-stack.ts", "utf8");

  it("the watcher can read and write its table and nothing else; the reader can only read it; neither is sent anything by a caller", () => {
    expect(stack).toMatch(/watch\.addToRolePolicy\(new PolicyStatement\(\{ actions: \["dynamodb:GetItem", "dynamodb:PutItem"\], resources: \[watchTable\.tableArn\] \}\)\)/);
    expect(stack).toMatch(/status\.addToRolePolicy\(new PolicyStatement\(\{ actions: \["dynamodb:GetItem"\], resources: \[watchTable\.tableArn\] \}\)\)/);
    expect(stack).not.toMatch(/addPublicUrl\(this, "RuleWatch"/); // the watcher has no URL
    expect(stack).toMatch(/schedulerRole\.addToPolicy\(new PolicyStatement\(\{ actions: \["lambda:InvokeFunction"\], resources: \[watch\.functionArn\] \}\)\)/);
  });

  it("runs once a day, and nothing in the watcher sends mail or anything else out", () => {
    expect(stack).toMatch(/scheduleExpression: "cron\(30 2 \* \* \? \*\)"/);
    const code = ["backend/rule-watch.ts", "backend/rule-watch-run.ts", "backend/rule-status.ts"].map((p) => readFileSync(p, "utf8")).join("\n");
    expect(code).not.toMatch(/@aws-sdk\/client-(ses|sesv2|sns)|nodemailer|writeFile/);
    expect(code.match(/\bfetch\(|fetchImpl\(/g)?.length).toBe(1);
  });
});

describe("the line on the page", () => {
  const RULES = "a".repeat(64);
  const rec = (over: Record<string, unknown>) => ({ status: "same", checkedAt: T1.toISOString(), sha256: RULES, ...over });

  it("is 'same' only when the recorded hash is this page's rules file's hash", () => {
    expect(classify(rec({}), RULES)).toEqual({ kind: "same", checkedAt: T1.toISOString() });
    expect(classify(rec({ sha256: "b".repeat(64), status: "changed" }), RULES)).toEqual({ kind: "differs", checkedAt: T1.toISOString() });
    // the watcher says "same" but for another rules file: the page does not agree
    expect(classify(rec({ sha256: "b".repeat(64) }), RULES)?.kind).toBe("differs");
  });

  it("shows a failure with the last good day when there was one", () => {
    expect(classify({ status: "unreachable", checkedAt: T2.toISOString(), lastSuccessAt: T1.toISOString() }, RULES)).toEqual({ kind: "failed", checkedAt: T2.toISOString(), lastOkAt: T1.toISOString() });
    expect(classify({ status: "bad_response", checkedAt: T2.toISOString() }, RULES)).toEqual({ kind: "failed", checkedAt: T2.toISOString() });
  });

  it("shows nothing for an answer it does not understand", async () => {
    for (const v of [null, "x", {}, rec({ status: "weird" }), rec({ checkedAt: "yesterday" }), rec({ sha256: "zz" }), { status: "same", checkedAt: T1.toISOString() }]) expect(classify(v, RULES)).toBeNull();
    expect(await fetchRuleCheck("u", RULES, async () => new Response("{}", { status: 404 }))).toBeNull();
    expect(await fetchRuleCheck("u", RULES, async () => Promise.reject(new Error("offline")))).toBeNull();
    expect(await fetchRuleCheck("u", RULES, async () => new Response(JSON.stringify(rec({}))))).toEqual({ kind: "same", checkedAt: T1.toISOString() });
  });

  it("dates are India's day, in each language", () => {
    expect(fmtChecked("2026-12-18T20:00:00Z", "en")).toMatch(/19/); // 01:30 on the 19th in India
    expect(fmtChecked("2026-12-19T02:30:00Z", "hi")).toMatch(/2026/);
  });

  it("says 'the same file' and never that the rules are correct, in both languages", () => {
    for (const s of [en, hi]) {
      const all = Object.values(s.how.rules.check);
      expect(all).toHaveLength(4);
      for (const line of all) expect(line).not.toMatch(/correct|right|accurate|up to date|valid|सही|सटीक|ताज़ा|अद्यतन|मान्य/i);
      for (const line of all) expect(line).toMatch(/DGCA/);
    }
    expect(en.how.rules.check.same).toMatch(/same file/);
    expect(en.how.rules.check.differs).toMatch(/not the same file/);
    expect(hi.how.rules.check.same).toMatch(/वही फ़ाइल/);
    expect(hi.how.rules.check.differs).toMatch(/वह फ़ाइल नहीं/);
    expect(fill(en.how.rules.check.failed, { date: "19 Dec 2026", last: "18 Dec 2026" })).not.toMatch(/\{/);
  });

  it("the page shows the line only through classify, and not without an address", () => {
    const page = readFileSync("web/src/screens/HowItDecides.tsx", "utf8");
    expect(page).toMatch(/if \(!RULE_STATUS_URL\) return;/);
    expect(page).toMatch(/checkLine && <p className="hid__check">/);
  });
});

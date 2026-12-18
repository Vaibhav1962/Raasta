// POST /decide: the Lambda must give exactly what the browser engine gives. Every sample and every replay
// passenger goes through both, and the answers are compared as JSON, which is what travels over the wire.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decide, defaultRules, type Decision, type Facts } from "../rules";
import { decideResponse, handler, MAX_BODY_BYTES, parseFacts } from "../backend/decide";
import type { FunctionUrlEvent } from "../backend/http";
import { passengerState, replayDays } from "../web/src/lib/replay";
import { runSample, sampleList } from "../web/src/lib/samples";

const today = { y: 2026, m: 12, d: 17 };
const post = (body: string, over: Partial<FunctionUrlEvent> = {}): FunctionUrlEvent => ({ requestContext: { http: { method: "POST" } }, body, isBase64Encoded: false, ...over });
const wire = (d: Decision) => JSON.parse(JSON.stringify(d));

// What the browser engine answers, for every sample and every replay passenger.
const cases: { name: string; facts: Facts; browser: Decision }[] = [
  ...sampleList().map((s) => {
    const r = runSample(s, today);
    return { name: `sample ${s.id}`, facts: r.facts, browser: r.decision };
  }),
  ...replayDays().flatMap((day) =>
    day.passengers.map((p) => {
      const st = passengerState(day, p);
      return { name: `replay ${day.id} / ${p.id}`, facts: st.facts, browser: st.decision };
    }),
  ),
];

describe("the Lambda and the browser engine agree", () => {
  it("there are samples and replays to compare", () => {
    expect(sampleList().length).toBeGreaterThanOrEqual(3);
    expect(cases.length).toBeGreaterThan(sampleList().length);
    expect(cases.some((c) => c.browser.status === "ok")).toBe(true);
  });

  for (const c of cases) {
    it(`${c.name}: identical result`, async () => {
      const res = await handler(post(JSON.stringify(c.facts)));
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-type"]).toBe("application/json");
      expect(JSON.parse(res.body)).toEqual(wire(c.browser));
      // and byte for byte, not only equal as objects
      expect(res.body).toBe(JSON.stringify(c.browser));
    });
  }

  it("a Rejection is an answer too, and is the same as the browser's", async () => {
    const facts = { event: "cancellation", airline: "IndiGo", flightNumber: "6E 1" } as Facts;
    const res = await handler(post(JSON.stringify(facts)));
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.status).toBe("rejected");
    expect(body).toEqual(wire(decide(facts, defaultRules)));
  });

  it("a body delivered base64-encoded gives the same answer", async () => {
    const c = cases[0]!;
    const res = await handler(post(Buffer.from(JSON.stringify(c.facts)).toString("base64"), { isBase64Encoded: true }));
    expect(JSON.parse(res.body)).toEqual(wire(c.browser));
  });
});

describe("the input is validated and size-limited", () => {
  const good = () => JSON.stringify(cases[0]!.facts);

  it("only POST is answered", async () => {
    for (const method of ["GET", "PUT", "DELETE", ""]) {
      const res = await handler({ requestContext: { http: { method } }, body: good() });
      expect(res.statusCode, method).toBe(405);
    }
  });

  it("refuses a body that is too big, by bytes, before parsing it", () => {
    expect(decideResponse("x".repeat(MAX_BODY_BYTES + 1)).statusCode).toBe(413);
    // 1,400 Devanagari letters are 4,200 bytes: fewer characters than the limit, more bytes
    expect(decideResponse(JSON.stringify({ reason: "क".repeat(1400) })).statusCode).toBe(413);
  });

  it("refuses what is not JSON, or not an object", () => {
    for (const raw of ["", "not json", "[]", "null", "12", '"text"', "{"]) expect(decideResponse(raw).statusCode, raw).toBe(400);
  });

  it("refuses a field the engine does not read, including prototype tricks", () => {
    for (const extra of [{ name: "A Passenger" }, { pnr: "ABC123" }, { email: "a@b.invalid" }]) {
      const res = decideResponse(JSON.stringify({ ...cases[0]!.facts, ...extra }));
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body).error).toMatch(/field the engine does not read/);
    }
    expect(decideResponse('{"__proto__":{"event":"delay"},"event":"delay","airline":"x","flightNumber":"y"}').statusCode).toBe(400);
    expect(decideResponse('{"constructor":1}').statusCode).toBe(400);
  });

  it("refuses the wrong type, an over-long text and a number that is not finite", () => {
    const f = cases[0]!.facts;
    for (const bad of [{ event: 5 }, { airline: ["IndiGo"] }, { contactGiven: "yes" }, { baseFarePlusFuelInr: "9000" }, { reason: "x".repeat(501) }, { flightNumber: "x".repeat(13) }]) {
      expect(decideResponse(JSON.stringify({ ...f, ...bad })).statusCode, JSON.stringify(bad).slice(0, 30)).toBe(400);
    }
    expect(parseFacts({ ...f, baseFarePlusFuelInr: Number.POSITIVE_INFINITY })).toHaveProperty("error");
  });

  it("refuses a request with the three required fields missing", () => {
    expect(decideResponse("{}").statusCode).toBe(400);
    expect(decideResponse(JSON.stringify({ event: "delay", airline: "IndiGo" })).statusCode).toBe(400);
  });

  it("never echoes what it was sent", () => {
    const res = decideResponse(JSON.stringify({ ...cases[0]!.facts, reason: "x".repeat(501), airline: "SECRET-AIRLINE-TEXT" }));
    expect(res.body).not.toContain("SECRET-AIRLINE-TEXT");
    expect(decideResponse('{"SECRET_KEY_NAME":1}').body).not.toContain("SECRET_KEY_NAME");
  });
});

describe("nothing is logged or stored", () => {
  it("the handler files do not write anything out, store anything or call another service", () => {
    for (const f of ["backend/decide.ts", "backend/http.ts"]) {
      const src = readFileSync(f, "utf8").replace(/^\s*\/\/.*$/gm, "");
      expect(src, f).not.toMatch(/console\.|process\.stdout|process\.stderr|fetch\(|XMLHttpRequest|@aws-sdk|localStorage|writeFile/);
    }
  });
});

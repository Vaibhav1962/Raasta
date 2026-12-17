import { describe, expect, it } from "vitest";
import { defaultRules, type Facts } from "../rules";
import { airlineEntry } from "../web/src/lib/directory";
import { buildEscalation, checkEscalation, chooseEscalation, type EscalationInput } from "../web/src/lib/escalation";
import { buildIcs } from "../web/src/lib/ics";
import { addDays, buildLadder, emptyLadder, GAP_DAYS, markSent, nowLocal, recordReply, type LadderState } from "../web/src/lib/ladder";
import { cancellation, run } from "./helpers";

const indigo = airlineEntry("IndiGo");
const airIndia = airlineEntry("Air India");
const sentOn = "2026-12-18T03:12";
const state1: LadderState = { sent: { customer_care: sentOn }, caseId: "" };
const view = (entry: typeof indigo, s: LadderState, now: string) => Object.fromEntries(buildLadder(entry, s, now).map((v) => [v.key, v]));

describe("the ladder: customer care, nodal officer, appellate authority, AirSewa, consumer commission", () => {
  it("has the five steps in that order", () => {
    const steps = buildLadder(indigo, emptyLadder, "2026-12-18T03:00");
    expect(steps.map((s) => s.key)).toEqual(["customer_care", "nodal_officer", "appellate_authority", "airsewa", "consumer_commission"]);
    expect(steps.map((s) => s.number)).toEqual([1, 2, 3, 4, 5]);
  });

  it("before anything is sent, only step 1 is ready", () => {
    const v = view(indigo, emptyLadder, "2026-12-18T03:00");
    expect(v.customer_care!.status).toBe("ready");
    expect(["upcoming", "upcoming", "upcoming", "last"]).toEqual([v.nodal_officer, v.appellate_authority, v.airsewa, v.consumer_commission].map((s) => s!.status));
  });

  it("the book's example: sent 18 Dec, the nodal officer step is ready on 2 Jan", () => {
    const v = view(indigo, state1, "2026-12-19T09:00");
    expect(v.customer_care).toMatchObject({ status: "sent", sentAt: sentOn });
    expect(v.nodal_officer).toMatchObject({ status: "waiting", dueAt: "2027-01-02T03:12" });
    expect(GAP_DAYS).toBe(15);
  });

  it("becomes ready once the gap has passed", () => {
    expect(view(indigo, state1, "2027-01-02T03:11").nodal_officer!.status).toBe("waiting");
    expect(view(indigo, state1, "2027-01-02T03:12").nodal_officer!.status).toBe("ready");
  });

  it("each later step waits 15 days after the one before it was sent", () => {
    const s = markSent(state1, "nodal_officer", "2027-01-02T10:00");
    const v = view(indigo, s, "2027-01-03T10:00");
    expect(v.nodal_officer!.status).toBe("sent");
    expect(v.appellate_authority).toMatchObject({ status: "waiting", dueAt: "2027-01-17T10:00" });
    const s2 = markSent(s, "appellate_authority", "2027-01-17T11:00");
    const v2 = view(indigo, s2, "2027-01-18T10:00");
    expect(v2.airsewa).toMatchObject({ status: "waiting", dueAt: "2027-02-01T11:00" });
    expect(v2.consumer_commission).toMatchObject({ status: "last", dueAt: "2027-02-01T11:00" });
  });

  it("the consumer commission is always the last step and never something Raasta sends", () => {
    const v = view(indigo, state1, "2026-12-19T00:00");
    expect(v.consumer_commission).toMatchObject({ status: "last", channel: "info" });
    expect(v.consumer_commission!.address).toBeUndefined();
  });

  describe("a reply updates the ladder", () => {
    it("paid: everything left is resolved", () => {
      const v = view(indigo, recordReply(state1, { at: "2026-12-20T10:00", outcome: "paid" }), "2026-12-20T11:00");
      expect(v.customer_care!.status).toBe("sent");
      expect([v.nodal_officer, v.appellate_authority, v.airsewa, v.consumer_commission].map((s) => s!.status)).toEqual(["resolved", "resolved", "resolved", "resolved"]);
    });

    it("refused: the next step is ready now", () => {
      const v = view(indigo, recordReply(state1, { at: "2026-12-20T10:00", outcome: "refused" }), "2026-12-20T10:00");
      expect(v.nodal_officer!.status).toBe("ready");
    });

    it("asked for more: the gap restarts from the reply", () => {
      const v = view(indigo, recordReply(state1, { at: "2026-12-20T10:00", outcome: "more_info" }), "2026-12-21T10:00");
      expect(v.nodal_officer).toMatchObject({ status: "waiting", dueAt: "2027-01-04T10:00" });
    });

    it("sending the next step clears the earlier reply", () => {
      const s = markSent(recordReply(state1, { at: "2026-12-20T10:00", outcome: "refused" }), "nodal_officer", "2026-12-20T10:30");
      expect(s.reply).toBeUndefined();
      expect(view(indigo, s, "2026-12-20T11:00").appellate_authority).toMatchObject({ status: "waiting", dueAt: "2027-01-04T10:30" });
    });
  });

  describe("channels and addresses come from the directory", () => {
    it("IndiGo: email for steps 1 to 3, with the stored mailboxes", () => {
      const v = view(indigo, emptyLadder, "2026-12-18T00:00");
      expect(v.customer_care).toMatchObject({ channel: "email", address: "customer.experience@goindigo.in", verified: true });
      expect(v.nodal_officer).toMatchObject({ channel: "email", address: "NodalOfficer@goindigo.in", verified: true });
      expect(v.appellate_authority).toMatchObject({ channel: "email", address: "AppellateAuthority@goindigo.in", verified: true });
    });

    it("Air India: step 1 is the portal, not an email", () => {
      const v = view(airIndia, emptyLadder, "2026-12-18T00:00");
      expect(v.customer_care).toMatchObject({ channel: "portal", address: "https://airindia.com/in/en/contact-us/grievance-resolution.html" });
      expect(v.nodal_officer).toMatchObject({ channel: "email", address: "nodalofficer@airindia.com" });
    });

    it("any other airline: the generic ladder, no addresses, marked unverified", () => {
      const steps = buildLadder(undefined, emptyLadder, "2026-12-18T00:00");
      for (const s of steps.slice(0, 3)) {
        expect(s.address, s.key).toBeUndefined();
        expect(s.verified, s.key).toBe(false);
      }
      expect(steps.map((s) => s.key)).toHaveLength(5);
    });

    it("AirSewa carries its address but is flagged unverified until the owner confirms it", () => {
      const s = view(indigo, emptyLadder, "2026-12-18T00:00").airsewa!;
      expect(s).toMatchObject({ channel: "web", address: "https://airsewa.gov.in", verified: false });
    });
  });

  describe("Air India needs the Case ID for step 2", () => {
    const sent: LadderState = { sent: { customer_care: sentOn }, caseId: "" };
    it("waiting stays waiting but is flagged; once due without a Case ID it is blocked", () => {
      expect(view(airIndia, sent, "2026-12-19T00:00").nodal_officer).toMatchObject({ status: "waiting", needsCaseId: true });
      expect(view(airIndia, sent, "2027-01-03T00:00").nodal_officer).toMatchObject({ status: "blocked", needsCaseId: true });
    });
    it("with the Case ID it is ready", () => {
      expect(view(airIndia, { ...sent, caseId: "AI-123456" }, "2027-01-03T00:00").nodal_officer).toMatchObject({ status: "ready", needsCaseId: false });
    });
    it("IndiGo never needs a Case ID", () => {
      expect(view(indigo, sent, "2027-01-03T00:00").nodal_officer!.needsCaseId).toBe(false);
    });
    it("a blank or spaces-only Case ID does not count", () => {
      expect(view(airIndia, { ...sent, caseId: "   " }, "2027-01-03T00:00").nodal_officer!.status).toBe("blocked");
    });
  });

  it("date helpers", () => {
    expect(addDays("2026-12-18T03:12", 15)).toBe("2027-01-02T03:12");
    expect(nowLocal(new Date(2026, 11, 18, 3, 12))).toBe("2026-12-18T03:12");
  });
});

describe("escalation letters", () => {
  const facts: Facts = cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons" });
  const base = { outcome: run(facts), facts, rules: defaultRules, airline: "IndiGo", from: "Delhi", to: "Bengaluru", name: "Priya S" };
  const nodal: EscalationInput = { ...base, step: "nodal_officer", prior: [{ key: "customer_care", at: "2026-12-18T03:12" }] };
  const appellate: EscalationInput = {
    ...base,
    step: "appellate_authority",
    prior: [
      { key: "customer_care", at: "2026-12-18T03:12" },
      { key: "nodal_officer", at: "2027-01-02T10:00" },
    ],
  };
  const airsewa: EscalationInput = { ...base, step: "airsewa", prior: [...appellate.prior, { key: "appellate_authority", at: "2027-01-17T11:00" }] };

  it("the nodal officer letter, in full", () => {
    expect(buildEscalation(nodal)).toBe(
      [
        "Dear Nodal Officer, IndiGo,",
        "On 18 December 2026 I wrote to IndiGo customer care about this flight. I have not had a resolution.",
        "Flight 6E 2134 from Delhi to Bengaluru on 18 December 2026 was cancelled. I was told at 02:40 on 18 December 2026, 3 hours 20 minutes before departure, and the reason given was “operational reasons”.",
        "Under DGCA CAR Section 3, Series M, Part IV, I request:\n- Either another flight that is acceptable to me, or a full refund and compensation of up to Rs. 10,000 (para 3.3.2), unless you can show extraordinary circumstances beyond your control (paras 1.4 and 1.5).",
        "The CAR says: “INR 10,000 or booked one-way basic fare plus airline fuel charge, whichever is less for flights having a block time of more than 02 hours.” (para 3.3.2).",
        "The CAR also says: “Each Airline shall appoint a Nodal officer and Appellate Authority to settle passenger grievances in a stipulated time frame.” (para 3.10.4).",
        "Please reply within 15 days.",
        "Regards,\nPriya S",
        "Raasta checks Indian airline rules. It isn't legal advice.",
      ].join("\n\n"),
    );
  });

  it("every step's letter passes the checker", () => {
    for (const i of [nodal, appellate, airsewa]) {
      const c = chooseEscalation(i).check;
      expect(c.numbers.failures, i.step).toEqual([]);
      expect(c.quotes.failures, i.step).toEqual([]);
      expect(c.citations.failures, i.step).toEqual([]);
      expect(c.details.failures, i.step).toEqual([]);
      expect(c.ok, i.step).toBe(true);
    }
  });

  it("the appellate letter names the earlier steps by date", () => {
    const t = buildEscalation(appellate);
    expect(t).toContain("On 18 December 2026 I wrote to IndiGo customer care about this flight.");
    expect(t).toContain("On 2 January 2027 I wrote to the IndiGo Nodal Officer.");
    expect(t).toContain("Dear Appellate Authority, IndiGo,");
  });

  it("the AirSewa text quotes para 3.9.2, names all earlier steps, and asks for no reply window", () => {
    const t = buildEscalation(airsewa);
    expect(t).toContain("“The passenger may file the grievance on Air Sewa App or Portal.” (para 3.9.2)");
    expect(t).toContain("On 17 January 2027 I wrote to the IndiGo Appellate Authority.");
    expect(t).not.toContain("Please reply within");
    expect(t.startsWith("To the AirSewa grievance team,")).toBe(true);
  });

  it("Air India: the portal complaint and its Case ID appear, and the Case ID is required", () => {
    const outcome = run(facts);
    const ai: EscalationInput = { ...base, outcome, airline: "Air India", step: "nodal_officer", prior: [{ key: "customer_care", at: "2026-12-18T03:12" }], caseId: "AI-123456" };
    const t = buildEscalation(ai);
    expect(t).toContain("On 18 December 2026 I raised a complaint on Air India's support portal, Case ID AI-123456.");
    expect(checkEscalation(ai, t).ok).toBe(true);
    const missing = checkEscalation(ai, t.replace("AI-123456", "the case"));
    expect(missing.ok).toBe(false);
    expect(missing.details.failures).toContain('"AI-123456" is missing');
  });

  it("a date that is not one of the recorded steps is rejected", () => {
    const t = buildEscalation(nodal).replace("On 18 December 2026 I wrote", "On 20 December 2026 I wrote");
    expect(checkEscalation(nodal, t).ok).toBe(false);
  });

  it("contains no person's name other than the passenger's, and no stray amount", () => {
    for (const i of [nodal, appellate, airsewa]) {
      const t = buildEscalation(i);
      expect(t).not.toMatch(/Mr\.|Ms\.|Mrs\.|Shri|Smt/);
      expect(checkEscalation(i, t.replace("Rs. 10,000", "Rs. 90,000")).ok).toBe(false);
    }
  });

  it("a weather cancellation's escalation never asks for compensation", () => {
    const f = cancellation({ noticeMin: 120, blockMin: 170, reason: "dense fog" });
    const i: EscalationInput = { ...base, facts: f, outcome: run(f), step: "nodal_officer", prior: [{ key: "customer_care", at: "2026-12-18T03:12" }] };
    const t = buildEscalation(i);
    expect(t).not.toMatch(/compensation|Rs\.|₹/i);
    expect(checkEscalation(i, t).ok).toBe(true);
  });
});

describe("calendar reminders", () => {
  it("an all-day event per reminder, with CRLF lines and escaped text", () => {
    const ics = buildIcs([{ uid: "a@raasta", date: "2027-01-02", summary: "Raasta: next step, IndiGo claim", description: "Open Raasta; review the letter." }], "2026-12-18T03:12");
    expect(ics).toContain("BEGIN:VCALENDAR\r\nVERSION:2.0");
    expect(ics).toContain("DTSTART;VALUE=DATE:20270102");
    expect(ics).toContain("SUMMARY:Raasta: next step\\, IndiGo claim");
    expect(ics).toContain("DESCRIPTION:Open Raasta\; review the letter.");
    expect(ics).toContain("DTSTAMP:20261218T031200Z");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.split("\r\n").every((l) => l.length <= 75)).toBe(true);
  });

  it("folds long lines", () => {
    const ics = buildIcs([{ uid: "b", date: "2027-01-02", summary: "x".repeat(200), description: "d" }], "2026-12-18T03:12");
    expect(ics.split("\r\n").every((l) => l.length <= 75)).toBe(true);
  });
});

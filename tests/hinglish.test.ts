// Hinglish, romanized Hindi and Devanagari: what the parser reads from them, what it leaves to the passenger, and that
// English messages are read exactly as before. The messages here are written for the test (invented).

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import iata from "../data/iata.json";
import { parseMessage, type Today } from "../web/src/lib/parseMessage";
import { canonicalAirline, codeForCity, placeNames } from "../web/src/lib/iata";
import { formFromParsed } from "../web/src/lib/form";
import { scopeOf } from "../web/src/lib/scope";
import { prepare } from "../web/src/lib/hinglish";

const today: Today = { y: 2026, m: 12, d: 18 };
const parse = (t: string) => parseMessage(t, today);
const at = (t: string, s: { start: number; end: number }) => t.slice(s.start, s.end);

describe("events", () => {
  it("cancelled, in Roman letters and in Devanagari", () => {
    for (const t of ["Aapki flight 6E 2134 radd kar di gayi hai.", "6E 2134: flight cancel ho gayi hai.", "आपकी उड़ान 6E 2134 रद्द कर दी गई है।", "आपकी फ्लाइट 6E 2134 कैंसिल हो गई है।"]) {
      const p = parse(t);
      expect(p.event?.value, t).toBe("cancellation");
      expect(p.eventLow, t).toBeUndefined();
    }
  });

  it("a bare 'cancel' is not a cancellation: 'to cancel your booking' says nothing happened", () => {
    expect(parse("Flight 6E 2134 is on time. To cancel your booking visit goindigo.in").event).toBeUndefined();
  });

  it("delayed: words that say only that, and words that are ambiguous, which are marked low", () => {
    for (const t of ["6E 2134 mein deri hai.", "6E 2134 की उड़ान में देरी हो रही है।", "6E 2134 में विलंब है।"]) {
      const p = parse(t);
      expect(p.event?.value, t).toBe("delay");
      expect(p.eventLow, t).toBeUndefined();
    }
    for (const t of ["Flight 6E 2134 late hai.", "उड़ान 6E 2134 में देर हो रही है।", "6E 2134 लेट है"]) {
      const p = parse(t);
      expect(p.event?.value, t).toBe("delay");
      expect(p.eventLow, t).toBe(true);
    }
  });

  it("'late' with a stated length is not low: the number says it is a delay", () => {
    const p = parse("6E 2134 Delhi se Mumbai, 20 Dec 06:00, 2 ghante late hai");
    expect(p.event?.value).toBe("delay");
    expect(p.eventLow).toBeUndefined();
    expect(p.delayMinutes?.value).toBe(120);
  });

  it("denied boarding", () => {
    expect(parse("6E 301: aapko boarding se mana kiya gaya.").event?.value).toBe("denied_boarding");
    expect(parse("6E 301: आपको बोर्डिंग से मना किया गया।").event?.value).toBe("denied_boarding");
  });

  it("English is read as before, and an English event wins over a Hinglish word", () => {
    expect(parse("Flight 6E 2134 is cancelled. Der se sampark karein.").event?.value).toBe("cancellation");
    expect(parse("Flight 6E 2134 is delayed by 2 hours.").eventLow).toBeUndefined();
  });
});

describe("delay lengths", () => {
  it("hours, minutes and both, in either script", () => {
    expect(parse("6E 2134 3 ghante late hai").delayMinutes?.value).toBe(180);
    expect(parse("6E 2134 45 minute ki deri").delayMinutes?.value).toBe(45);
    expect(parse("6E 2134 2 ghante 30 minute late hai").delayMinutes?.value).toBe(150);
    expect(parse("उड़ान 6E 2134 में 2 घंटे की देरी").delayMinutes?.value).toBe(120);
    expect(parse("उड़ान 6E 2134 में 2 घंटे 30 मिनट की देरी").delayMinutes?.value).toBe(150);
  });
  it("a spelled-out number is not read, and nothing is made up", () => {
    expect(parse("उड़ान 6E 2134 में दो घंटे की देरी").delayMinutes).toBeUndefined();
  });
});

describe("dates and times", () => {
  it("a Hindi month, Devanagari digits, and the new time after 'ab' or 'अब'", () => {
    const t = "आपकी उड़ान 6E 2134 २१ दिसंबर को ०६:०० बजे थी, अब १०:३० बजे उड़ेगी।";
    const p = parse(t);
    expect(p.date?.value).toMatchObject({ m: 12, d: 21 });
    expect(p.time?.value).toBe("06:00");
    expect(p.newTime?.value).toBe("10:30");
    expect(at(prepare(t), p.date!.span)).toBe("21 दिसंबर");
  });
  it("a Roman-letter month and a new time after 'naya'", () => {
    const p = parse("6E 2134 21 disambar ko 06:00 baje thi. Naya samay 09:15.");
    expect(p.date?.value).toMatchObject({ m: 12, d: 21 });
    expect(p.newTime?.value).toBe("09:15");
  });
  it("words for a day or an hour ('kal', 'dopahar 2 baje') are not guessed", () => {
    const p = parse("SG 912 Delhi se Jaipur, kal subah 6 baje ki flight cancel ho gayi hai.");
    expect(p.date).toBeUndefined();
    expect(p.time).toBeUndefined();
  });
});

describe("routes", () => {
  const route = (t: string) => {
    const p = parse(t);
    return p.from && p.to ? [p.from.value, p.to.value] : null;
  };
  it("'X se Y' and 'X to Y' with city names, aliases and Devanagari", () => {
    expect(route("6E 2134 Delhi se Mumbai ki flight")).toEqual(["DEL", "BOM"]);
    expect(route("6E 2134 Delhi to Mumbai flight")).toEqual(["DEL", "BOM"]);
    expect(route("6E 2134 Dilli se Bombay ki flight")).toEqual(["DEL", "BOM"]);
    expect(route("6E 2134 Bangalore se Calcutta")).toEqual(["BLR", "CCU"]);
    expect(route("उड़ान 6E 2134 दिल्ली से मुंबई")).toEqual(["DEL", "BOM"]);
    expect(route("उड़ान 6E 2134 बेंगलुरु से हैदराबाद")).toEqual(["BLR", "HYD"]);
    expect(route("6E 2134 Mumbai - Delhi")).toEqual(["BOM", "DEL"]);
    expect(route("6E 2134 Abu Dhabi se Delhi")).toEqual(["AUH", "DEL"]);
  });
  it("codes with se work too, and codes still win", () => {
    expect(route("6E 2134 DEL se BOM")).toEqual(["DEL", "BOM"]);
    expect(route("6E 2134 DEL–BLR")).toEqual(["DEL", "BLR"]);
  });
  it("Goa has two airports, so it is not read; the passenger says which", () => {
    expect(route("SG 912 Delhi se Goa")).toBeNull();
    expect(placeNames().some((p) => p.name === "goa")).toBe(false);
  });
  it("the span points at the place names in the message", () => {
    const t = "6E 2134 दिल्ली से मुंबई ki flight";
    const p = parse(t);
    expect(at(t, p.from!.span)).toBe("दिल्ली");
    expect(at(t, p.to!.span)).toBe("मुंबई");
  });
  it("a route to a foreign city is read, and it is an international flight in scope (one end is in India)", () => {
    const p = parse("6E 17 Delhi se London ki flight cancel ho gayi hai");
    expect([p.from?.value, p.to?.value]).toEqual(["DEL", "LHR"]);
    const { form } = formFromParsed(p);
    expect(scopeOf(form)).toMatchObject({ inScope: true, international: true });
  });
});

describe("airlines", () => {
  it("named in Devanagari", () => {
    expect(parse("इंडिगो: आपकी उड़ान रद्द हुई").airline?.value).toBe("IndiGo");
    expect(parse("एयर इंडिया एक्सप्रेस: उड़ान में देरी").airline?.value).toBe("Air India Express");
    expect(parse("एयर इंडिया: उड़ान में देरी").airline?.value).toBe("Air India");
    expect(parse("आकासा एयर: उड़ान रद्द").airline?.value).toBe("Akasa Air");
    expect(parse("स्पाइसजेट: उड़ान रद्द").airline?.value).toBe("SpiceJet");
  });
  it("a Devanagari name typed on the confirm screen is the same airline for the scope check", () => {
    expect(canonicalAirline("इंडिगो")).toBe("IndiGo");
    expect(scopeOf({ from: "Delhi", to: "Mumbai", domestic: "", airline: "इंडिगो" }).inScope).toBe(true);
    // any airline is in scope; a Devanagari name is not an Indian carrier Praapya knows, so on an international flight it gets the 3.6.1 note
    expect(scopeOf({ from: "Delhi", to: "London", domestic: "", airline: "ब्रिटिश एयरवेज़" })).toMatchObject({ inScope: true, foreignCarrier: true });
    expect(scopeOf({ from: "Delhi", to: "London", domestic: "", airline: "इंडिगो" }).foreignCarrier).toBe(false);
  });
});

describe("reasons", () => {
  const reason = (t: string) => parse(t).reason?.value;
  it("the words before 'ke kaaran' and its spellings", () => {
    expect(reason("6E 2134 kharab mausam ke kaaran cancel ho gayi hai")).toBe("kharab mausam");
    expect(reason("Aapki flight 6E 2134 technical karanon se radd hui")).toBe("technical");
    expect(reason("6E 2134 Delhi se Mumbai, 06:00 baje, operational wajah se late hai")).toBe("operational");
  });
  it("the words after 'kaaran:'", () => {
    expect(reason("6E 2134 cancel ho gayi hai. Kaaran: operational.")).toBe("operational");
    expect(reason("उड़ान 6E 2134 रद्द। कारण: परिचालन कारण।")).toBe("परिचालन कारण");
  });
  it("Devanagari, before the marker, stopping at the sentence's own words", () => {
    expect(reason("आपकी फ्लाइट 6E 2134 दिल्ली से मुंबई, 13:10 को खराब मौसम के कारण कैंसिल हो गई है।")).toBe("खराब मौसम");
    expect(reason("आपकी उड़ान तकनीकी कारणों से रद्द है।")).toBe("तकनीकी");
  });
  it("no marker, no reason", () => {
    expect(reason("आपकी उड़ान 6E 2134 रद्द कर दी गई है।")).toBeUndefined();
  });
});

describe("a Hinglish reason is returned in the airline's words and is not turned into a cause", () => {
  it("the form keeps the airline's words; the engine reads weather in Hinglish as it reads it in English (outside the airline's control)", async () => {
    const { runMessage } = await import("../web/src/lib/pipeline");
    const ctx = { arrival: "2026-12-21T12:30", told: "2026-12-21T04:00", contact: "yes" as const, checkedIn: "yes" as const };
    const r = runMessage("Air India: AI 677 Delhi se Bengaluru ki flight 21 December ko 09:40 baje radd kar di gayi hai, kharab mausam ke kaaran.", today, ctx);
    expect(r.form.reason).toBe("kharab mausam");
    expect(r.decision.status).toBe("ok");
    if (r.decision.status !== "ok") return;
    const cash = r.decision.entitlements.find((e) => e.kind === "cash_compensation");
    // Before lib/reasonGloss.ts this was "conditional" (the English-only phrase lists could not read it). The English "bad weather" gives not_owed.
    expect(cash?.status).toBe("not_owed");
    const en = runMessage("Air India: AI 677 Delhi to Bengaluru flight on 21 December at 09:40 is cancelled due to bad weather.", today, ctx);
    if (en.decision.status !== "ok") return;
    expect(en.decision.entitlements.find((e) => e.kind === "cash_compensation")?.status).toBe(cash?.status);
  });
  it("a Hinglish reason the CAR does not list is still unclear, never no compensation", async () => {
    const { runMessage } = await import("../web/src/lib/pipeline");
    const ctx = { arrival: "2026-12-21T12:30", told: "2026-12-21T04:00", contact: "yes" as const, checkedIn: "yes" as const };
    const r = runMessage("Air India: AI 677 Delhi se Bengaluru ki flight 21 December ko 09:40 baje radd kar di gayi hai, takniki kharabi ke kaaran.", today, ctx);
    if (r.decision.status !== "ok") throw new Error("not ok");
    expect(r.decision.entitlements.find((e) => e.kind === "cash_compensation")?.status).toBe("conditional");
  });
});

describe("what the parser reads is shown back to the passenger", () => {
  it("a Hindi message fills the confirm form from its own words", () => {
    const t = "इंडिगो: आपकी उड़ान 6E 2134 दिल्ली से मुंबई, 20 दिसंबर को सुबह 06:00 बजे, तकनीकी कारणों से रद्द कर दी गई है।";
    const { form, sources } = formFromParsed(parse(t));
    expect(form).toMatchObject({ event: "cancellation", airline: "IndiGo", flightNumber: "6E 2134", from: "Delhi", to: "Mumbai", dep: "2026-12-20T06:00", reason: "तकनीकी" });
    expect(sources.event).toBe("message");
  });
});

describe("the aliases in data/iata.json", () => {
  const airports = iata.airports as Record<string, { city: string; aliases?: string[] }>;
  it("no alias belongs to two different places, and none is another city's name", () => {
    const seen = new Map<string, string>();
    for (const [code, a] of Object.entries(airports)) {
      for (const name of [a.city, ...(a.aliases ?? [])]) {
        const key = name.normalize("NFC").toLowerCase();
        const prior = seen.get(key);
        if (prior && prior !== code) expect(a.city, `${name} for ${prior} and ${code}`).toBe(airports[prior]!.city); // Goa is the one shared name
        seen.set(key, code);
      }
    }
  });
  it("an alias gives the airport's code, and a code stays a code", () => {
    expect(codeForCity("Bombay")).toBe("BOM");
    expect(codeForCity("मुंबई")).toBe("BOM");
    expect(codeForCity("Trivandrum")).toBe("TRV");
    expect(codeForCity("DEL")).toBe("DEL");
    expect(codeForCity("Nowhere")).toBe("Nowhere");
  });
  it("an Indian place is never given a foreign code or the other way round", () => {
    for (const [code, a] of Object.entries(airports)) for (const alias of a.aliases ?? []) expect(codeForCity(alias), alias).toBe(code);
  });
});

describe("the field-test messages", () => {
  const file = JSON.parse(readFileSync("fieldtest/messages.json", "utf8")) as { messages: { id: string; invented?: boolean; language?: string; airline: string }[] };
  it("every one is labelled invented, and the set covers the five airlines and the three ways of writing", () => {
    expect(file.messages.length).toBeGreaterThanOrEqual(15);
    expect(file.messages.length).toBeLessThanOrEqual(30);
    expect(file.messages.every((m) => m.invented === true)).toBe(true);
    expect(new Set(file.messages.map((m) => m.airline))).toEqual(new Set(["IndiGo", "Air India", "Akasa Air", "SpiceJet", "Air India Express"]));
    expect(new Set(file.messages.map((m) => m.language))).toEqual(new Set(["English", "Hinglish", "Hindi"]));
  });
});

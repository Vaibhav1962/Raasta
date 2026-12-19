// Hindi, romanised Hindi and Devanagari reasons: read as the English reasons the rules file already lists, and nothing else.
// The rules engine and the phrase lists in the rules file are not changed to make any message pass.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyCause, defaultRules } from "../rules";
import { emptyForm, formToFacts } from "../web/src/lib/form";
import { reasonHinglish } from "../web/src/lib/hinglish";
import { GLOSSES, readAs, reasonForEngine } from "../web/src/lib/reasonGloss";

const lists = defaultRules.cause_phrases;
const known = [...lists.outside_control, ...lists.airline_caused, ...lists.known_unclear].map((e) => e.phrase.toLowerCase());
const cls = (reason: string) => classifyCause(reason, defaultRules).class;

describe("every gloss points at a phrase the rules file already has", () => {
  it("the English side of each entry is in cause_phrases, so it can only land in an existing category", () => {
    for (const g of GLOSSES) expect(known, g.english).toContain(g.english.toLowerCase());
  });
  it("the rules file's lists are the ones they were: nothing was added to them to pass a message", () => {
    expect(lists.outside_control.length).toBe(19);
    expect(lists.airline_caused.length).toBe(0);
    expect(lists.known_unclear.length).toBe(16);
    const file = readFileSync("data/car-m-iv.json", "utf8");
    expect(file).not.toMatch(/mausam|मौसम|kohra|कोहरा|jokhim|जोखिम|takniki|तकनीकी/);
    expect(readFileSync("rules/cause.ts", "utf8")).not.toMatch(/[\u0900-\u097F]|mausam|gloss/i);
  });
  it("a Hindi reason gets exactly the class its English equivalent gets", () => {
    for (const g of GLOSSES) {
      // pick a sample from the entry's own pattern by testing the examples below
    }
    const pairs: [string, string][] = [
      ["kharab mausam", "weather"], ["खराब मौसम", "weather"], ["ghane kohre", "fog"], ["घने कोहरे", "fog"],
      ["hawai yatayat niyantran", "air traffic control"], ["हवाई यातायात नियंत्रण", "air traffic control"], ["एटीसी", "ATC"],
      ["suraksha jokhim", "security risk"], ["सुरक्षा जोखिम", "security risk"], ["sarkari aadesh", "government order"], ["प्राकृतिक आपदा", "natural disaster"], ["baadh", "flood"],
      ["takniki kharabi", "technical"], ["तकनीकी कारणों", "technical"], ["sanchalan sambandhi karan", "operational"], ["चालक दल की कमी", "crew"],
    ];
    for (const [hindi, english] of pairs) {
      expect(readAs(hindi), hindi).toContain(english);
      expect(cls(reasonForEngine(hindi)), hindi).toBe(cls(english));
    }
  });
});

describe("what the engine is given", () => {
  it("weather, fog, ATC and security risk in Hindi and Hinglish are outside the airline's control (CAR 1.5), as in English", () => {
    for (const r of ["kharab mausam", "मौसम खराब", "ghane kohre", "हवाई यातायात नियंत्रण", "hawai yatayat niyantran", "suraksha jokhim", "सुरक्षा जोखिम"]) expect(cls(reasonForEngine(r)), r).toBe("outside_control");
  });
  it("technical, operational and crew reasons are not in the CAR's list: unclear, as in English", () => {
    for (const r of ["takniki kharabi", "तकनीकी कारणों", "चालक दल की कमी", "परिचालन कारणों"]) expect(cls(reasonForEngine(r)), r).toBe("unclear");
  });
  it("'security reasons' is not 'security risk': it stays unclear in Hindi, as in English", () => {
    expect(cls("security reasons")).toBe("unclear");
    for (const r of ["सुरक्षा कारणों", "suraksha karanon"]) { expect(readAs(r)).toEqual([]); expect(reasonForEngine(r)).toBe(r); expect(cls(reasonForEngine(r))).toBe("unclear"); }
  });
  it("a reason that mixes an outside-control phrase with an airline-side one is unclear, as the engine decides", () => {
    expect(cls(reasonForEngine("mausam aur crew ki kami"))).toBe("unclear");
  });
  it("an English reason, an empty one and an unknown Hindi one reach the engine unchanged", () => {
    for (const r of ["operational reasons", "bad weather", "", "  ", "कुछ और"]) expect(reasonForEngine(r)).toBe(r.trim());
  });
  it("the passenger's own words stay, with what they were read as beside them", () => {
    expect(reasonForEngine("kharab mausam")).toBe("kharab mausam (read as: weather)");
    expect(reasonForEngine("सुरक्षा जोखिम")).toBe("सुरक्षा जोखिम (read as: security risk)");
  });
  it("only the facts sent to the engine carry it: the form keeps what was pasted", () => {
    const form = { ...emptyForm, reason: "kharab mausam" };
    expect(form.reason).toBe("kharab mausam");
    expect(formToFacts(form).reason).toBe("kharab mausam (read as: weather)");
    expect(formToFacts({ ...form, reason: "" }).reason).toBeNull();
  });
});

describe("reading the reason out of a Hindi message", () => {
  const reason = (t: string) => reasonHinglish(t)?.value;
  it("keeps 'ki' inside a reason, and still stops at the sentence around it", () => {
    expect(reason("स्पाइसजेट: आपकी फ्लाइट SG 8169 दिल्ली से मुंबई, 22 दिसंबर, 07:30 को चालक दल की कमी के कारण कैंसिल हो गई है।")).toBe("चालक दल की कमी");
    expect(reason("IndiGo: flight cancel ho gayi hai, crew ki kami ke kaaran.")).toBe("crew ki kami");
    expect(reason("आपकी उड़ान 6E 2134 के कारण रद्द है")).toBeUndefined();
  });
  it("existing readings are unchanged", () => {
    expect(reason("Air India: AI 677 Delhi se Bengaluru ki flight 21 December ko 09:40 baje radd kar di gayi hai, kharab mausam ke kaaran.")).toBe("kharab mausam");
    expect(reason("आपकी फ्लाइट AI 611 दिल्ली से कोलकाता, 21 दिसंबर, 13:10 को खराब मौसम के कारण कैंसिल हो गई है।")).toBe("खराब मौसम");
  });
});

describe("the field test", () => {
  it("keeps its note that the results are optimistic because the same author wrote the messages and the parser, and says which messages are invented", () => {
    const log = readFileSync("fieldtest/log.md", "utf8");
    expect(log).toMatch(/INVENTED/);
    expect(readFileSync("fieldtest/README.md", "utf8")).toMatch(/optimistic/i);
    expect(readFileSync("fieldtest/README.md", "utf8")).toMatch(/same person who wrote the parser/i);
  });
  it("the before-and-after logs are kept: 20 of 29 before, 29 of 29 after, for the same 29 invented messages", () => {
    expect(readFileSync("fieldtest/log-before-reason-phrases.md", "utf8")).toContain("20 of 29 (69%)");
    expect(readFileSync("fieldtest/log.md", "utf8")).toContain("29 of 29 (100%); disagreed 0");
  });
});

import { describe, expect, it } from "vitest";
import { LOW_CONFIDENCE, MAX_WIDTH, lowConfidenceWords, markWords, normalWord, scaleToMax, tidyOcrText } from "../web/src/lib/ocr";

describe("shrinking a screenshot before it is read", () => {
  it("never makes a picture bigger, and keeps its shape when it shrinks it to 1,600 px wide", () => {
    expect(MAX_WIDTH).toBe(1600);
    expect(scaleToMax(1080, 2400)).toEqual({ width: 1080, height: 2400 });
    expect(scaleToMax(1600, 900)).toEqual({ width: 1600, height: 900 });
    expect(scaleToMax(3200, 1800)).toEqual({ width: 1600, height: 900 });
    expect(scaleToMax(4000, 3000)).toEqual({ width: 1600, height: 1200 });
  });
});

describe("words the reader was unsure of", () => {
  const words = [
    { text: "Dear", confidence: 96 },
    { text: "Customer,", confidence: 91 },
    { text: "operat1onal", confidence: 41 },
    { text: "reasons", confidence: 88 },
    { text: "6E", confidence: 69 },
    { text: "2I34", confidence: 52 },
    { text: "|", confidence: 10 }, // a border or an icon, not a word
    { text: "x", confidence: 5 },
    { text: "cancelled.", confidence: 70 }, // exactly at the line: sure enough
  ];

  it("marks words below 70, normalised, and skips one-character scraps", () => {
    expect(LOW_CONFIDENCE).toBe(70);
    expect(lowConfidenceWords(words)).toEqual(["operat1onal", "6e", "2i34"]);
  });

  it("a stricter or looser line changes the marks", () => {
    expect(lowConfidenceWords(words, 50)).toEqual(["operat1onal"]);
    expect(lowConfidenceWords(words, 100)).toContain("customer");
  });

  it("normalises punctuation and case when comparing", () => {
    expect(normalWord("“Cancelled.”")).toBe("cancelled");
    expect(normalWord("₹10,000")).toBe("10,000");
    expect(normalWord("कैंसिल,")).toBe("कैंसिल");
  });
});

describe("tidying the text so a sentence reads whole", () => {
  it("joins single line wraps, keeps paragraph breaks, and trims", () => {
    expect(tidyOcrText("Dear Customer, due to\noperational reasons your\nflight 6E 2134\n\nPlease visit goindigo.in\n")).toBe(
      "Dear Customer, due to operational reasons your flight 6E 2134\n\nPlease visit goindigo.in",
    );
  });

  it("handles Windows line endings and runs of spaces", () => {
    expect(tidyOcrText("a  b\r\nc\r\n\r\nd")).toBe("a b c\n\nd");
  });

  it("empty or blank text stays empty", () => {
    expect(tidyOcrText("  \n \n")).toBe("");
  });
});

describe("marking uncertain words in what the passenger sees", () => {
  const low = ["operat1onal", "2i34"];

  it("flags only the uncertain words and keeps every space and break", () => {
    const pieces = markWords("due to operat1onal reasons,\nflight 6E 2I34.", low);
    expect(pieces.filter((p) => p.low).map((p) => p.text)).toEqual(["operat1onal", "2I34."]);
    expect(pieces.map((p) => p.text).join("")).toBe("due to operat1onal reasons,\nflight 6E 2I34.");
  });

  it("fixing a word clears its mark", () => {
    expect(markWords("due to operational reasons", low).some((p) => p.low)).toBe(false);
  });

  it("whitespace is never marked", () => {
    expect(markWords("a   b", ["a"]).filter((p) => p.low).map((p) => p.text)).toEqual(["a"]);
  });

  it("no uncertain words means no marks", () => {
    expect(markWords("hello world", []).some((p) => p.low)).toBe(false);
  });
});

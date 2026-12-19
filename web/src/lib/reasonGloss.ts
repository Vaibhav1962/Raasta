// Reasons written in Hindi, romanised Hindi (Hinglish) or Devanagari, read as the English reasons the rules file already
// lists. The rules engine and its phrase lists (data/car-m-iv.json, cause_phrases) are not touched and not extended: this
// only adds the English phrase the engine already knows beside the passenger's own words, so that "kharab mausam" reaches
// the engine as "kharab mausam (read as: weather)". A reason with no entry here reaches it unchanged, and is "unclear".
//
// The rule for an entry: it is added only where the English phrase it points to is the literal translation of the words,
// and that English phrase is in the rules file already (tests/reason-gloss.test.ts holds both). So a Hindi reason gets
// the category its English equivalent already gets, no more: "suraksha jokhim" is "security risk" (CAR 1.5), but
// "suraksha karan" ("security reasons") is not, and stays unclear, as "security reasons" does in English.

const W = "\\p{L}\\p{M}\\p{N}";
const word = (alts: string) => new RegExp(`(?<![${W}])(?:${alts})(?![${W}])`, "iu");

export interface Gloss {
  /** The Hindi, romanised or Devanagari words. */
  re: RegExp;
  /** A phrase in cause_phrases of the rules file, in one of its three lists. */
  english: string;
}

export const GLOSSES: Gloss[] = [
  // outside the airline's control (the CAR's own list, 1.5)
  { re: word("mausam|mosam|mausum|मौसम|मोसम|मौसमी"), english: "weather" },
  { re: word("kohra|kohre|kohara|kohare|कोहरा|कोहरे|कोहरें"), english: "fog" },
  { re: word("(?:havai|hawai|vayu|vaayu)\\s+(?:yatayat|yaatayaat|yaatayat)\\s+(?:niyantran|niyantaran|control)|हवाई\\s+यातायात\\s+नियंत्रण|वायु\\s+यातायात\\s+नियंत्रण|एयर\\s+ट्रैफिक\\s+कंट्रोल|एयर\\s+ट्रैफ़िक\\s+कंट्रोल"), english: "air traffic control" },
  { re: word("एटीसी"), english: "ATC" },
  { re: word("suraksha\\s+jokhim|surakshaa\\s+jokhim|सुरक्षा\\s+जोखिम|सिक्योरिटी\\s+रिस्क"), english: "security risk" },
  { re: word("sarkari\\s+aadesh|sarkari\\s+adesh|सरकारी\\s+आदेश"), english: "government order" },
  { re: word("prakritik\\s+aapda|prakritik\\s+apda|प्राकृतिक\\s+आपदा"), english: "natural disaster" },
  { re: word("baadh|badh|baarh|बाढ़|बाढ"), english: "flood" },
  // the airline's own side: not in the CAR's list, so these keep the answer "unclear", exactly as the English words do
  { re: word("takniki|takneeki|tekniki|तकनीकी|तकनिकी"), english: "technical" },
  { re: word("sanchalan|parichalan|operational|संचालन|परिचालन|ऑपरेशनल"), english: "operational" },
  { re: word("chalak\\s+dal|chaalak\\s+dal|चालक\\s+दल|क्रू|crew"), english: "crew" },
];

/** The English phrases the reason's words stand for, each once, in the order of GLOSSES. */
export function readAs(reason: string): string[] {
  const out: string[] = [];
  for (const g of GLOSSES) if (g.re.test(reason) && !out.includes(g.english)) out.push(g.english);
  return out;
}

/** What the engine is given as the reason: the passenger's words, and where they say something the rules file lists, what they read as. */
export function reasonForEngine(reason: string): string {
  const text = reason.trim();
  if (!text) return text;
  // English words the engine already reads (a reason that is English, or has an English phrase in it) need no help.
  const read = readAs(text).filter((p) => !new RegExp(`(?<![${W}])${p}s?(?![${W}])`, "iu").test(text));
  return read.length ? `${text} (read as: ${read.join(", ")})` : text;
}

import type { CauseResult, RulesFile } from "./types";

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole-word, case-insensitive, optional plural s. */
function phraseRegex(phrase: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(phrase)}s?(?![\\p{L}\\p{N}])`, "iu");
}

/**
 * Classifies the airline's stated reason from the fixed lists in the rules file.
 * Nothing the CAR does not clearly support becomes outside_control. Anything
 * unrecognised, empty, or mixing an outside-control phrase with an airline-side
 * phrase is unclear.
 */
export function classifyCause(reason: string | null | undefined, rules: RulesFile): CauseResult {
  const text = (reason ?? "").trim();
  const reasonGiven = text.length > 0;
  const lists = rules.cause_phrases;

  const matched = lists.outside_control
    .filter((e) => phraseRegex(e.phrase).test(text))
    .map((e) => ({ phrase: e.phrase, clauses: e.clauses, basis: e.basis, mapping: e.mapping }));

  const unclearHits = lists.known_unclear.filter((e) => phraseRegex(e.phrase).test(text));
  const unclearPhrases = unclearHits.map((e) => e.phrase);
  const mixed = matched.length > 0 && unclearHits.some((e) => e.conflicts_with_outside_control);

  const airlineCaused = lists.airline_caused.some((e) => phraseRegex(e.phrase).test(text));

  let cls: CauseResult["class"] = "unclear";
  if (mixed) cls = "unclear";
  else if (matched.length > 0) cls = "outside_control";
  else if (airlineCaused) cls = "airline_caused";

  return { class: cls, reasonGiven, matched, unclearPhrases, mixed };
}

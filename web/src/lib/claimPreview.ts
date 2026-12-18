// The claim letter as the sample result screen shows it: a real letter, built by the same code as the one a
// passenger sends, but with a placeholder name and no way to send it. Nothing here knows an airline's email address,
// and nothing here builds a mailto or Gmail link, on purpose (a test reads this file and the component to check).

import { chooseLetter, type ChosenLetter, type LetterInput } from "./letter";

/** The name in a preview letter. It is a placeholder, never a person's name. */
export const PREVIEW_NAME = "Sample Passenger";

export function previewLetter(input: Omit<LetterInput, "name">): ChosenLetter {
  return chooseLetter({ ...input, name: PREVIEW_NAME });
}

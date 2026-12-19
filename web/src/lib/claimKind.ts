/**
 * What a line on the screen rests on. Every claim line on the result, the counter card and "How it decides" carries one,
 * so a reader can tell a rule from a fact she gave, from Praapya's own advice, from outside evidence, and from a gap.
 *
 *   rule         comes from a paragraph of the DGCA rules (the paragraph opens under the line)
 *   message      a fact read from the airline's message, or one she entered on the Confirm screen
 *   suggestion   Praapya's own advice, plainly not a rule (the 15-day gap between letters)
 *   evidence     a fact from another source, shown as it is; it never changes any answer
 *   not_covered  the rules file has no paragraph on this
 */
export const CLAIM_KINDS = ["rule", "message", "suggestion", "evidence", "not_covered"] as const;
export type ClaimKind = (typeof CLAIM_KINDS)[number];

// What Praapya keeps on the passenger's device, and for how long. Pure functions, so a test can hold them to this.
//
//   Never kept: the pasted message, the screenshot, the text of a reply. The message lives in memory while the page is
//   open and is gone when it is closed. (An earlier version kept it, under "praapya.claim.v2": that key is deleted the
//   first time the page loads, so a message stored before is erased.)
//   Never kept either: the name typed for the letter, a phone number, an email address or a booking reference (PNR). No
//   field of the stored claim is for them, the name lives in memory only (typed again after the page is closed), and the
//   free-text fields that are kept (the reason, the flight number, the fare, the Case ID) are emptied if what they hold
//   looks like an email address or a phone number (`personal` below). tests/stored-data.test.ts holds all of this.
//   Kept: the facts read from the message (the confirm form), which of them came from the message or were typed, and the
//   follow-up record (which letters were sent and when, and the Case ID if one was typed).
//   For how long: 7 days after the last change. The one exception is a claim being followed (the first letter was marked
//   sent): its follow-up steps are 15 days apart, so it is kept 60 days after the last change, or the screen that shows
//   the next step would be empty before the next step is due. "Clear my data" removes everything at any time.
//   A record on Praapya's server (the claim ladder) holds an airline code and a step, nothing she wrote, and expires by
//   itself after 180 days; this page cannot delete it.

import type { Form, Sources } from "./form";
import type { LadderState } from "./ladder";
import type { ParsedMessage } from "./parseMessage";

export const KEY = "praapya.claim.v3";
/** Keys an earlier version wrote. They held the pasted message, so they are removed on load. */
export const OLD_KEYS = ["praapya.claim.v2"];

export const DRAFT_DAYS = 7;
export const FOLLOWED_DAYS = 60;
const DAY_MS = 86_400_000;

export interface SampleRef {
  dayId: string;
  passengerId: string;
}

/** Everything the claim holds in memory. The message is in memory only. */
export interface ClaimState {
  message: string;
  parsed: ParsedMessage | null;
  form: Form;
  sources: Sources;
  name: string;
  ladder: LadderState;
  /** The id of this claim's record on Praapya's server (the ladder), or "" if there is none. Not personal: a random key. */
  serverClaimId: string;
  sample: SampleRef | null;
  savedAt: string;
}

/** What is written down: the state without the message or the name, and with the parser's result cut to the one thing the screens ask of it. */
export type Stored = Omit<ClaimState, "message" | "name">;

/** An email address, or a run of ten or more digits (with spaces, dots, dashes or brackets between them), as a phone number is written. */
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE = /(?:\+?\d[\s().-]{0,2}){10,}/;
export const personal = (text: string): boolean => EMAIL.test(text) || PHONE.test(text);
const clean = (text: string): string => (personal(text) ? "" : text);

/** A parsed message with nothing left of the message in it (no value and no span): only that it was a flight message. */
export const bare = (p: ParsedMessage | null): ParsedMessage | null => (p ? { looksLikeFlightMessage: p.looksLikeFlightMessage } : null);

export const isFollowed = (s: Pick<ClaimState, "ladder" | "sample">): boolean => !s.sample && Boolean(s.ladder.sent.customer_care);

export const retentionDays = (s: Pick<ClaimState, "ladder" | "sample">): number => (isFollowed(s) ? FOLLOWED_DAYS : DRAFT_DAYS);

export function toStored(state: ClaimState, now: Date): Stored {
  const { message: _message, name: _name, ...rest } = state;
  const { reason, flightNumber, fare } = state.form;
  return {
    ...rest,
    form: { ...state.form, reason: clean(reason), flightNumber: clean(flightNumber), fare: clean(fare) },
    ladder: { ...state.ladder, caseId: clean(state.ladder.caseId) },
    parsed: bare(state.parsed),
    savedAt: now.toISOString(),
  };
}

/** The saved claim, or null when there is none, it is not readable, or it is older than its retention. */
export function fromStored(raw: string | null, blank: ClaimState, now: Date): ClaimState | null {
  if (!raw) return null;
  let saved: Partial<Stored>;
  try {
    saved = JSON.parse(raw) as Partial<Stored>;
  } catch {
    return null;
  }
  if (saved === null || typeof saved !== "object") return null;
  // A name written by an earlier version is not read back: the name is not kept.
  const merged: ClaimState = { ...blank, ...saved, message: "", name: "", parsed: bare(saved.parsed ?? null) };
  const age = now.getTime() - Date.parse(merged.savedAt);
  if (!Number.isFinite(age) || age < 0 || age > retentionDays(merged) * DAY_MS) return null;
  return merged;
}

/** Reads, expires and cleans storage, and returns the claim to start from. Never throws: storage can be blocked. */
export function loadClaim(storage: Pick<Storage, "getItem" | "removeItem"> & Partial<Pick<Storage, "setItem">>, blank: ClaimState, now: Date = new Date()): ClaimState {
  try {
    for (const k of OLD_KEYS) storage.removeItem(k);
    const raw = storage.getItem(KEY);
    const claim = fromStored(raw, blank, now);
    if (!claim && raw) storage.removeItem(KEY);
    // An entry from before the name stopped being kept: rewrite it without the name, keeping its date (so its retention does not restart).
    if (claim && raw && /"name"\s*:/.test(raw)) {
      const { name: _name, ...without } = JSON.parse(raw) as Record<string, unknown>;
      storage.setItem?.(KEY, JSON.stringify(without));
    }
    return claim ?? blank;
  } catch {
    return blank;
  }
}

/** Removes everything this page keeps about a claim (not the language choice). */
export function clearClaim(storage: Pick<Storage, "removeItem">): void {
  try {
    for (const k of [KEY, ...OLD_KEYS]) storage.removeItem(k);
  } catch {
    /* blocked storage has nothing to clear */
  }
}

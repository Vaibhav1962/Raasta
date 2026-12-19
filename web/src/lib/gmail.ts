// "Open in Gmail": which address goes in To, the link itself, and what happens when the letter is too long for a link.
// Praapya never sends anything. This builds an address that opens a Gmail compose window; the passenger reads the draft
// and presses Send herself. Nothing in this file fetches, submits or navigates.

import { airlineEntry } from "./directory";
import { gmailHref } from "./letter";

/** The rungs of the ladder that have a mailbox: customer care first, then the nodal officer, then the appellate authority. */
export type MailStage = "customer_care" | "nodal_officer" | "appellate_authority";

export interface Recipient {
  address: string;
  /** Where the address was read from, as data/airlines.json records it. Shown beside the button. */
  sourceUrl: string;
  checkedDate: string;
}

/**
 * The address for an airline and a rung, or null. An address is given only when data/airlines.json has one for that
 * airline and rung AND a source for it. A portal (Air India's customer care), a missing entry, a missing source and an
 * airline that is not in the file all give null. Nothing is guessed, derived from the airline's name or completed.
 */
export function recipientFor(airline: string, stage: MailStage): Recipient | null {
  const entry = airlineEntry(airline);
  if (!entry) return null;
  const box = stage === "customer_care" ? (entry.customer_care.kind === "email" ? entry.customer_care : null) : entry[stage];
  const address = box?.email?.trim();
  const sourceUrl = box?.source_url?.trim();
  if (!box || !address || !sourceUrl || !address.includes("@")) return null;
  return { address, sourceUrl, checkedDate: box.checked_date };
}

/** The airline's own website from the directory, for "no address on file, use the airline's website". */
export function airlineSite(airline: string): string | null {
  const w = airlineEntry(airline)?.website;
  return w ? `https://${w.replace(/^https?:\/\//, "")}` : null;
}

/**
 * The longest Gmail link (in characters) this app will open with the whole letter in it. Measured on 19 Dec 2026 with
 * scripts/gmail-limit-probe.mjs (signed out, filler text): Gmail's front end answers a compose link up to about 8,190
 * characters and refuses (HTTP 400) longer ones; a signed-out person is sent through the sign-in page, which carries the
 * link inside another, and that fails from about 7,000. 6,000 leaves a margin under the lower one. Chrome itself takes
 * 2 million. A claim letter is at most 899 characters (about 2,700 encoded), so this is reached only by a longer letter.
 */
export const SAFE_GMAIL_URL_LENGTH = 6000;

/** A sample's subject starts with this, so a sample letter that is sent by mistake says what it is. */
export const SAMPLE_SUBJECT_PREFIX = "[SAMPLE, do not send] ";

// Development only: see __DEV_GMAIL_TO__ in web/vite.config.ts. In a production build this is always "".
declare const __DEV_GMAIL_TO__: string | undefined;
export const DEV_GMAIL_TO: string = typeof __DEV_GMAIL_TO__ === "string" ? __DEV_GMAIL_TO__ : "";

export interface GmailPlan {
  /** What goes in To. Empty for a sample, and when there is no sourced address. */
  to: string;
  subject: string;
  /** The link to open. Over the limit it has only To and the subject, and `copyLetter` is true. */
  href: string;
  /** The whole letter would make a link longer than SAFE_GMAIL_URL_LENGTH. The letter is copied on the click instead. */
  copyLetter: boolean;
  /** The sourced address behind `to`, to show beside the button. Null for a sample, and when there is none. */
  recipient: Recipient | null;
  sample: boolean;
  /** To is the developer's own inbox (dev server only). */
  devOverride: boolean;
}

export function planGmail(args: {
  airline: string;
  stage: MailStage;
  subject: string;
  body: string;
  sample: boolean;
  /** The developer inbox. Defaults to the dev-only switch, which is "" everywhere else. A test passes its own. */
  devTo?: string;
}): GmailPlan {
  const devTo = (args.devTo ?? DEV_GMAIL_TO).trim();
  // A sample never gets an airline's address, whatever the directory holds.
  const recipient = args.sample ? null : recipientFor(args.airline, args.stage);
  const to = devTo || recipient?.address || "";
  const subject = args.sample ? SAMPLE_SUBJECT_PREFIX + args.subject : args.subject;
  const whole = gmailHref(to, subject, args.body);
  const copyLetter = whole.length > SAFE_GMAIL_URL_LENGTH;
  return { to, subject, href: copyLetter ? gmailHref(to, subject) : whole, copyLetter, recipient, sample: args.sample, devOverride: devTo !== "" };
}

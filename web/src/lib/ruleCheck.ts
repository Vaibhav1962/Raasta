// The one line on "How it decides" about DGCA's PDF: when it was last checked, and whether it was the same
// file the rules file was built from. "The same file" is all a matching hash can say. It never means the rules
// are right, and nothing here says so. If the status address is not set, or does not answer, or answers
// something unexpected, the line is simply not shown.

import { defaultRules } from "../../../rules";
import type { Lang } from "./format";

export type RuleCheck =
  | { kind: "same" | "differs"; checkedAt: string }
  | { kind: "failed"; checkedAt: string; lastOkAt?: string };

const HASH = /^[0-9a-f]{64}$/;
const validTime = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

/**
 * What the status endpoint's answer means for this page's rules file. The comparison is made here, against the hash
 * of the rules file this page ships with, so a page and a watcher built from different rules files cannot agree by accident.
 */
export function classify(value: unknown, rulesSha256: string): RuleCheck | null {
  const r = value as { status?: unknown; checkedAt?: unknown; lastSuccessAt?: unknown; sha256?: unknown } | null;
  if (!r || typeof r !== "object" || !validTime(r.checkedAt)) return null;
  if (r.status === "unreachable" || r.status === "bad_response") {
    return { kind: "failed", checkedAt: r.checkedAt, ...(validTime(r.lastSuccessAt) ? { lastOkAt: r.lastSuccessAt } : {}) };
  }
  if ((r.status === "same" || r.status === "changed") && typeof r.sha256 === "string" && HASH.test(r.sha256)) {
    return { kind: r.sha256 === rulesSha256 ? "same" : "differs", checkedAt: r.checkedAt };
  }
  return null;
}

/** The day in India, as people there write it: "19 Dec 2026". */
export function fmtChecked(iso: string, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === "hi" ? "hi-IN" : "en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(iso));
}

export async function fetchRuleCheck(url: string, rulesSha256: string, fetchImpl: typeof fetch = fetch.bind(globalThis), signal?: AbortSignal): Promise<RuleCheck | null> {
  try {
    const res = await fetchImpl(url, { method: "GET", signal });
    if (!res.ok) return null;
    return classify(await res.json(), rulesSha256);
  } catch {
    return null;
  }
}

const env = (import.meta as unknown as { env?: { VITE_RULE_STATUS_URL?: string } }).env;
/** Where the status is: VITE_RULE_STATUS_URL when set. Without it the page shows no line. */
export const RULE_STATUS_URL: string | undefined = env?.VITE_RULE_STATUS_URL || undefined;

export const RULES_SHA256 = String(defaultRules._meta.source_pdf_sha256 ?? "");

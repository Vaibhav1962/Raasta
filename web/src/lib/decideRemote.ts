// The decision from the server's /decide function, for the deployed page. The page sends the engine's own
// input (the confirmed Facts) and gets the engine's own output (a Decision). A failure of any kind, or an
// answer that is not trustworthy, throws, and the caller falls back to the engine in the browser, which is
// the same code. Nothing here stores or logs what it sends.

import type { Decision, Facts, RulesFile } from "../../../rules";

export interface DecideDeps {
  fetchImpl?: typeof fetch;
  /** How long to wait for the server before giving up, in ms. */
  timeoutMs?: number;
  signal?: AbortSignal;
}

export const DECIDE_WAIT_MS = 6000;

export class DecideFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DecideFailure";
  }
}

/** An answer is used only if it is the shape of a Decision for the rules this page ships with. */
export function checkAnswer(value: unknown, facts: Facts, rules: RulesFile): Decision {
  const d = value as Partial<Decision> | null;
  if (!d || typeof d !== "object") throw new DecideFailure("the server's answer is not an object");
  if (d.rulesVersion !== rules._meta.rules_version) throw new DecideFailure("the server uses a different rules version");
  if (d.status === "rejected") {
    if (!Array.isArray(d.missing) || !Array.isArray(d.invalid)) throw new DecideFailure("the server's rejection is malformed");
    return d as Decision;
  }
  if (d.status === "ok" && d.event === facts.event && Array.isArray(d.entitlements) && typeof d.derived === "object") return d as Decision;
  throw new DecideFailure("the server's answer is not a decision");
}

export async function decideRemote(url: string, facts: Facts, rules: RulesFile, deps: DecideDeps = {}): Promise<Decision> {
  const fetchImpl = deps.fetchImpl ?? (typeof fetch !== "undefined" ? fetch.bind(globalThis) : undefined);
  if (!fetchImpl) throw new DecideFailure("this page cannot reach a server");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? DECIDE_WAIT_MS);
  const onAbort = () => controller.abort();
  deps.signal?.addEventListener("abort", onAbort);
  try {
    const res = await fetchImpl(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(facts), signal: controller.signal });
    if (!res.ok) throw new DecideFailure(`the server answered ${res.status}`);
    return checkAnswer(await res.json(), facts, rules);
  } catch (e) {
    if (e instanceof DecideFailure) throw e;
    throw new DecideFailure(e instanceof Error ? e.message : "the server could not be reached");
  } finally {
    clearTimeout(timer);
    deps.signal?.removeEventListener("abort", onAbort);
  }
}

// Vite fills import.meta.env; the root typecheck (which also covers the tests) does not know its type.
const env = (import.meta as unknown as { env?: { VITE_DECIDE_URL?: string } }).env;
/** Where /decide is: VITE_DECIDE_URL when set. Without it the page uses the engine in the browser only. */
export const DECIDE_URL: string | undefined = env?.VITE_DECIDE_URL || undefined;

/** Which one answered, as the page shows it. */
export type Source = "server" | "browser" | "fallback";

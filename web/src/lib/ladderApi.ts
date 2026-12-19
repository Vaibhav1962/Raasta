// The page's side of the claim ladder (design/ladder.md). Four small calls to Praapya's own server, each started by
// something the passenger did, and none of them carries anything she wrote:
//   start   the airline's two-letter code and the ladder rung ("6E", "customer_care"), then the claim's id
//   event   the claim's id and one word: sent, paid, refused or more_info
//   read    the claim's id, getting back the seven public fields
//   demo    nothing: asks whether the server is in demo timing
// Nothing here sends a letter, reads one, or sends a name, an email address, a flight number, a reason or a pasted
// reply. Every call is best effort: a failure returns null or false, never an error, and never blocks the page.
// Without the four addresses (set when the page is built) there is no server record and the page works as before.

export const LADDER_STAGES = ["customer_care", "nodal_officer", "appellate_authority", "airsewa", "consumer_commission"] as const;
export type LadderStage = (typeof LADDER_STAGES)[number];
export type LadderWord = "sent" | "paid" | "refused" | "more_info";

/** The airline directory's names, and the two-character codes the claim record keeps. */
export const AIRLINE_CODES: Record<string, string> = { IndiGo: "6E", "Air India": "AI", "Akasa Air": "QP" };

export interface LadderUrls {
  create: string;
  read: string;
  start: string;
  event: string;
}

/** The record the server keeps: the seven public fields, as the read function returns them. */
export interface ServerClaim {
  claimId: string;
  airline: string;
  stage: LadderStage;
  createdAt: string;
  nextStepAt?: string;
  expiresAt: number;
}

export const LADDER_WAIT_MS = 6000;

const ID = /^[A-Za-z0-9_-]{22}$/;

export interface LadderApi {
  /** Makes the claim record and starts its ladder. null if the airline has no code, or anything fails. */
  start(airline: string, stage: LadderStage): Promise<string | null>;
  event(claimId: string, word: LadderWord): Promise<boolean>;
  read(claimId: string): Promise<ServerClaim | null>;
  /** True when the server says its waits are the 10-second demo ones. */
  demo(): Promise<boolean>;
}

export function ladderApi(urls: LadderUrls, fetchImpl: typeof fetch = fetch.bind(globalThis), timeoutMs = LADDER_WAIT_MS): LadderApi {
  async function call(url: string, init: RequestInit): Promise<{ status: number; body: unknown } | null> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, { ...init, signal: ctl.signal });
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        /* no body */
      }
      return { status: res.status, body };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  const post = (url: string, payload: unknown) => call(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });

  return {
    async start(airline, stage) {
      const code = AIRLINE_CODES[airline];
      if (!code) return null;
      const made = await post(urls.create, { airline: code, stage });
      const id = (made?.body as { claimId?: unknown } | null)?.claimId;
      if (made?.status !== 201 || typeof id !== "string" || !ID.test(id)) return null;
      const started = await post(urls.start, { claimId: id });
      // 202 started (or already started). The record exists either way, so the id is kept.
      return started?.status === 202 ? id : null;
    },
    async event(claimId, word) {
      if (!ID.test(claimId)) return false;
      return (await post(urls.event, { claimId, event: word }))?.status === 202;
    },
    async read(claimId) {
      if (!ID.test(claimId)) return null;
      const r = await call(`${urls.read}?id=${encodeURIComponent(claimId)}`, { method: "GET" });
      return r?.status === 200 ? asServerClaim(r.body) : null;
    },
    async demo() {
      const r = await call(urls.start, { method: "GET" });
      return r?.status === 200 && (r.body as { demo?: unknown } | null)?.demo === true;
    },
  };
}

/** Keeps only what the page uses, and only if it is the right shape. */
export function asServerClaim(v: unknown): ServerClaim | null {
  const o = v as Partial<ServerClaim> | null;
  if (!o || typeof o !== "object") return null;
  if (typeof o.claimId !== "string" || !ID.test(o.claimId) || typeof o.airline !== "string" || typeof o.createdAt !== "string") return null;
  if (typeof o.stage !== "string" || !(LADDER_STAGES as readonly string[]).includes(o.stage) || typeof o.expiresAt !== "number") return null;
  const next = typeof o.nextStepAt === "string" && !Number.isNaN(Date.parse(o.nextStepAt)) ? { nextStepAt: o.nextStepAt } : {};
  return { claimId: o.claimId, airline: o.airline, stage: o.stage as LadderStage, createdAt: o.createdAt, expiresAt: o.expiresAt, ...next };
}

// Vite fills import.meta.env; the root typecheck (which also covers the tests) does not know its type.
const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
/** The four addresses, from the build's settings. Without all four there is no server record. */
export const LADDER_URLS: LadderUrls | undefined =
  env?.VITE_CLAIM_CREATE_URL && env.VITE_CLAIM_READ_URL && env.VITE_LADDER_START_URL && env.VITE_LADDER_EVENT_URL
    ? { create: env.VITE_CLAIM_CREATE_URL, read: env.VITE_CLAIM_READ_URL, start: env.VITE_LADDER_START_URL, event: env.VITE_LADDER_EVENT_URL }
    : undefined;
export const LADDER_API: LadderApi | undefined = LADDER_URLS ? ladderApi(LADDER_URLS) : undefined;

/** The page's own word for what a reply was, as the server's. */
export const WORD_FOR_REPLY = { paid: "paid", refused: "refused", more_info: "more_info" } as const satisfies Record<string, LadderWord>;

/** "Praapya's record" line, in words. `demo` shows the time to the second, since the waits are seconds. */
export function dueText(iso: string, lang: "en" | "hi", demo: boolean): string {
  const locale = lang === "hi" ? "hi-IN" : "en-IN";
  const d = new Date(iso);
  return demo
    ? new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }).format(d)
    : new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(d);
}

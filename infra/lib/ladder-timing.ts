// How long the claim ladder waits. No CDK imports, so a test can load it.
// Default: the real 15-day gap between rungs. Deployed with RAASTA_LADDER_DEMO=1 the waits are seconds, so a claim
// can be watched moving on camera. It is set when the stack is deployed and cannot be changed by a caller.

export interface LadderTiming {
  demo: boolean;
  /** How long to wait for the airline's reply before the next rung is ready. */
  gapSeconds: number;
  /** How long to wait for the passenger to say she sent the next letter before the claim lapses. */
  waitSentSeconds: number;
  /** The whole execution is stopped after this long, however it got there. */
  executionTimeoutSeconds: number;
}

export const REAL: LadderTiming = { demo: false, gapSeconds: 15 * 86_400, waitSentSeconds: 20 * 86_400, executionTimeoutSeconds: 200 * 86_400 };
export const DEMO: LadderTiming = { demo: true, gapSeconds: 10, waitSentSeconds: 120, executionTimeoutSeconds: 3_600 };

export function ladderTiming(env: Record<string, string | undefined> = process.env): LadderTiming {
  const v = env.RAASTA_LADDER_DEMO;
  if (v === undefined || v === "" || v === "0") return REAL;
  if (v === "1") return DEMO;
  throw new Error('RAASTA_LADDER_DEMO must be 1 (demo timing) or unset');
}

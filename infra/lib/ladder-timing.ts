// How long the claim ladder waits. No CDK imports, so a test can load it.
// Default: the real 15-day gap between rungs. Deployed with PRAAPYA_LADDER_DEMO=1 the waits are seconds, so a claim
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
  const v = env.PRAAPYA_LADDER_DEMO;
  if (v === undefined || v === "" || v === "0") return REAL;
  if (v === "1") return DEMO;
  throw new Error('PRAAPYA_LADDER_DEMO must be 1 (demo timing) or unset');
}

/** The most executions that may run at once. Default 200; PRAAPYA_LADDER_MAX_RUNNING sets it, 1 to 1000. */
export function ladderCap(env: Record<string, string | undefined> = process.env): number {
  const v = env.PRAAPYA_LADDER_MAX_RUNNING;
  if (v === undefined || v === "") return 200;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 1000) throw new Error("PRAAPYA_LADDER_MAX_RUNNING must be a whole number from 1 to 1000");
  return n;
}

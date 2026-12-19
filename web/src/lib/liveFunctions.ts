/**
 * Which of Praapya's AWS functions this copy of the page can actually call. Read from the addresses the build was given
 * (the VITE_* variables), the same ones the page uses to make the calls, so the "Built on AWS" panel never says a
 * function is live when the page has no address for it. A static copy with none set lists none.
 *
 * The follow-up needs all four of its addresses (make, read, start, event), exactly as lib/ladderApi.ts requires.
 * The development server's own /api/audio and /api/metar are not AWS and are not counted here.
 */
export type LiveFunctionId = "decide" | "audio" | "weather" | "followup" | "ruleStatus";

export const LIVE_FUNCTION_IDS: readonly LiveFunctionId[] = ["decide", "audio", "weather", "followup", "ruleStatus"];

type Env = Record<string, string | undefined> | undefined;

export function liveFunctions(env: Env): LiveFunctionId[] {
  const set = (name: string) => Boolean(env?.[name]);
  const live: LiveFunctionId[] = [];
  if (set("VITE_DECIDE_URL")) live.push("decide");
  if (set("VITE_AUDIO_URL")) live.push("audio");
  if (set("VITE_METAR_URL")) live.push("weather");
  if (["VITE_CLAIM_CREATE_URL", "VITE_CLAIM_READ_URL", "VITE_LADDER_START_URL", "VITE_LADDER_EVENT_URL"].every(set)) live.push("followup");
  if (set("VITE_RULE_STATUS_URL")) live.push("ruleStatus");
  return live;
}

/** The build's own settings, read the way the other lib files read them. */
export const LIVE_FUNCTIONS: LiveFunctionId[] = liveFunctions((import.meta as unknown as { env?: Record<string, string | undefined> }).env);

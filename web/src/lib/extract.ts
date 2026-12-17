// The model adapter's front door. MODEL_PROVIDER=none: the pattern parser reads the message.
// Bedrock and Gemini slot in here later, only when the owner says access works, and any
// error or timeout must fall back to this parser.

import { parseMessage, type ParsedMessage, type Today } from "./parseMessage";

export type Provider = "none" | "bedrock" | "gemini";
export const PROVIDER: Provider = "none";

export function deviceToday(): Today {
  const d = new Date();
  return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() };
}

export async function extractFields(message: string, today: Today = deviceToday()): Promise<ParsedMessage> {
  return parseMessage(message, today);
}

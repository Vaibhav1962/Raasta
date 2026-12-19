// The scheduled entry: EventBridge Scheduler calls this once a day. Its role can call dynamodb:GetItem and
// dynamodb:PutItem on the one RuleWatch table and write its own log group, and nothing else.
// The address and the expected hash come from the rules file at deploy time (see infra/lib/backend-stack.ts).
import { dynamoWatchStore, isSha256, runCheck } from "./rule-watch";

export const handler = async (): Promise<{ status: string }> => {
  const url = process.env.SOURCE_URL ?? "";
  const expectedSha256 = process.env.EXPECTED_SHA256 ?? "";
  // The function fetches only the DGCA address the rules file names, never one a caller could supply (it has no caller).
  if (!/^https:\/\/www\.dgca\.gov\.in\//.test(url)) throw new Error("SOURCE_URL must be an https://www.dgca.gov.in/ address");
  if (!isSha256(expectedSha256)) throw new Error("EXPECTED_SHA256 must be a SHA-256 in lower-case hex");
  const record = await runCheck({ store: dynamoWatchStore(process.env.TABLE_NAME ?? ""), url, expectedSha256 });
  // One line, public facts only: the outcome and the size.
  console.log(`rule-watch status=${record.status} bytes=${record.bytes ?? "none"} failures=${record.consecutiveFailures}`);
  return { status: record.status };
};

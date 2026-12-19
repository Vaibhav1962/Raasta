// POST {claimId}: start the claim's ladder. GET: is the server in demo timing. Its role can call dynamodb:GetItem on
// the claims table, and states:StartExecution and states:ListExecutions on the one state machine. See backend/ladder-api.ts.
import { dynamoStore } from "./claims";
import { settingsFrom, sfnMachine, startHandler } from "./ladder-api";

const { timing, maxRunning } = settingsFrom(process.env);
export const handler = startHandler({ claims: dynamoStore(process.env.TABLE_NAME ?? ""), machine: sfnMachine(process.env.MACHINE_ARN ?? ""), timing, maxRunning });

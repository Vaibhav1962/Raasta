// POST {claimId, event}: hand one word to the execution that is waiting for it. Its role can call dynamodb:GetItem on
// the claims table and states:SendTaskSuccess (which AWS lets us grant only on "*"). See backend/ladder-api.ts.
import { dynamoWaits, eventHandler, sfnTasks } from "./ladder-api";

export const handler = eventHandler({ waits: dynamoWaits(process.env.TABLE_NAME ?? ""), tasks: sfnTasks() });

// The task the claim ladder's state machine calls. Its role can call dynamodb:UpdateItem on the claims table and
// nothing else (and write its own log group). See backend/ladder.ts.
import { dynamoStepStore, ladderStepHandler } from "./ladder";

export const handler = ladderStepHandler({ store: dynamoStepStore(process.env.TABLE_NAME ?? "") });

// POST: make a claim. The role of this function can call dynamodb:PutItem on the claims table and nothing else.
import { createClaimHandler, dynamoStore } from "./claims";

export const handler = createClaimHandler({ store: dynamoStore(process.env.TABLE_NAME ?? "") });

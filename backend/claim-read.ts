// GET ?id=…: read a claim. The role of this function can call dynamodb:GetItem on the claims table and nothing else.
import { dynamoStore, readClaimHandler } from "./claims";

export const handler = readClaimHandler({ store: dynamoStore(process.env.TABLE_NAME ?? "") });

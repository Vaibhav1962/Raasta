// GET: when the DGCA PDF was last checked, and what it hashed to. The role of this function can call
// dynamodb:GetItem on the RuleWatch table and nothing else. It checks nothing itself.
import { dynamoWatchStore, ruleStatusHandler } from "./rule-watch";

export const handler = ruleStatusHandler({ store: dynamoWatchStore(process.env.TABLE_NAME ?? "") });

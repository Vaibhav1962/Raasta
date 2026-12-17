// `npm run fieldtest`: runs every message in messages.json and writes log.md and results.json.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { renderLog, runFieldCase, summarise, validateMessages, type FieldMessage } from "../web/src/lib/fieldtest";

const dir = __dirname;

it("runs the field test and writes the log", () => {
  const file = JSON.parse(readFileSync(join(dir, "messages.json"), "utf8")) as { messages: FieldMessage[] };
  const errors = validateMessages(file.messages);
  expect(errors, errors.join("\n")).toEqual([]);
  const results = file.messages.map(runFieldCase);
  writeFileSync(join(dir, "results.json"), JSON.stringify({ summary: summarise(results), results }, null, 2) + "\n");
  writeFileSync(join(dir, "log.md"), renderLog(results));
  console.log(`field test: ${results.length} messages; log written to fieldtest/log.md`);
});

# Rule-change watcher: design (not built)

Status: design only, written 18 Dec 2026. Nothing below is deployed except the throwaway probe described under "What was tested".

## Goal
Tell the owner when the DGCA CAR PDF that `data/car-m-iv.json` was built from changes, so the rules file is not silently out of date. The watcher only records and flags. It never edits the rules file and never changes an answer.

## What was tested (18 Dec 2026)
| Where | Result |
|---|---|
| This machine, `curl`, 4 fetches of the CAR PDF | 200, `application/pdf`, 285,108 bytes, 0.2 to 1 s, SHA-256 identical every time |
| A throwaway Lambda (Node 24, us-east-1, outside any VPC), 3 invocations | 200, same 285,108 bytes, 0.3 to 1.1 s, SHA-256 identical every time |
| DGCA home page, both places | 200, 10 to 12 s, 422,921 bytes every time, but the three Lambda fetches gave **three different hashes** (the page is dynamic; I did not hash it locally) |

- The PDF's SHA-256 is `3b4b5084…fa3ff4a`, **equal to `source_pdf_sha256` already recorded in the rules file**. So as of today the rules file matches DGCA's PDF at that address.
- The PDF address answers with no `Content-Length`, `ETag` or `Last-Modified`, so a conditional request (`If-None-Match`) is not possible. The whole 285 KB is downloaded each time.
- The home page cannot be hashed (it changes on every load). Only the PDF is watched.
- Earlier note (17 Dec): requests from the build machine had timed out. Today they work. Reachability is therefore not guaranteed.
- The probe left behind: Lambda `raasta-probe-tmp` and role `raasta-probe-tmp-role` (no permissions, no logs). Not deleted, because of the standing rule not to delete anything in AWS. Safe to remove.

## Pieces
- **Schedule**: one recurring EventBridge schedule, daily at 02:30 UTC (08:00 IST). I would use EventBridge Scheduler (the service on book page 15) rather than a scheduled rule: same price, and it has retries and a dead-letter option. A rule also works; say which.
- **Lambda `RuleWatch`** (Node 24, no function URL, own role). Steps:
  1. `fetch` the PDF address with a 40 s timeout and a 5 MB cap.
  2. Check it is a PDF: status 200, `content-type` application/pdf, begins with `%PDF-`, between 50 KB and 5 MB. Anything else is `bad_response`, never `changed` (a 200 error page would otherwise look like a rule change).
  3. SHA-256 of the bytes.
  4. Compare with the stored hash. The first run has no stored hash and compares with the rules file's `source_pdf_sha256`, passed in as an environment variable at deploy time.
  5. Write the result. Nothing is sent anywhere.
- **Table `RuleWatch`** (DynamoDB, on demand): partition key `docId`.
  - One current item `car-m-iv`: `sha256`, `bytes`, `checkedAt`, `status` (`same`, `changed`, `unreachable`, `bad_response`), `consecutiveFailures`, `changedAt`.
  - One history item per change, `car-m-iv#<time>`: old and new hash, size. No TTL (there will be very few).
- **Role** (least privilege): log write to its own log group, `dynamodb:GetItem` and `dynamodb:PutItem` on the `RuleWatch` table only. No other service.
- **Cost**: one invocation a day, about 1 to 12 s: inside the Lambda free tier. DynamoDB and Scheduler: cents or nothing. Expected total about $0.

## Telling the owner (needs a decision, not built)
The record alone tells nobody. Options, cheapest first:
1. Read it in the DynamoDB console when asked. Free, manual.
2. A CloudWatch metric `RuleChanged` with an alarm (see the metrics design), which shows on the dashboard. No new service.
3. One email to the owner's verified inbox through SES (on page 15). Needs `ses:SendEmail` limited to that one address, which is the only place this design would send anything.
4. A line on the "How it decides" page: "Rules last compared with DGCA's PDF on <date>: unchanged". Needs a small read-only endpoint.

## Limits and risks
- **A hash says "something changed", not what.** A re-saved PDF with the same text (new metadata) changes the hash too. After an alert the owner still has to read the new PDF. Comparing extracted text would cut false alarms but adds a PDF library; not proposed.
- **The watcher is blind to a new revision published at a different address.** The address holds one `attachId`. If DGCA uploads Rev. 5 under a new id, this address may keep serving Rev. 4 and the hash will not move. A second signal (the CAR listing page) is a dynamic portal I did not test; I do not know if it can be watched.
- **DGCA may block or slow Lambda addresses later.** It worked three times from Lambda today; that is no promise. Three failures in a row (`consecutiveFailures` of 3) should raise the alarm.
- **Politeness**: one request a day with a plain user agent that does not pretend to be a person is fine; no faster.
- **Not testable before building**: the change path against real DGCA (I would test it by seeding a wrong stored hash and by a unit test with a fake fetch), long-run availability, and what happens when the PDF address is retired.

## Needs approval before building
EventBridge Scheduler (or a rule), one Lambda, one DynamoDB table, and which of the four ways of telling the owner.

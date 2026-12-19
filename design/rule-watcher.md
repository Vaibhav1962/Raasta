# Rule-change watcher

Status: built 19 Dec 2026 (decisions below). The first sections are the 18 Dec design and test notes; "What was built" says where the build differs from them. Deployed to `PraapyaBackend` on 19 Dec 2026.

## What was built (19 Dec 2026)
- **Schedule**: EventBridge Scheduler, `cron(30 2 * * ? *)` UTC (08:00 IST), two retries, a role that may invoke the one function.
- **Lambda `RuleWatch`** (`backend/rule-watch-run.ts`, logic in `backend/rule-watch.ts`), no function URL. Role: its own log group, `dynamodb:GetItem` and `dynamodb:PutItem` on the `RuleWatch` table. The address and the expected hash are set at deploy time from `data/car-m-iv.json` (`source_url`, `source_pdf_sha256`); the function refuses any address that is not `https://www.dgca.gov.in/`.
- **Compared with the rules file's hash, always**, not with the last stored hash (the first design compared with the stored one). So "same" always means "the same file the rules file records", and a new rules file plus a redeploy resets the baseline.
- **Table `RuleWatch`** (on demand, kept if the stack is deleted): one item per document, `docId = car-m-iv`, holding `status`, `checkedAt`, `expectedSha256`, `sha256`, `bytes`, `lastSuccessAt`, `changedAt`, `consecutiveFailures`. **No history item per change** (dropped from the design: the record keeps the last result and when a different file was first seen; nothing more is needed to show the line).
- **Lambda `RuleStatus`** (`backend/rule-status.ts`), a public GET function URL, role `dynamodb:GetItem` on the same table only. It checks nothing and returns `status`, `checkedAt`, `lastSuccessAt`, `sha256`, `expectedSha256`, `bytes`. This is the "small read-only endpoint" the design said option 4 needed; it is a second function so that the public one cannot write.
- **The page**: one line in step 3 of "How it decides", English and Hindi. The page compares the recorded hash with the hash of the rules file it ships with. Wording: "the same file" or "not the same file", plus a failure line with the last good day. It never says the rules are correct, and a test checks the strings for such words. It is set through `VITE_RULE_STATUS_URL`; without it, or if the endpoint fails or answers something unexpected, no line is shown.
- **Not built, by decision**: no email (SES), no alarm, no CloudWatch metric for the watcher. The record is read on the page or in the DynamoDB console.
- **Tests**: `tests/rule-watch.test.ts` (same, changed, `changedAt` handling, 200 error pages, wrong type, too small, too large and not read to the end, 403/503, network error, timeout, failure carrying the last good result, one request to one address, a failed write throwing, the public view, the DynamoDB mapping, the role statements in the stack, the page's classification and wording).

## Checked live after the deploy (19 Dec 2026)
- One manual invoke of `RuleWatch`: fetched the PDF from the Lambda, 285,108 bytes, status `same`, hash equal to the rules file's. The record was written and the `RuleStatus` endpoint returned it (200), with CORS only for the allowed origins.
- The schedule exists and is `ENABLED`. **Not yet seen: a run started by the schedule itself** (the first is due at 02:30 UTC on 20 Dec).
- **Not done:** the hosted page's build needs `VITE_RULE_STATUS_URL` set to the `RuleStatusEndpoint` output; this account has no Amplify app that the CLI can see, so it was not set. Until it is, the hosted page shows no line. The line itself was tested as code, not looked at in a browser.

## Limits of what is built
- **"The same file" is all a match says.** It does not say the rules are correct, complete or verified; most clauses are still marked unverified. A different hash does not say what changed or whether it matters, and a re-saved PDF with the same text also changes the hash.
- **One address.** If DGCA publishes a new revision at a new address and leaves this one up, the watcher keeps saying "same". The CAR listing page was not tested and is not watched.
- **A failed check is shown as a failed check, never as "changed".** Three days of failure is only visible on the page as a failure line; nothing tells the owner.
- **Nobody is told.** With no email and no alarm, a change is seen only when someone opens the page or the table. This is the decision, not an oversight.
- **Only after the schedule has run.** Until the first run (02:30 UTC the day after deploy, or a manual invoke) there is no record and the page shows no line.
- **The baseline moves only on deploy.** The expected hash is read from the rules file when the stack is deployed. If the rules file is changed and the stack is not redeployed, the watcher compares with the old hash while the page compares with the new one; the page's own comparison is what decides what it shows.
- **The page's line is cached by nothing but the browser**: it is read each time the page opens.
- **Not testable before deploying, and what was not tested against real DGCA from the Lambda in its final form**: the change path (covered by unit tests with a fake fetch, not by DGCA serving a different file), long-run availability, and what happens when the address is retired.

---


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
- The probe left behind: Lambda `praapya-probe-tmp` and role `praapya-probe-tmp-role` (no permissions, no logs). Both were deleted on 19 Dec 2026 on the owner's instruction, and the deletion was confirmed (no such function, no such role).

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

## Approved 19 Dec 2026
EventBridge Scheduler, one watcher Lambda, one DynamoDB table, option 4 only (the line on the page). No email.

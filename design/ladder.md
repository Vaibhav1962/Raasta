# Claim ladder on Step Functions

Status: approved 19 Dec 2026 with the answers under "Decisions" at the end; being built in three steps (machine and `LadderStep`, then `LadderStart` and `LadderEvent`, then the page). What is built and deployed is in the git log and the build report, not here. Prices are from memory of AWS's published ones, not re-checked.

## What it is for, and what it is not
The five steps already exist in the page (`web/src/lib/ladder.ts`, `STEP_ORDER`, 15-day gaps that are Raasta's reminders, not legal deadlines): customer care, nodal officer, appellate authority, AirSewa, consumer commission. Today they live only on the device. The state machine keeps a server copy of **where each claim is and when its next step is due**, moves it on its own clock, and can be watched in the console. **It sends nothing, to anyone, ever.** The passenger sends every letter herself and tells the page she did. Nobody is reminded: she sees "ready" when she opens the page. A real reminder needs an address to send it to (personal data) and a sender (SES); neither is proposed.

## The machine
One **Standard** state machine, one execution per claim, execution name = claim id (so a second start for the same claim is refused). Input: `{claimId, airline, gapSeconds}`, no personal data. Per stage *s* (customer care, nodal, appellate, AirSewa), four states:
1. `Sent_s` writes stage and the due time (now + gap).
2. `WaitReply_s`: a task-token wait with **`TimeoutSecondsPath = gapSeconds`**. Event `paid` goes to `Resolved` (due time removed, execution ends). `refused` goes to `Ready_s` now. `more_info` goes back to `WaitReply_s` with a fresh gap (the same rule as `dueFor` in `ladder.ts`). No event inside the gap: the timeout is caught and goes to `Ready_s`.
3. `Ready_s` (the next step may be sent).
4. `WaitSent_s+1`: task-token wait for event `sent` (or `paid`), timeout 20 days, then `Lapsed` (execution ends; the page still works). Then `Sent_s+1`.

The last stage (consumer commission) has no gap: `Sent` then `Filed`. About 28 states, generated in the CDK from the stage list, with the page's names, so the console graph reads like the ladder.

**Deviation from your brief: a bare Wait state is not used.** A Wait cannot be cut short by a reply, so a claim that is paid or refused on day 3 would sit until day 15. The token wait with a timeout is a wait *and* an exit in one state. A Wait would work only inside a Parallel with a token wait, which is more states for the same result.

**EventBridge Scheduler: not used.** It earns its place only when something must be *woken* and told to *notify*. Here nothing is sent, and a per-claim schedule would still need a cancel on reply and a Lambda to wake. The timeout does the job with no extra part. Revisit only if a reminder channel is ever approved.

## Claims table
No new table, no new personal data. Executions write only the seven fields (`claimId`, `airline`, `stage`, `createdAt`, `nextStepAt`, `cases`, `expiresAt`): `stage` and `nextStepAt` as above (absent when finished), and `expiresAt` pushed to now + 180 days at each move so a claim cannot expire under a waiting execution. **Decided:** the callback needs the task token stored, in a single internal attribute `wait = {token, kind}` on the same item, never returned: `ClaimRead` already projects only the seven fields, and a test proves the token cannot appear in any response. The documented field list (`backend/claims.ts`) is now "seven public fields and one internal one".

## Demo mode
`gapSeconds` is set at deploy: default **1,296,000 (15 days)**; `RAASTA_LADDER_DEMO=1 cdk deploy` makes it **10** (and the 20-day wait 120 s). The page cannot ask for either, so a real claim cannot be shortened by a caller. **When the server is in demo mode the page shows a visible badge, "Demo timing: waits are 10 seconds"**; the server reports it through a GET on `LadderStart` (`{demo: true|false}`). On camera: start a claim, watch `Sent` then `WaitReply` in the console, press "Airline replied" in the page or let 10 s pass, watch `Ready` and the Claims item change. Flipping modes is a 90-second redeploy. (A second, always-on demo machine would avoid that but would let anyone start a 10-second claim; not proposed.)

## Limits on starting (step 2)
`LadderStart` and `LadderEvent` check every input (claim id shape, closed event list, body size, method) before touching anything. The machine has an **overall execution timeout** (200 days; 1 hour in demo), so no execution lives forever, including a claim stuck in `more_info` loops. `LadderStart` also keeps a **cap on running executions** (default 200, set at deploy): it counts the machine's running executions and refuses a start with 503 at the cap. The count is not atomic, so under a burst the cap can be exceeded by a few; it is a brake, not a wall. Reserved concurrency is not possible here (account quota).

## Built so far (19 Dec 2026)
Step 1 is deployed in demo mode (10-second gap, 120-second send-wait) and was driven from the CLI through: all five rungs with no reply, paid, refused, more info, a word the wait does not take, a claim that does not exist, and a lapse. Every failure goes through a `Cleanup` state that clears the token before `Failed` (found live: the first deploy left a stale token after a wrong word). The execution graph is at the machine's page in the Step Functions console; it was not looked at from here, only read back as execution history.

Step 2 (deployed, tested over HTTP) and step 3 (page, tested against the deployed server with the page's own client): starting the same claim twice answers 202 both times and makes **one** execution (Step Functions treats a repeat start with identical input as the same start); a start after the execution has finished is refused with 409. The cap was tested with fakes only (default 200, so not reached live). The hosted page is not wired yet: it needs the four addresses (`VITE_CLAIM_CREATE_URL`, `VITE_CLAIM_READ_URL`, `VITE_LADDER_START_URL`, `VITE_LADDER_EVENT_URL`) in the Amplify settings. **The deployed stack is currently in demo timing** (10-second gaps); a plain `cdk deploy` without `RAASTA_LADDER_DEMO=1` puts the real 15 days back. The dashboard has one ladder widget (executions per day) and the three ladder functions on the failures chart.

## Parts
| Part | What | Role (least privilege) |
|---|---|---|
| `LadderStep` Lambda | the only task: ops `sent`, `register` (stores the token), `ready`, `done`; writes the Claims item | its log group; `dynamodb:UpdateItem` on Claims, conditional on the item existing |
| `LadderStart` Lambda (public POST URL) | `{claimId}` in, starts the execution | its log group; `GetItem` on Claims; `states:StartExecution` on this machine |
| `LadderEvent` Lambda (public POST URL) | `{claimId, event}`, `event` one of `sent`, `paid`, `refused`, `more_info`; checks `wait.kind` allows it, calls `SendTaskSuccess`; 409 if the claim is not waiting | its log group; `GetItem` on Claims; `states:SendTaskSuccess` (**AWS allows only `*` here**; this account has one machine) |
| State machine | the above, execution logs at ERROR only, no execution data | may invoke `LadderStep` only |

CDK: `aws-stepfunctions` machine from a definition builder, three `nodeFunction`s, two `addPublicUrl`s, the Claims table name passed in, three widgets on the dashboard (executions started, failed, timed out; built-in metrics). Nothing existing is changed. `ClaimCreate` and `ClaimRead` stay as they are.

## The page
New client `web/src/lib/ladderApi.ts` (the page does not call the claim functions at all today). When she confirms the first letter is sent: create the claim (`ClaimCreate`), keep its id on the device, start the ladder. After that, each "I sent the next letter" posts `sent` and each outcome button (paid, refused, more info) posts that one word. **Only the word, never the pasted reply.** The follow-up screen reads the claim once on opening and shows one line: "Raasta's record: step 2, next step due 3 Jan". The page's own ladder stays the source for letters and dates, so it works with no server, and any failed call is dropped without an error. Four addresses go in the Amplify settings.

## Cost
Standard Step Functions: about $0.025 per 1,000 state transitions, 4,000 free a month. A claim that climbs all five steps with no replies is about 22 transitions, so 1,000 claims is about $0.45 after the free tier. Lambda, DynamoDB and logs: cents. Demo runs: nothing.

## Build and test time (estimate)
About 6 to 8 hours: backend and CDK 3, page 2, tests 2, deploy and a live demo run 1. Tests: a small interpreter for the states used, run against the generated definition with a fake clock, covering every route (paid, refused, more info, timeout, lapse, wrong event, duplicate start); the handlers with fake SDKs; no personal field in any input or write; the role statements; the token never returned; the definition contains no resource except `LadderStep`.

## Budget alert (note, not built)
This design makes every claim an execution, and claims can be created by anyone. Set an **AWS Budgets alert** (for example $5 a month, notifying the owner's email) before the page points at the ladder. It is an account setting, not part of the stack, and it is the only thing that would tell the owner about a spam run; the cap above limits it, the alert reports it.

## Risks, and what I cannot test
- **No one is nudged.** A claim can sit "ready" for weeks if she does not open the page. This is the biggest limit of "sends nothing".
- **The real 15-day path cannot be run.** Only the 10-second path can, plus the simulator. I assume the timeout behaves the same at 15 days.
- **The simulator is mine, not AWS's.** Token and timeout races (a reply arriving at the instant of the timeout) are only seen live.
- **Server and device can disagree** if an event is lost (offline, a failed call). A lost `sent` leaves the machine waiting 20 days, then `Lapsed`. The page is unaffected.
- **The claim id is a secret** (anyone with it can read and advance that claim). It also appears in execution names and history in the console, which only the owner sees. Checked on the deployed machine: its error log (kept 14 days) holds no token and no execution data, but its `TaskTimedOut` lines carry the execution ARN, which ends in the claim id. The token is kept out of all logs; the claim id is not.
- **Unauthenticated starts cost money.** Each claim is an execution. A script could create many. I cannot reserve concurrency in this account (quota). I would add a budget alert; I cannot make it bulletproof.
- **Two stages are self-reported.** AirSewa and the consumer commission happen outside Raasta; `sent` is her word, not a fact.
- **Not testable before deploying:** that `waitForTaskToken` with `TimeoutSecondsPath` behaves as read in the docs, and the console's appearance on camera.

## Decisions (19 Dec 2026)
1. The token is kept in the internal `wait` attribute on the Claims item, never returned, with a test.
2. A task-token wait with a 15-day timeout instead of a bare Wait, and no Scheduler.
3. Demo mode is set at deploy, and the page shows a "Demo timing" badge whenever the server reports it.
4. No reminders of any kind. Nothing is sent anywhere automatically; the passenger sends every letter herself.

## Live run and what protects the public URLs (19 Dec 2026)

**The four addresses for Amplify** (from the `RaastaBackend` stack outputs; they are public URLs by design, not secrets):

```
VITE_CLAIM_CREATE_URL = https://yo23rlzpsmxyxfjz2dt6h5j7ju0xoqpf.lambda-url.us-east-1.on.aws/
VITE_CLAIM_READ_URL   = https://kwjyvniaciuda7ptb3zobqb4sm0szztz.lambda-url.us-east-1.on.aws/
VITE_LADDER_START_URL = https://7lmrfjasr245ezvvynkdbk26gq0gthxr.lambda-url.us-east-1.on.aws/
VITE_LADDER_EVENT_URL = https://kcwvlai6krlftxszlry7zzxase0nvfub.lambda-url.us-east-1.on.aws/
```

**What protects each URL.** All four have auth type NONE (anyone can call them), and none has reserved concurrency (AWS refused it: the account's concurrency quota is 10 in all, and AWS keeps 10 unreserved). Read from the deployed functions:

| Function | Method | Input caps | Execution cap | Other brakes |
|---|---|---|---|---|
| ClaimCreate | POST | body at most 512 bytes (413); JSON object; only the fields `airline` (two characters), `stage` (one of five), `nextStepAt` (within 400 days) and `cases` (five true/false flags), anything else is a 400 | 29 s timeout, 256 MB | writes one item with a 180-day expiry; its role can only `PutItem` on the Claims table |
| ClaimRead | GET | `id` must be 22 URL-safe characters (400) | 29 s, 256 MB | returns the seven public fields only; expired claims are 404 |
| LadderStart | GET, POST | body at most 128 bytes; only `claimId`, 22 characters; the claim must exist (404) | 29 s, 256 MB; **at most 200 running ladders** (503 above that; the count is not atomic, so a burst can overshoot by a few) | each execution is stopped after 1 hour in demo timing (200 days in real timing); a repeat start is the same execution (202) or, once finished, 409 |
| LadderEvent | POST | body at most 192 bytes; `claimId` plus one of four words; the claim must be waiting for that word (otherwise 409) | 29 s, 256 MB | the word goes to the waiting execution and nowhere else |

**CORS** on all four allows these origins only: `http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:5180`, `http://127.0.0.1:5180` and `https://raasta.amplify.app`; headers `content-type`; methods as in the table; cache one hour. **CORS stops other websites' scripts in a browser. It does not stop a person with curl**, so it is not an access control. And `https://raasta.amplify.app` is the address the code assumes: if the Amplify app's real address is different (for example `main.<id>.amplifyapp.com`), a browser will block the calls until the stack is redeployed with `RAASTA_APP_ORIGINS=https://that-address`.

What is **not** there: reserved concurrency, per-caller rate limiting, a WAF or an API key. The only ceilings are the account's Lambda concurrency quota (10), the 200-ladder cap, the byte caps and the timeouts above, and the account's AWS Budget ("Winter Hacks budget", 25.0) as the alarm.

**One claim, end to end, against the deployed stack (demo timing: 10-second gap, 120-second wait).** Times are seconds from the start of the run.

| Time | Call or event | Answer | Claim record | Machine state entered |
|---|---|---|---|---|
| 1.6 | GET LadderStart | `{"demo":true}` | | |
| 4.3 | POST ClaimCreate `{airline: "6E", stage: "customer_care"}` | 201, 22-character id | `customer_care`, no due time yet | |
| 6.8 | POST LadderStart | 202 started | | |
| 7.7 | POST LadderStart again | 202 (same execution, no second one) | | |
| 13.7 | read | | `customer_care`, `nextStepAt` 10 s ahead | `Sent_customer_care`, `WaitReply_customer_care` |
| 20.4 | no word for 10 s | | | `Ready_customer_care`, `WaitSent_nodal_officer` |
| 29.8 | POST LadderEvent `sent` | 202 | `nodal_officer`, `nextStepAt` 10 s ahead | `RouteSent_nodal_officer`, `Sent_nodal_officer`, `WaitReply_nodal_officer` |
| 36.8 | POST LadderEvent `refused` | 202 | | `Route_nodal_officer`, `Ready_nodal_officer`, `WaitSent_appellate_authority` |
| 45.7 | POST LadderEvent `paid` | 202 (a paid word is also taken while waiting for the next letter) | `nextStepAt` removed | `RouteSent_appellate_authority`, `Resolved` |
| 56.7 | describe execution | | | `SUCCEEDED` |

The claim item ended as `nodal_officer` with no due time, and no execution was left running. The one claim is a real item in the Claims table with an airline code and a stage and nothing else; DynamoDB deletes it after 180 days.

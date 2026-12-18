# CloudWatch metrics: design (not built)

Status: design only, written 18 Dec 2026. Nothing below is deployed.

## The rule
A counter may only be a count of something from a **closed list written in the code**. Never a value a person typed, never an identifier, never a time or an amount.

Never recorded: message text, reason text, flight numbers, airlines, dates and times, fares or amounts, names, emails, claim ids, IP addresses, user agents, or any request body. A test (below) enforces this.

## What exists today, with no code and no new permissions
Checked in this account on 18 Dec: CloudWatch already holds these for all four functions (Decide, Audio, ClaimCreate, ClaimRead).

| Counter | Source | Tells you |
|---|---|---|
| `Invocations`, `Errors`, `Throttles`, `Duration` | AWS/Lambda | Is each function being called, failing, being throttled, slow |
| `UrlRequestCount`, `Url4xxCount`, `UrlRequestLatency` (and `Url5xxCount` when one happens) | AWS/Lambda, per function URL | Requests, client errors, latency, server errors, per endpoint |

Failures of Polly (Audio) and DynamoDB (ClaimCreate, ClaimRead) show up here as `Errors` and `Url5xxCount`. No personal data is involved in any of them.

## New counters that can be recorded with no personal data
| Counter | Dimension (closed list) | Where it is counted |
|---|---|---|
| `Decisions` | `Case`: `cancel_informed`, `cancel_cash_conditional`, `cancel_no_cash_outside_control`, `cancel_no_cash_no_contact`, `delay_open`, `delay_not_yet`, `delay_excused`, `denied_cash`, `denied_no_liability`, `denied_not_overbooked`, `rejected` (11 values) | `/decide`, from the engine's outcome by one pure function `caseOf(decision)` |
| `BadRequests` | `Kind`: `bad_json`, `too_big`, `unknown_field`, `wrong_type`, `too_long`, `missing_required` (6 values) | `/decide`, the reason for each 400 it already gives |
| `RuleChanged`, `RuleCheckFailed` | none | The rule watcher, if it is built |

- **How**: one CloudWatch Embedded Metric Format line per request, written to the function's own log group. It needs only the log permission the function already has, so there is **no new IAM**. It adds the first log line any handler writes (they log nothing today), and the line holds only the closed-list values above.
- **Cheaper option**: write the same line as plain structured logging and read it with Logs Insights (no custom metrics, so no per-metric charge), at the cost of no alarms.

### Which of your three examples can and cannot be counted
- **Decisions by case**: yes, as above, but only for decisions that reach `/decide`.
- **Failures**: yes for everything the server sees (the built-ins plus `BadRequests`).
- **Fallbacks** (the page deciding in the browser because `/decide` failed): the server **never sees these**, so it cannot count them. A timeout or being offline sends nothing. Counting them needs a new public endpoint, a tiny `Beacon` function that accepts one word from a closed list (`timeout`, `http_error`, `offline`, `bad_answer`). It is unauthenticated, so anyone can inflate it; the numbers would be indicative only. **Not proposed unless you want it.** Today the result screen already says which engine answered.
- **Checker fallbacks** (a letter replaced by the standard one): not worth counting. The checker runs in the browser and no model writes letters in this version, so it would be zero forever.

## Dashboard (one, "Raasta")
1. **Traffic**: `/decide` requests per hour, 4xx and 5xx, latency (p95); ClaimCreate and ClaimRead requests.
2. **What the engine says**: decisions per day by `Case` (stacked bars), and the share that are conditional. That is the honest measure of how often the cause of a cancellation is unclear.
3. **Bad input**: `BadRequests` by `Kind`, and rejected decisions.
4. **Failures**: `Errors` plus `Throttles` for each of the four functions on one chart; Audio (Polly) errors on their own line.
5. **Rules**: `RuleChanged` and days since the last successful check, if the watcher exists.

## Changes and cost
- **Code**: a pure `caseOf` module, one EMF line in `backend/decide.ts`, no change to what `/decide` returns. **CDK**: one `Dashboard`. No new Lambda, no new role, no new permission.
- **Cost, from memory of AWS's published prices and not re-checked today**: custom metrics are about $0.30 each per month after the first 10, and this adds about 19 series (the 17 above plus the watcher's two), so under $1 for the hackathon and roughly $3 a month if kept. One dashboard is free (three are, up to 50 metrics). Alarms, if added, are about $0.10 each after the first 10. The built-ins cost nothing.

## Tests I would write
- `caseOf` returns a value from the closed list for every decision on randomized inputs (the fast-check generators already exist in `tests/properties.test.ts`).
- The emitted line contains only the allowed keys and values, and none of the request's free text: generate facts with random reasons and flight numbers, run the handler, and assert that no input string appears in the line.
- `BadRequests.Kind` is exactly the set of the handler's 400 reasons, so a new reason cannot go uncounted.
- A body that is not JSON still produces one line with only `Kind`.

## Limits and risks
- **Small numbers are nearly individual events.** With a handful of visitors, a count of 1 in one case bucket is close to one person's visit. There is still no identifier, and metrics are minute-stamped; use hourly periods on the dashboard to blur it.
- **Testing and real use cannot be told apart.** `/decide` took 530 requests on 18 Dec, almost all from my own testing (the dev server and audit runs use the same endpoint). The server cannot know, and a `Sample` flag would need the page to send one more field. Counters will mix them unless that is added.
- **It may count nothing on the hosted page.** The page uses `/decide` only where its build has the address. I cannot see Amplify's settings, so I do not know whether `raasta.amplify.app` does. If it does not, the server counts nothing for real visitors.
- **Not testable before deploying**: that CloudWatch extracts the metrics from the line as expected (I can test the line's format, not CloudWatch's reading of it), and the dashboard's appearance.

## Needs approval before building
The `Decisions` and `BadRequests` counters through one log line in the Decide function; one dashboard; and whether to add the browser `Beacon` endpoint (not recommended now) or a `Sample` flag.

# Praapya: write-up

Built for Winter Hacks 2026, 17 to 20 December. Everything below is what the repository does today; where something is not verified, it says so.

## The problem and who it is for

A passenger on an Indian domestic flight gets a message that the flight is cancelled or delayed. India's DGCA has rules for that (CAR Section 3, Series M, Part IV): refund or alternate flight, meals, hotel, cash in some cases. Most people do not know them, the airline's message does not say what they are owed, and many read Hindi or Hinglish more easily than English. Praapya takes the airline's message, says what the rules give that passenger and why, and helps them ask for it.

## Why winter

Winter brings fog delays and festive-season travel, so many more people are on a flight that may not go. Two reported days are reconstructed in the app (the dates and public facts are real; the passengers and their messages are invented, and the app says so) (IndiGo's December 2025 disruption and Delhi's fog on 31 December 2025). Their facts come from news reports linked in the app; the builder has not opened those pages, and the app says so.

## What is built

- **Paste a message** (or a screenshot, read on the device) in English, Hinglish or Hindi. A fixed-pattern parser reads it; the passenger confirms or corrects the facts.
- **A result**: what is owed, with its condition in full, and the paragraph behind each line. Where nothing is owed, a "What you can still do" block (the reason in writing, records, the grievance route).
- **A counter card** in Hindi and English, with the Hindi read aloud, to show at the airport counter.
- **A claim letter** checked against the engine's answer, opened in the passenger's own email app. Praapya sends nothing.
- **A five-step follow-up** (customer care, nodal officer, appellate authority, AirSewa, consumer commission) with reminders, run as a state machine on AWS.

## AWS, and why each service

| Service | Why |
|---|---|
| Lambda (function URLs) | Seven small public functions: decide, audio, make and read a claim record, start and move the follow-up, report the rules check. No servers to run. |
| DynamoDB | The follow-up record (airline code, step, due date), deleted after 180 days. It never holds the message, name or letter. |
| Step Functions | The follow-up waits days between steps; a state machine does that without a running process. |
| EventBridge Scheduler | A daily check of whether the DGCA document still matches the one the rules were written from. |
| Polly | Speaks the card's Hindi lines. |
| CloudWatch | Two weeks of logs and a dashboard of counts, never of what was sent. |
| Amplify Hosting | The site's build is described in `amplify.yml`. I could not find an Amplify app in the account, so the hosted site is not confirmed. |
| CDK, Budgets | The stack is code in `infra/`; a monthly budget watches cost. |

## What is deliberately not built

**No AI model is in the decision path.** The parser is fixed patterns and phrase lists, the engine is rules, the letter is a template, and a checker confirms every amount, date and quote in it against the engine. An unrecognised reason is "unclear", which shows cash as conditional, never as "no compensation". There is no account, no email address collected, and no airline email is guessed.

## Limits

- **Flights with at least one end in India, on any airline, and no others.** This is Praapya's reading of CAR 1.1, 1.2 and 1.7, not legal advice. Paragraph 3.4.2 is domestic only and is never offered on an international flight; a foreign carrier may pay under its own country's rules instead (CAR 3.6.1); a flight with neither end in India gets a notice and no amount.
- **The clause texts are checked against the DGCA PDF; Praapya's application of them is not.** `npm run verify-clauses` checks the PDF's SHA-256 and that every clause text in `data/car-m-iv.json` (34 of them) is in the PDF word for word (checked 19 Dec 2026). The structured rules and cause phrases are Praapya's own reading of the clauses, not DGCA text and not legal advice, and no lawyer has reviewed them.
- Cause phrases are English. A weather reason written in Hinglish or Hindi is read as "unclear", so the answer is more cautious than it should be (3 of 20 test messages).
- The field test is 20 messages the author invented, so its hit rates are optimistic. It is not a test on real passengers.
- Letter addresses are on file for IndiGo and Air India (checked by the owner on 2026-12-17) and, in part, Akasa Air (the Nodal Officer and Appellate Authority mailboxes, read from its own contact page on 2026-12-19; its page prints no customer-care email, so the first letter says "no address on file"). SpiceJet (site would not load, expired certificate) and Air India Express (no readable page text) have none.
- The follow-up on AWS runs in demo timing (seconds, not 15 days) and its public addresses have size caps and a 200-run cap, but no per-caller rate limit.
- **The AWS function addresses are public: anyone who finds them can call them.** What limits them: small input caps (a few hundred bytes to 4 KB a request), short timeouts on every function and on the upstream weather call, a CORS list so that only this site's pages can call them from a browser (a script outside a browser is not stopped by CORS), the 200-run cap on follow-ups, and an AWS Budget alert on the account that reports a cost spike (an account setting, not part of the stack, and an alarm, not a stop). There is no per-caller rate limit, API key or WAF. The stack is meant to be removed with `cdk destroy` once judging is over.
- This is not legal advice.

## Legal and privacy

> Praapya is free and is not a law firm. It shows what DGCA's published rules say and helps you write your own letter. It does not represent you or send anything for you. For advice on your case, ask an advocate.

- The same words are in the footer of every screen and on /how. The Hindi version is there too, flagged unreviewed.
- Every instruction is worded as what a paragraph says or as an option the passenger has ("CAR 3.10.3 says counters must give the reason; you can ask for it in writing"). Nothing promises an outcome; a test scans every English and Hindi string for "you will win" and "guaranteed".
- Quoted clause text always sits next to its paragraph number and a link to the DGCA PDF. The clause texts match the PDF word for word (`npm run verify-clauses`); how Praapya applies them, including who is in scope, is its own reading, not legal advice.
- Weather evidence is a single METAR report read from aviationweather.gov (NOAA/NWS), labelled and credited as such. It is shown beside the answer and never changes a decision, an amount or a letter.
- Nothing is sent by the app. The passenger sends the letter from their own email.
- No personal data is stored on the server. The only thing the follow-up service keeps is an airline code and a step number, which expires after 180 days. A claim is kept on the passenger's own device for 7 or 60 days; the name typed for a letter, email addresses, phone numbers and booking references are not kept. "Clear my data" in the footer removes it.

## Next steps

1. The owner verifies each clause against the PDF and sets `verified`.
2. Hindi and Hinglish cause phrases, then a field test on real, redacted messages.
3. Confirm airline addresses beyond IndiGo, Air India and Akasa Air (SpiceJet and Air India Express from a browser, since neither page could be read here).
4. Deploy the site, set real follow-up timing, add per-caller limits.

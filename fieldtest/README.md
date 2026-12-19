# Field test

Real airline messages, run through the same steps a passenger goes through: the pattern parser, the confirm step, the rules engine, the claim letter and its checker. Each step is compared with what a person says is correct, and the log says plainly what went wrong.

Run it with `npm run fieldtest`. It reads `messages.json` and writes `log.md` and `results.json`.

## Privacy first

This repository is public. Before a message goes in:

- remove the passenger's name, phone number, email address and PNR;
- set `reviewed_for_privacy` to `true` on that message.

`npm test` screens every message for things that look like phone numbers, emails, PNRs and "Dear <name>". If it flags something you have looked at and cleared, list that exact string in `scrub_ignore` on the message.

## One message

```json
{
  "id": "ft-01",
  "airline": "IndiGo",
  "received_on": "2026-12-10",
  "message": "the SMS or email text, with personal data removed",
  "context": {
    "arrival": "2026-12-11T08:50",
    "told": "2026-12-11T02:40",
    "contact": "yes"
  },
  "truth": {
    "event": "cancellation",
    "flightNumber": "6E 2134",
    "date": "2026-12-11",
    "time": "06:00",
    "reason": "operational reasons",
    "from": "DEL",
    "to": "BLR"
  },
  "expected": {
    "refund": "owed",
    "cash": { "status": "conditional", "inr": 10000, "upTo": true }
  },
  "reviewed_for_privacy": true
}
```

- `context` is what the message cannot say and the passenger would add on the confirm screen: arrival time, when the message arrived (`told`), whether contact details were given, and for delays `checkedIn`, `domestic` and `delayedDeparture`; for denied boarding `alternate` (`"none"` or its departure) and `oversold`.
- `truth` is what the message actually says, read by a person. Use `null` for `reason` when the message gives none, so the parser is marked down if it invents one. `from` and `to` are airport codes, only when the message has a route.
- `expected` is what the passenger should be told, decided by a person from the CAR text, not by running the engine. Statuses are `owed`, `conditional`, `not_owed`, `not_yet` or `not_promised`. A cash amount, when there is one, is `inr` and `upTo`.

## How to read the log

The log reports the parser and the engine separately. The parser is a plain pattern reader (`MODEL_PROVIDER=none`), so a missing field is a field the passenger fixes on the confirm screen, not an error. The engine line is measured after those fixes. "Read completely with no help" is the strict number.

## Invented messages, and Hinglish and Hindi

`messages.json` now holds 20 messages that are all **invented** (`"invented": true`): written on 19 Dec 2026 to try the parser on Hinglish (Hindi in Roman letters) and Hindi (Devanagari), across IndiGo, Air India, Akasa Air, SpiceJet and Air India Express. They are not real passengers' or airlines' messages and are no evidence of how any airline writes; the log says so and marks each row. Two of them were written to be hard (a day given as "kal", an hour as "2 बजे", Goa's two airports, a number spelled out) so the log shows misses.

- `invented` marks a message as written for the test. `language` (`English`, `Hinglish` or `Hindi`) is only for the log's per-language table.
- The `expected` answers were decided by hand from the CAR text, not by running the engine. Where the engine disagrees (a Hinglish or Hindi weather reason, which the English-only phrase lists cannot recognise), the log reports the mismatch.
- The rates are for messages written by the same person who wrote the parser, so they are optimistic. Add real messages (without `invented`) and read those numbers instead.

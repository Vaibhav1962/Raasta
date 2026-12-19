# Field test log

Airline messages, with names, phone numbers and PNRs removed, run through the same pipeline a passenger goes through: pattern parser (no model), the confirm step, the rules engine, the letter and its checker. Each stage is compared with what a person says is correct. Written by `npm run fieldtest`; do not edit by hand.

**Every message in this run is INVENTED.** They were written for the test, in the shape of the airlines' messages, and are marked `invented` in the table below. They show what the parser can and cannot read; they are not evidence of how any airline really writes, so the rates here say nothing about real messages.

**Provider that read the messages: pattern parser, `MODEL_PROVIDER=none`. No model was involved.**

## Numbers

- Messages: 20 (IndiGo 6, Air India 5, Akasa Air 3, SpiceJet 4, Air India Express 2; cancellation 10, delay 9, denied boarding 1)
- Languages: English 4, Hinglish 8, Hindi 8
- Read completely with no help from the passenger: 18 of 20 (90%)
- Rules engine agreed with the person's answer, after the passenger fixed what the parser missed: 17 of 20 (85%); disagreed 3; rejected 0
- Claim letter passed its own checker: 20 of 20

### What the parser read right, by field

| Field | Right | Of | Rate |
| --- | ---: | ---: | ---: |
| airline | 20 | 20 | 100% |
| event | 20 | 20 | 100% |
| flightNumber | 20 | 20 | 100% |
| date | 18 | 20 | 90% |
| time | 18 | 20 | 90% |
| reason | 20 | 20 | 100% |
| route | 18 | 19 | 95% |

### Misses per field

- **date** (2 of 20): inv-hg-08 missing, inv-hi-08 missing
- **time** (2 of 20): inv-hg-08 missing, inv-hi-08 missing
- **route** (1 of 19): inv-hg-08 missing

| Language | Messages | Read with no help | Fields wrong, missing or invented |
| --- | ---: | ---: | ---: |
| English | 4 | 4 | 0 |
| Hinglish | 8 | 7 | 3 |
| Hindi | 8 | 7 | 2 |

## Message by message

| ID | Airline | Event | Parser (wrong, missing or invented) | Fixed by hand | Engine | Letter |
| --- | --- | --- | --- | --- | --- | --- |
| inv-en-01 (invented) | IndiGo | cancellation | all right | none | match | pass |
| inv-en-02 (invented) | Air India | delay | all right | none | match | pass |
| inv-en-03 (invented) | Akasa Air | cancellation | all right | none | match | pass |
| inv-en-04 (invented) | SpiceJet | cancellation | all right | none | match | pass |
| inv-hg-01 (invented) | IndiGo | cancellation | all right | none | match | pass |
| inv-hg-02 (invented) | Air India | cancellation | all right | none | MISMATCH: cash: expected not_owed, got conditional | pass |
| inv-hg-03 (invented) | Akasa Air | delay | all right | none | match | pass |
| inv-hg-04 (invented) | SpiceJet | cancellation | all right | none | match | pass |
| inv-hg-05 (invented) | Air India Express | delay | all right | none | MISMATCH: meals: expected not_owed, got conditional | pass |
| inv-hg-06 (invented) | IndiGo | denied boarding | all right | none | match | pass |
| inv-hg-07 (invented) | Air India | delay | all right | none | match | pass |
| inv-hg-08 (invented) | SpiceJet | cancellation | date: missing; time: missing; route: missing | date, time, route | match | pass |
| inv-hi-01 (invented) | IndiGo | cancellation | all right | none | match | pass |
| inv-hi-02 (invented) | Air India | cancellation | all right | none | MISMATCH: cash: expected not_owed, got conditional | pass |
| inv-hi-03 (invented) | Akasa Air | delay | all right | none | match | pass |
| inv-hi-04 (invented) | SpiceJet | cancellation | all right | none | match | pass |
| inv-hi-05 (invented) | Air India Express | delay | all right | none | match | pass |
| inv-hi-06 (invented) | IndiGo | delay | all right | none | match | pass |
| inv-hi-07 (invented) | Air India | delay | all right | none | match | pass |
| inv-hi-08 (invented) | IndiGo | delay | date: missing; time: missing | date, time | match | pass |

## What it got wrong

- **inv-hg-02** (Air India, cancellation): cash: expected not_owed, got conditional Note: Bad weather is outside the airline's control (CAR 1.5), so a person says no cash. The phrase lists have English words only, so the engine cannot know the Hinglish reason.
- **inv-hg-05** (Air India Express, delay): meals: expected not_owed, got conditional Note: Same weather reason in Hinglish as inv-hg-02.
- **inv-hi-02** (Air India, cancellation): cash: expected not_owed, got conditional Note: Same weather reason in Hindi as inv-hg-02.

## Notes

- **inv-hg-07**: Only the word "late" says it is a delay, so the confirm screen asks the passenger to confirm.
- **inv-hg-08**: Written to be hard: a day given as "kal" (tomorrow), a time given as "6 baje", and Goa, which has two airports (Dabolim and Mopa), so the route is left for the passenger.
- **inv-hi-07**: The message does not say how late, so the new departure has to be added by hand.
- **inv-hi-08**: Written to be hard: "आज" (today), "दोपहर 2 बजे" (2 in the afternoon) and "दो घंटे" (two hours, spelled out) are not read.

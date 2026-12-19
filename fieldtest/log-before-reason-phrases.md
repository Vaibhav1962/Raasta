# Field test log

Airline messages, with names, phone numbers and PNRs removed, run through the same pipeline a passenger goes through: pattern parser (no model), the confirm step, the rules engine, the letter and its checker. Each stage is compared with what a person says is correct. Written by `npm run fieldtest`; do not edit by hand.

**Every message in this run is INVENTED.** They were written for the test, in the shape of the airlines' messages, and are marked `invented` in the table below. They show what the parser can and cannot read; they are not evidence of how any airline really writes, so the rates here say nothing about real messages.

**Provider that read the messages: pattern parser, `MODEL_PROVIDER=none`. No model was involved.**

## Numbers

- Messages: 29 (IndiGo 8, Air India 7, Akasa Air 5, SpiceJet 6, Air India Express 3; cancellation 18, delay 10, denied boarding 1)
- Languages: English 4, Hinglish 12, Hindi 13
- Read completely with no help from the passenger: 25 of 29 (86%)
- Rules engine agreed with the person's answer, after the passenger fixed what the parser missed: 20 of 29 (69%); disagreed 9; rejected 0
- Claim letter passed its own checker: 29 of 29

### What the parser read right, by field

| Field | Right | Of | Rate |
| --- | ---: | ---: | ---: |
| airline | 29 | 29 | 100% |
| event | 29 | 29 | 100% |
| flightNumber | 29 | 29 | 100% |
| date | 27 | 29 | 93% |
| time | 27 | 29 | 93% |
| reason | 27 | 29 | 93% |
| route | 27 | 28 | 96% |

### Misses per field

- **date** (2 of 29): inv-hg-08 missing, inv-hi-08 missing
- **time** (2 of 29): inv-hg-08 missing, inv-hi-08 missing
- **reason** (2 of 29): inv-hi-11 wrong, inv-hi-12 wrong
- **route** (1 of 28): inv-hg-08 missing

| Language | Messages | Read with no help | Fields wrong, missing or invented |
| --- | ---: | ---: | ---: |
| English | 4 | 4 | 0 |
| Hinglish | 12 | 11 | 3 |
| Hindi | 13 | 10 | 4 |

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
| inv-hg-09 (invented) | IndiGo | cancellation | all right | none | MISMATCH: cash: expected not_owed, got conditional | pass |
| inv-hg-10 (invented) | SpiceJet | cancellation | all right | none | MISMATCH: cash: expected not_owed, got conditional | pass |
| inv-hg-11 (invented) | Akasa Air | cancellation | all right | none | match | pass |
| inv-hg-12 (invented) | Air India | cancellation | all right | none | MISMATCH: cash: expected not_owed, got conditional | pass |
| inv-hi-09 (invented) | IndiGo | cancellation | all right | none | MISMATCH: cash: expected not_owed, got conditional | pass |
| inv-hi-10 (invented) | Air India | cancellation | all right | none | MISMATCH: cash: expected not_owed, got conditional | pass |
| inv-hi-11 (invented) | SpiceJet | cancellation | reason: wrong | reason | match | pass |
| inv-hi-12 (invented) | Akasa Air | cancellation | reason: wrong | reason | match | pass |
| inv-hi-13 (invented) | Air India Express | delay | all right | none | MISMATCH: meals: expected not_owed, got conditional | pass |

## What it got wrong

- **inv-hg-02** (Air India, cancellation): cash: expected not_owed, got conditional Note: Bad weather is outside the airline's control (CAR 1.5), so a person says no cash. The phrase lists have English words only, so the engine cannot know the Hinglish reason.
- **inv-hg-05** (Air India Express, delay): meals: expected not_owed, got conditional Note: Same weather reason in Hinglish as inv-hg-02.
- **inv-hi-02** (Air India, cancellation): cash: expected not_owed, got conditional Note: Same weather reason in Hindi as inv-hg-02.
- **inv-hg-09** (IndiGo, cancellation): cash: expected not_owed, got conditional Note: Air traffic control is in CAR 1.5, so a person says no cash. Romanised Hindi for 'air traffic control'.
- **inv-hg-10** (SpiceJet, cancellation): cash: expected not_owed, got conditional Note: 'Security risk' is in CAR 1.5 (romanised Hindi: suraksha jokhim).
- **inv-hg-12** (Air India, cancellation): cash: expected not_owed, got conditional Note: Fog is bad weather: CAR 1.5 (meteorological conditions). Romanised Hindi: kohra.
- **inv-hi-09** (IndiGo, cancellation): cash: expected not_owed, got conditional Note: Air traffic control in Hindi (CAR 1.5).
- **inv-hi-10** (Air India, cancellation): cash: expected not_owed, got conditional Note: 'Security risk' in Hindi (CAR 1.5).
- **inv-hi-13** (Air India Express, delay): meals: expected not_owed, got conditional Note: Fog in Hindi, on a delay (as inv-hg-05 for weather).

## Notes

- **inv-hg-07**: Only the word "late" says it is a delay, so the confirm screen asks the passenger to confirm.
- **inv-hg-08**: Written to be hard: a day given as "kal" (tomorrow), a time given as "6 baje", and Goa, which has two airports (Dabolim and Mopa), so the route is left for the passenger.
- **inv-hi-07**: The message does not say how late, so the new departure has to be added by hand.
- **inv-hi-08**: Written to be hard: "आज" (today), "दोपहर 2 बजे" (2 in the afternoon) and "दो घंटे" (two hours, spelled out) are not read.
- **inv-hg-11**: A technical fault is the airline's side: the CAR does not list it, so a person says the cash stays conditional.
- **inv-hi-11**: Crew shortage is the airline's side and not in the CAR list, so the cash stays conditional.
- **inv-hi-12**: 'Security reasons' is NOT the CAR's 'security risk': a person cannot tell which it is, so cash stays conditional. Deliberately left unmapped.

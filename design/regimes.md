# A jurisdiction router: design note (no code)

Status: a design only, written 19 Dec 2026. Nothing here is built, and **no clause of any regime other than India's is read yet**.

## What was and was not read

Praapya's rules file is India's DGCA CAR Section 3, Series M, Part IV, and nothing else. This note proposes how to add other regimes.
The brief was to base it on the official text. **I could not read it**: on 19 Dec 2026 both official sources answered a plain request and a
second, separate fetch with HTTP 202 and an empty body, so no article of Regulation (EC) No 261/2004 was read:

| Source | Address | Result |
|---|---|---|
| EUR-Lex, the Regulation | `https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32004R0261` | empty (202), not read |
| legislation.gov.uk, the retained text (UK261) | `https://www.legislation.gov.uk/eur/2004/261/contents` | empty (202), not read |

So everything below about what the Regulation says is **from memory, unverified**, and is marked so. The rule for building this is the one
the India rules file already follows: **no number, article reference or sentence goes into a rules file until it has been copied from the
official text by a person who has the page open**, with the source and the date, and every clause starts as "not verified" (as all 23
India clauses are today).

## The three outcomes

| Route | Regime | What Praapya does |
|---|---|---|
| Domestic India, an Indian-rules airline | `in-car-m-iv` (today's engine) | decides, as now |
| Departs from, or (with a Union or UK carrier) arrives in, the EU or the UK | `eu261` or `uk261`, one engine with two parameter sets | would decide, once its clauses are read and verified |
| Everything else (other countries, India international, other regimes) | none | shows a notice and **no amount**, as `web/src/lib/scope.ts` does today |

The third row already exists. Until a regime's clauses are verified, its row stays in the third group: a route is not "covered" because
a regime exists in a file, only because its clauses are verified. This keeps the guarantee made in the scope work: never an amount for a
route the rules file does not cover.

## The router

A pure function, `regimeFor(route, airline) -> regime id | null`, in front of the engine. It reads only: the two airports' countries (already in
`data/iata.json`), the airline's home state (new, one field per airline, from the airline's own page or the regulator), and, for an inbound
flight, whether the carrier is a Union or UK carrier. It never reads the reason or any amount. Its answer is one of a closed list of ids; an
unknown airport or airline gives `null` (the notice), never a guess. A flight that two regimes could claim (for example UK to EU) is listed
in the regime file's own "which regime applies" clause, and where the text does not settle it for a passenger, Praapya shows both notices
and no amount rather than choose.

## One parameterised engine for EU261 and UK261

The two instruments share one structure (from memory, to be checked against both texts): a scope test on where the flight leaves or lands;
a delay or cancellation trigger; a compensation amount by distance band; a reduction when the airline offers alternative transport that
gets the passenger near the original arrival time; an "extraordinary circumstances" defence; and a right to care (meals, communication,
hotel) and to reimbursement or rerouting. They differ in the amounts and their currency, in the distance bands' edges, in the delay
threshold and its history in the courts, and in which authority and courts apply. So:

- **Rules file per regime** (`data/eu261.json`, `data/uk261.json`), each a list of clauses with `source_url`, `quote`, `checked_date`,
  `verified: false` until read, in the same shape as `car-m-iv.json`. The engine reads parameters from the file: bands, amounts, currency,
  thresholds. No amount or threshold is written in engine code.
- **One engine** that takes a regime file and the facts, and returns the same `Outcome` shape the India engine returns, so the result
  screen, the "why" lines with their source tags, the counter card and the letter checker keep working. The India engine is not changed; the
  new one is a second implementation behind the same interface, and a shared set of test cases (the same facts through both) keeps the
  `Outcome` contract honest.
- **The "extraordinary circumstances" question**: the India rules file has a closed list (`cause_phrases`). For the Union and UK regimes
  the Regulation's own wording is a general test, applied by courts case by case. Praapya must **not** turn it into a phrase list that
  decides it. It would say what the text says and that the airline must show it, and leave the amount "conditional", the same way an
  unrecognised reason is today. The design question of how far to go beyond that needs a lawyer, not a developer.
- **Letters and counter card**: new templates per regime, written from the clause text, run through the same checker (every sentence
  traced to a clause; no amount outside the file).
- **Languages**: English first; Hindi only where the passenger is Indian and the text exists. Anything new in Hindi is flagged unreviewed,
  as now.

## What this would not do

It would not give legal advice, would not read case law, and would not decide whether a circumstance is extraordinary. It would not cover
any regime beyond these two, and a route outside them keeps the notice. Compensation claims under the Union regime are made to the airline
and then to a national enforcement body; the ladder (customer care, nodal officer and so on) is India's and does not carry over. A new ladder
per regime would be its own design.

## Time estimate

Estimates for one developer who has the official texts open, assuming a regime file per instrument and no case-law logic. They are my
estimates, not measured.

| Piece | Estimate |
|---|---|
| Read both instruments and write the two clause files with quotes and sources (the part that cannot be shortened) | 1 to 1.5 days |
| The router, the airline home-state field, and the scope change (replace the blanket "international" notice by the router) | 0.5 day |
| The parameterised engine and its tests, including the shared contract tests against the India engine | 1.5 to 2 days |
| Result screen, counter card, and letters for a second regime (strings, source tags, the checker), English | 1.5 to 2 days |
| Hindi for the new text, flagged unreviewed (a human reviewer's time is extra) | 0.5 day |
| Audit, field-test messages (invented, labelled), docs, and a review by someone who knows the Regulation | 1 day, plus the reviewer's time |
| **Total for EU261 and UK261 together** | **about 6 to 8 working days** |

What would move it most: the "extraordinary circumstances" decision (above), and whether a lawyer reviews the clause files before they are
marked verified. The estimate does not include that review, and Praapya should not mark a clause verified without it.

# Scope: what Praapya covers

## Update, 19 Dec 2026: Praapya's reading of paragraphs 1.1, 1.2 and 1.7

The first version of this note (below, kept as the record of the audit) treated every flight with a foreign end, and every airline off Praapya's list, as outside. That was cautious, and it was wrong about what the CAR says. Paragraphs 1.1, 1.2 and 1.7 are now in the rules file, word for word from the PDF (`npm run verify-clauses`):

- 1.1: "... air services within India and on international routes to/from India ..."
- 1.2: "... non-scheduled flights and foreign carriers operating to/from India."
- 1.7: "This CAR shall be applicable to all scheduled and non-scheduled operators."

**Praapya's reading** (not legal advice): the CAR reaches a flight with at least one end in India, on any airline. So:

| Case | Praapya does |
|---|---|
| Both ends in India | as before |
| One end abroad, one in India, any airline | the CAR answer, with a note that this is Praapya's reading of 1.1, 1.2, 1.7 |
| ...and the airline is not an Indian carrier Praapya knows | the same, plus "Foreign airlines may pay under their own country's rules instead (CAR 3.6.1)." |
| ...and it is a delay of over 6 hours | 3.4.2 (another flight or a refund) is never offered: it is for domestic flights only. The engine is told `domestic: false` from the route, whatever the form says |
| Neither end in India | notice and no amount (`neither_end_in_india`) |
| The flight leaves an EU or UK airport | "You may also have rights under EU or UK rules" and the EUR-Lex link (also on the out-of-scope notice) |
| An end Praapya does not know | not guessed at: in scope |
| An airline with no sourced address | the full answer and letter; To empty; "no address on file, use the airline's website" |

No rule, amount or clause text changed: the same facts give the same amounts as before (`tests/scope.test.ts` compares DEL-LHR with DEL-BOM). What changed is which flights are sent to the engine, and that `domestic` is taken from the route. Paragraph 3.4.5 is in the rules file for one use only: when the passenger was told of a delay.

What stays open: whether an Indian carrier's flight between two foreign airports is covered (not decided: out of scope); whether a particular foreign carrier's own rules pay more (the note says they may); and whether the reading itself is right, which a lawyer should say.

---

## Original audit (17-19 Dec 2026), kept as written

Written 19 Dec 2026. An audit of what the engine and the confirm screen did for an international route, then the notice that follows from it. No rule was added or changed.

## 1. The audit: what happened before

Run through the real pipeline (`runMessage`) with an IndiGo message, DEL to LHR, cancelled, passenger told the day before:

| Case | What came out |
|---|---|
| Cancellation, DEL-LHR | Clauses 3.3.1, 3.3.2, 3.8.1, 1.4, 1.5 applied. "Refund or alternate: owed". **"Cash: conditional, up to ₹10,000"**. Airport facilities: conditional. Nothing said the route was outside the rules. |
| Delay of 7 hours, DEL-LHR | Meals (3.4.1) and hotel (3.4.3) conditional, as for a domestic flight. Refund or alternate (3.4.2) "not owed", reason `not_a_domestic_flight`. |
| Foreign carrier (BA, Emirates) in an SMS | No airline code is in `data/iata.json` (five Indian carriers), so the parser found no airline and the engine rejected the facts for a missing airline and flight number. No amount, but the passenger saw only "add the empty fields". |
| A foreign airline typed by hand on the confirm screen | The engine takes any airline text, so it answered as for IndiGo, with the amount. |

Findings:

1. **Domestic against international is distinguished in one place only:** `delay.alternate_or_refund` (3.4.2) has `domestic_only`. Cancellation (3.3.x), the other delay rules and denied boarding never look at the route. The form sends `domestic` to the engine for delays only.
2. **The rules file says nothing about scope.** `data/car-m-iv.json` has no clause on who or which flights the CAR applies to, so nothing in it can be cited for an international route.
3. **Nothing on screen stated the scope for the flight in hand.** The footer says Praapya reads DGCA CAR Section 3, Series M, Part IV, and each screen ends "Praapya checks Indian airline rules. It isn't legal advice." Neither is tied to the route, and an amount was still shown.
4. **The "Domestic flight" question** is on the confirm screen for delays only, and it is filled from the route when the airports are known.

## 2. What was built

- `web/src/lib/scope.ts`: `scopeOf(form)` says a claim is outside scope when an end of the route is a known airport outside India, when the passenger answered "not a domestic flight", or when a named airline is not on the list (`airline_names` in `data/iata.json`). An airport Praapya does not know is not guessed at.
- `web/src/lib/form.ts` `evaluate`: outside scope, the engine is not asked. The answer is a refusal with the field `scope`, so every screen that needs an amount, a pass, a letter or a card gets nothing to show. The engine and the rules file are unchanged.
- `web/src/ui/ScopeNotice.tsx`: on the result screen (full page) and in the confirm screen's side panel, in English and Hindi: "Praapya checks India's DGCA rules only. Rules for flights to or from other countries can be different." It says why this flight is outside, that no amount and no letter is shown, and, for an EU or UK end of the route, links the Regulation's own text on EUR-Lex (`CELEX:32004R0261`). It states no amount and no claim about what that Regulation gives or to whom.
- `data/iata.json`: 47 foreign airports added (country only, no ICAO code), so a route to Frankfurt or Toronto is recognised as leaving India.
- Tests: `tests/scope.test.ts`.

## 3. Limits, said plainly

- **Indian airlines' international flights are treated as outside.** The notice goes by the route, not the carrier. Whether the CAR reaches an Indian carrier's flight to London is for the owner to say, and Praapya does not claim either way. If the owner decides it does, the change is in `scopeOf`.
- **Unknown airports pass.** An airport that is not in the 98 in the data (typed by name, or a code the parser cannot place) neither flags a route nor clears it. A foreign airport outside the list can still get an amount unless the passenger answers "No" to "Domestic flight" (delays only). Growing the list is the fix.
- **The server's `/decide` is not gated.** It receives facts only, with no route and no airline check, so it cannot tell. The page never sends out-of-scope facts (a refusal is not "complete"), but a direct call to `/decide` still gets the engine's answer.
- **The parser reads routes written as codes** (`DEL-LHR`). A message that says "Delhi to London" gives no route until the passenger types it, so the notice then appears on the confirm screen once they do.
- **The EUR-Lex link** was written from the Regulation's CELEX number and was not opened from the build machine. The owner should click it once.
- **UK routes** link the EU text, as asked. The UK has its own retained version of the Regulation, and the notice does not say which applies.

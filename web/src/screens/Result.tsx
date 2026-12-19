import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Link, Navigate, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { cellsFromForm, statusOf, summarize, type StatusKey } from "../lib/departures";
import { passTiles } from "../lib/boardLines";
import { flipDuration, prefersReducedMotion, units } from "../lib/flap";
import { fill, fmtDate, fmtRupees, fmtTime, keepTogether } from "../lib/format";
import { airportForCode, codeForCity, icaoForCode } from "../lib/iata";
import { checkSnapshot, listCheckApplies } from "../lib/cancelled";
import { isWeatherCase } from "../lib/weather";
import { STEP_KIND, stepClausesVerified } from "../lib/doNow";
import { decidingFacts, whatWouldChange } from "../lib/decides";
import { contactSatisfied, eitherOr, eitherOrQuote, fareBoxFor, tiersOf, type TierRow } from "../lib/answer";
import { DGCA_SOURCE_URL } from "../lib/links";
import { KindTag } from "../ui/KindTag";
import { defaultRules } from "../../../rules";
import { dayById } from "../lib/replay";
import { useClaim } from "../state/claim";
import { useEvaluation } from "../state/evaluation";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";
import { ProofPanel } from "../ui/ProofPanel";
import { Pass } from "../ui/Pass";
import { FlightRow } from "../ui/Departures";
import { Fold } from "../ui/Fold";
import { ClaimPreview } from "../ui/ClaimPreview";
import { CancelledEvidence, WeatherEvidence } from "../ui/Evidence";
import { TrustLine } from "../ui/TrustLine";
import { ScopeNotes, ScopeNotice } from "../ui/ScopeNotice";
import { scopeOf } from "../lib/scope";

/** The paragraphs the "What you can still do" block names (3.10.3 is in the airport steps). */
const STILL_CLAUSES = ["3.10.4", "3.9.2", "3.9.3"];

export function Result() {
  const { s, lang } = useLang();
  const navigate = useNavigate();
  const [tearing, setTearing] = useState(false);
  const { form, parsed, sample, ladder, sources, setField } = useClaim();
  // One rule open at a time.
  const [open, setOpen] = useState<string | null>(null);
  const { decision, source, facts } = useEvaluation();

  // How the person got here decides what moves. From the start screen's board the row has already flipped
  // and is carried here; after confirming a message (or opening a replay) the row flips here, from ON TIME to
  // the engine's status; either way the pass then opens under the row. Reloading, going back, or reduced motion
  // shows the final state at once. Coming back from the counter card, the stub starts torn and settles back.
  const location = useLocation();
  const navType = useNavigationType();
  const reduced = prefersReducedMotion();
  const entry = navType === "POP" ? null : ((location.state as { from?: string } | null)?.from ?? null);
  const entrance = !reduced && (entry === "board" || entry === "flip") ? entry : null;
  const finalStatus: StatusKey | null = statusOf(decision);
  type Stage = "flip" | "closed" | "open" | "settled";
  const [stage, setStage] = useState<Stage>(entrance === "flip" ? "flip" : entrance === "board" ? "closed" : "settled");
  const [shown, setShown] = useState<StatusKey | null>(entrance === "flip" ? "on_time" : finalStatus);
  const [torn, setTorn] = useState(!reduced && entry === "card" && typeof (document as { startViewTransition?: unknown }).startViewTransition === "function");
  useEffect(() => {
    const timers: number[] = [];
    const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
    if (entrance === "flip") {
      at(250, () => setShown(finalStatus));
      const open = 250 + flipDuration(units(s.board.status.on_time.toLocaleUpperCase("en")), units(s.board.status[finalStatus ?? "cancelled"].toLocaleUpperCase("en"))) + 200;
      at(open, () => setStage("open"));
      at(open + 520, () => setStage("settled"));
    } else if (entrance === "board") {
      at(520, () => setStage("open"));
      at(1040, () => setStage("settled"));
    }
    if (torn) at(560, () => setTorn(false));
    return () => timers.forEach((t) => window.clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The one motion: on the tap, the stub lifts and the browser morphs it into the counter card. Without
  // view transitions, or when the passenger prefers reduced motion, the card just opens.
  function openCounter() {
    const doc = document as Document & { startViewTransition?: (update: () => void) => unknown };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !doc.startViewTransition) {
      navigate("/card");
      return;
    }
    // The stub has to be on screen for the passenger to see it tear: bring the pass into view first (a jump, not a scroll).
    document.querySelector(".pass")?.scrollIntoView({ block: "center", behavior: "instant" });
    setTearing(true);
    // The stub tears along the perforation (400 ms), then it grows into the counter card.
    window.setTimeout(() => {
      doc.startViewTransition!(() => flushSync(() => navigate("/card")));
    }, 400);
  }

  if (!parsed) return <Navigate to="/paste" replace />;
  // A route with neither end in India: the notice, and no amount.
  const scope = scopeOf(form);
  if (!scope.inScope) {
    return (
      <main className="sheet">
        <ScopeNotice page scope={scope} from={form.from} to={form.to} airline={form.airline} />
      </main>
    );
  }
  if (decision.status !== "ok") return <Navigate to="/check" replace />;

  const { view, steps, nothingOwed } = summarize(form, decision, lang, s);
  const stub = {
    flight: form.flightNumber.trim() || form.airline.trim(),
    route: form.from && form.to ? fill(s.result.pass.route, { from: codeForCity(form.from), to: codeForCity(form.to) }) : form.airline.trim(),
    date: fmtDate(form.dep, lang),
    time: fmtTime(form.dep),
  };
  // The page names clause 3.10.3 when it offers the reason message, so that clause counts here too.
  // The "what you can still do" block names 3.10.3, 3.10.4, 3.9.2 and 3.9.3 too, so they count while it shows.
  const stillVerified = view.tone !== "none" || STILL_CLAUSES.every((id) => defaultRules.clauses[id]?.verified === true);
  const allVerified = view.allClausesVerified && stepClausesVerified(steps, defaultRules) && stillVerified;
  const clauseList = Object.values(defaultRules.clauses);
  const clauseTotal = clauseList.length;
  const verifiedCount = clauseList.filter((c) => c.verified).length;
  const fog = isWeatherCase(decision); // the reason the airline gave is weather or fog: the report is shown as evidence
  const fromCode = codeForCity(form.from);
  const toCode = codeForCity(form.to);
  const listed = checkSnapshot({
    flightNumber: form.flightNumber,
    dep: form.dep,
    event: decision.event,
    from: airportForCode(fromCode) ? fromCode : "",
    to: airportForCode(toCode) ? toCode : "",
  });
  const showList = listCheckApplies(listed);
  const sentence = view.tone === "none" && (view.noCashNote || view.passNote) ? (view.noCashNote ?? s.result.noCashTitle) : null;

  const routeText = form.from && form.to ? fill(s.result.pass.route, { from: form.from.trim(), to: form.to.trim() }) + ", " : "";
  const subtitle = fill(s.result.subtitle, {
    route: routeText,
    date: fmtDate(form.dep, lang),
    time: fmtTime(form.dep),
    event: s.confirm.events[decision.event as keyof typeof s.confirm.events] ?? "",
  });
  const tracking = !sample && Boolean(ladder.sent.customer_care);

  // Nothing owed: the pass is replaced by why. The rows come from the rules file and the engine; what would change them is in Details.
  const nothingSection = (
    <section className="nothing" aria-labelledby="nothing">
      <h2 id="nothing" className="section-title">
        {s.result.nothing.title}
      </h2>
      <ul className="nothing__list">
        {view.rows
          .filter((x) => x.status !== "owed" && x.status !== "conditional")
          .map((x, i) => (
            <li key={i}>
              <span className="owed-row__title">{x.title}</span>
              <span className="owed-row__status">{keepTogether(x.statusLine)}</span>
            </li>
          ))}
      </ul>
    </section>
  );

  const tiers = tiersOf(decision, view, s, steps.some((st) => st.id === "meals"));
  const either = eitherOr(decision);
  const cashRow = fareBoxFor(decision);
  const contactOk = contactSatisfied(decision, facts.contactGiven);
  const R = s.result;

  /** One line of an answer tier: its title, the one condition it carries, and the clause chip; tap it for the paragraph. */
  const tierLine = (t: TierRow, key: string, title: string) => {
    const isOpen = open === key;
    return (
      <div key={key} className={`owed-row owed-row--open${isOpen ? " owed-row--expanded" : ""}`}>
        <button type="button" className="tap" aria-expanded={isOpen} aria-controls={`proof-${key}`} onClick={() => setOpen(isOpen ? null : key)}>
          <span className="tap__text">
            <span className="owed-row__title">{title}</span>
            {t.condition && <span className="owed-row__status">{keepTogether(t.condition)}</span>}
            <KindTag kind="rule" quiet />
          </span>
          <span className="para para--dark">{t.row.cite}</span>
          <span className="tap__go">
            <span className="visually-hidden">{isOpen ? R.proof.hide : R.proof.show}</span>
            <svg className="tap__chev" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
              <path d="M4 7l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </button>
        {isOpen && <ProofPanel id={`proof-${key}`} spec={t.row.proof} />}
      </div>
    );
  };

  const changes = whatWouldChange(form, decision, lang, s, view.changes);

  return (
    <main className="sheet result">
      {sample && (
        <p className="sample-banner" role="note">
          {sample.dayId === "samples" ? s.days.bannerSample : s.days.banner.replace("{day}", dayById(sample.dayId)?.title[lang] ?? "")}
        </p>
      )}

      <header className="result__head">
        {fromCode && toCode && (
          <p className="routeline" aria-hidden="true">
            <span>{fromCode}</span>
            <span className="routeline__line">
              <svg width="22" height="22" viewBox="0 0 24 24" focusable="false">
                <path d="M21 15.5v-1.7L13.5 9V4.2a1.5 1.5 0 0 0-3 0V9L3 13.8v1.7l7.5-2.2v4.1L8.7 18.8v1.4L12 19.3l3.3.9v-1.4l-1.8-1.4v-4.1z" fill="currentColor" transform="rotate(90 12 12)" />
              </svg>
            </span>
            <span>{toCode}</span>
          </p>
        )}
        <h1>{fill(R.titleFlight, { flight: stub.flight })}</h1>
        <ScopeNotes scope={scope} delay={decision.event === "delay"} />
        {sentence && <p className="result__sentence">{keepTogether(sentence)}</p>}
      </header>

      <div className="result__cols" data-first-screen-end>
        <div className="result__col">
          {/* The flight's row, as on the board, and under it the pass (or why nothing is owed) opening out of it. */}
          <div className="ticket">
            <div className="ticket__row">
              {shown && (
                <FlightRow row={cellsFromForm(form)} status={shown} note={nothingOwed ? s.board.nothingOwed : undefined} carry={entrance === "board" && stage !== "settled"} />
              )}
            </div>
            <div className={`reveal${stage === "open" || stage === "settled" ? " reveal--open" : ""}${stage === "settled" ? " reveal--settled" : ""}`} inert={stage === "flip" || stage === "closed"}>
              <div className="reveal__in">
                {nothingOwed ? (
                  nothingSection
                ) : (
                  <Pass
                    compact
                    view={view}
                    stub={stub}
                    labels={{ owed: R.pass.owed, stillOwed: R.pass.stillOwed }}
                    tiles={passTiles(view, s)}
                    tearing={tearing || torn}
                    show={{ ask: R.stubAsk, label: R.showAtCounter, onShow: openCounter }}
                  />
                )}
              </div>
            </div>
          </div>
          {view.noCashNote && view.passNote === undefined && view.noCashBasis && <p className="small">{view.noCashBasis}</p>}
          {view.passNote && view.tone === "none" && <p className="result-lead">{keepTogether(view.passNote)}</p>}

          {/* The two tiers: what is owed whatever the reason, and what depends on it. */}
          {tiers.certain.length > 0 && (
            <section className="tier tier--certain" aria-labelledby="tier-certain">
              <h2 id="tier-certain" className="section-title">
                {R.tiers.certainTitle} <span className="tier__note">{R.tiers.certainNote}</span>
              </h2>
              <div className="owed-list">{tiers.certain.map((t, i) => tierLine(t, `certain-${i}`, t.row.title))}</div>
            </section>
          )}
          {tiers.possible.length > 0 && (
            <section className="tier tier--possible" aria-labelledby="tier-possible">
              <h2 id="tier-possible" className="section-title">
                {R.tiers.possibleTitle} <span className="tier__note">{R.tiers.possibleNote}</span>
              </h2>
              {tiers.reasonLine && <p className="tier__reason">{keepTogether(tiers.reasonLine)}</p>}
              <div className="owed-list">
                {tiers.possible.map((t, i) => tierLine(t, `possible-${i}`, t.row.kind === "cash_compensation" && view.passAmount ? fill(R.tiers.cash, { title: t.row.title, amount: view.passAmount }) : t.row.title))}
              </div>
              {cashRow && (
                <div className="farebox">
                  <label htmlFor="r-fare" className="farebox__label">
                    {R.fareBox.label}
                  </label>
                  <input id="r-fare" inputMode="numeric" className="row__input" value={form.fare} onChange={(e) => setField("fare", e.target.value)} placeholder={s.confirm.farePlaceholder} />
                  <p className="small farebox__hint">{R.fareBox.hint}</p>
                  {decision.event === "cancellation" && cashRow.tierId && cashRow.amount && (
                    <p className="farebox__line">{fill(R.fareBox.line, { amount: fmtRupees(cashRow.amount.tableInr), tier: cashRow.tierId })}</p>
                  )}
                </div>
              )}
              {contactOk && <p className="small">{R.airport.contact}</p>}
            </section>
          )}
        </div>

        <div className="result__col">
          {either && (
            <section className="either" aria-labelledby="either">
              <h2 id="either" className="section-title">
                {R.either.title}
              </h2>
              <blockquote className="rule-quote">
                <p lang="en">“{eitherOrQuote(defaultRules)}”</p>
                <footer>
                  {fill(R.cite, { ids: "3.3.2" })}{" "}
                  <a href={DGCA_SOURCE_URL} target="_blank" rel="noopener noreferrer" className="source-link">
                    {s.foot.source}
                  </a>
                </footer>
              </blockquote>
              <p>{keepTogether(R.either.body)}</p>
              <span className="kind kind--quiet kind--plain kind--suggestion" data-kind="suggestion">
                {R.either.reading}
              </span>
            </section>
          )}

          {steps.length > 0 && (
            <section className="donow" aria-labelledby="donow">
              <h2 id="donow" className="section-title">
                {R.airport.title}
              </h2>
              <ol className="donow__list">
                {steps.map((st) => (
                  <li key={st.id} className="donow__step">
                    <p className="donow__title">
                      {st.id === "reason" && R.airport.reason.title}
                      {st.id === "vouchers" && R.airport.vouchers}
                      {st.id === "meals" && fill(st.conditional ? R.airport.meals.titleIf : R.airport.meals.title, { cite: fill(R.cite, { ids: st.clauses.join(", ") }) })}
                    </p>
                    {st.id === "reason" && <p>{keepTogether(R.airport.reason.body)}</p>}
                    <KindTag kind={STEP_KIND[st.id]} quiet />
                    {st.id === "reason" && (
                      <div className="donow__foot">
                        {st.card && (
                          <Button type="button" variant="secondary" className="btn--auto" onClick={openCounter}>
                            {R.airport.reason.card}
                          </Button>
                        )}
                        <Button type="button" variant="secondary" className="btn--auto" onClick={() => navigate("/reason")}>
                          {R.airport.reason.write}
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      </div>

      {/* A sample has no letter to send, so it shows the letter as a preview, directly after the answer. */}
      {sample && !nothingOwed && <ClaimPreview />}

      <div className="nextcards">
        {!sample && (
          <button type="button" className="nextcard" onClick={() => navigate("/claim")}>
            <span className="nextcard__title">{R.next.claimTitle}</span>
            <span className="nextcard__body">{R.next.claimBody}</span>
          </button>
        )}
        {tracking && (
          <button type="button" className="nextcard" onClick={() => navigate("/follow-up")}>
            <span className="nextcard__title">{R.next.trackTitle}</span>
            <span className="nextcard__body">{R.next.trackBody}</span>
          </button>
        )}
        <div className="nextcard nextcard--action">
          <span className="nextcard__title">{s.reply.openTitle}</span>
          <span className="nextcard__body">{s.reply.openBody}</span>
          <Button type="button" variant="secondary" className="btn--auto" onClick={() => navigate("/reply")}>
            {s.reply.open}
          </Button>
        </div>
      </div>

      {/* No cash owed: what is still open to her, beyond the steps above. */}
      {view.tone === "none" && (
        <section className="still" aria-labelledby="still">
          <h2 id="still" className="section-title">
            {R.still.title}
          </h2>
          <ul className="still__list">
            <li className="still__item">
              <p className="still__title">{R.still.records.title}</p>
              <KindTag kind="suggestion" quiet />
              <p>{keepTogether(R.still.records.body)}</p>
            </li>
            <li className="still__item">
              <p className="still__title">{R.still.grievance.title}</p>
              <KindTag kind="rule" quiet />
              <p>{keepTogether(R.still.grievance.body)}</p>
            </li>
          </ul>
        </section>
      )}

      {/* One closed fold at the bottom: the facts the answer rests on, what would change it, the limits, the rules version and the checker. */}
      <div className="folds">
        <Fold id="details" title={R.details.title} answer={R.details.answer}>
          <p className="small">{s.decides.intro}</p>
          <ul className="decides__facts">
            {decidingFacts(form, sources, decision, lang, s).map((x) => (
              <li key={x.key} className="decides__fact">
                <span className="decides__label">{x.label}</span>
                <span className="decides__value">{keepTogether(x.value)}</span>
                <KindTag kind="message" entered={x.origin === "entered"} missing={x.origin === null} quiet />
              </li>
            ))}
          </ul>
          <h3 className="evidence__title">{s.decides.changesTitle}</h3>
          {changes.length === 0 ? (
            <p className="small">{s.decides.changesNone}</p>
          ) : (
            <ul className="decides__changes">
              {changes.map((c, i) => (
                <li key={i} className="decides__change">
                  <span className="decides__when">{c.when}</span>
                  <span>{keepTogether(`${c.title}: ${c.statusLine}`)}</span>
                  <span className="para para--dark">{c.cite}</span>
                  <KindTag kind="rule" quiet />
                </li>
              ))}
            </ul>
          )}
          {/* Evidence: labelled facts from other sources. They take no part in the decision above. The IndiGo list check
              is shown only when the flight is on the list's own date; on any other date the list says nothing. */}
          {(fog || showList) && (
            <>
              <h3 className="evidence__title">{s.evidence.title}</h3>
              <p className="small">{s.evidence.note}</p>
              {listCheckApplies(listed) && (
                <>
                  <h4 className="evidence__title">{s.evidence.cancelled.title}</h4>
                  <KindTag kind="evidence" quiet />
                  <CancelledEvidence check={listed} route={form.from && form.to ? fill(R.pass.route, { from: fromCode, to: toCode }) : ""} />
                </>
              )}
              {fog && (
                <>
                  <h4 className="evidence__title">{s.evidence.weather.title}</h4>
                  <KindTag kind="evidence" quiet />
                  <WeatherEvidence icao={icaoForCode(fromCode)} dep={form.dep} />
                </>
              )}
            </>
          )}
          <h3 className="evidence__title">{s.limits.title}</h3>
          <ul className="limits__list">
            <li>{fill(s.limits.version, { version: defaultRules._meta.rules_version })}</li>
            <li>{fill(s.limits.verified, { verified: verifiedCount, total: clauseTotal })}</li>
            <li>{s.limits.scope}</li>
          </ul>
          <ul className="limits__list">
            {s.limits.notCovered.map((t) => (
              <li key={t}>
                {keepTogether(t)} <KindTag kind="not_covered" quiet />
              </li>
            ))}
          </ul>
          <TrustLine kind={allVerified ? "checked" : "review"}>{allVerified ? R.checked : R.unverified}</TrustLine>
          <p className="source-label" data-source={source}>
            {R.source[source]}
          </p>
          <p className="small">
            <Link to="/how" className="how-link">
              {s.how.link}
            </Link>
          </p>
        </Fold>
      </div>
    </main>
  );
}

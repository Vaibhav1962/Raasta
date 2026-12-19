import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Link, Navigate, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { cellsFromForm, statusOf, summarize, type StatusKey } from "../lib/departures";
import { passTiles } from "../lib/boardLines";
import { flipDuration, prefersReducedMotion, units } from "../lib/flap";
import { fill, fmtDate, fmtTime, keepTogether } from "../lib/format";
import { airportForCode, codeForCity, icaoForCode } from "../lib/iata";
import { checkSnapshot, listCheckApplies } from "../lib/cancelled";
import { isWeatherCase } from "../lib/weather";
import { STEP_KIND, stepClausesVerified } from "../lib/doNow";
import { decidingFacts, whatWouldChange } from "../lib/decides";
import { CLAIM_KINDS } from "../lib/claimKind";
import { KindTag } from "../ui/KindTag";
import { canAskReasonInWriting } from "../lib/reasonRequest";
import { defaultRules } from "../../../rules";
import { dayById } from "../lib/replay";
import { useClaim } from "../state/claim";
import { useEvaluation } from "../state/evaluation";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";
import { ProofPanel } from "../ui/ProofPanel";
import { AmountChart } from "../ui/AmountChart";
import { Pass } from "../ui/Pass";
import { FlightRow } from "../ui/Departures";
import { Fold } from "../ui/Fold";
import { ClaimPreview } from "../ui/ClaimPreview";
import { CancelledEvidence, WeatherEvidence } from "../ui/Evidence";
import { TrustLine } from "../ui/TrustLine";
import { ScopeNotes, ScopeNotice } from "../ui/ScopeNotice";
import { scopeOf } from "../lib/scope";

/** The paragraphs the "What you can still do" block names. */
const STILL_CLAUSES = ["3.10.3", "3.10.4", "3.9.2", "3.9.3"];

export function Result() {
  const { s, lang } = useLang();
  const navigate = useNavigate();
  const [tearing, setTearing] = useState(false);
  const { form, parsed, sample, ladder, sources } = useClaim();
  const [done, setDone] = useState<Record<string, boolean>>({});
  // One rule open at a time.
  const [open, setOpen] = useState<string | null>(null);
  const { decision, source } = useEvaluation();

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

  // Nothing owed: the pass is replaced by why, and by what the engine says would change it. Both come from the
  // rules file and the engine.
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
        {view.changes.length > 0 && (
          <div className="changebox">
            <h3 className="changebox__title">{s.result.changes.title}</h3>
            <p className="small">{s.result.changes.note}</p>
            <ul className="nothing__list">
              {view.changes.map((c, i) => (
                <li key={i}>
                  <span className="changebox__when">{c.when}</span>
                  <span className="owed-row__title">{c.title}</span>
                  <span className="owed-row__status">{keepTogether(c.statusLine)}</span>
                  <span className="owed-row__cite">{c.cite}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
  );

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
        <h1>{fill(s.result.titleFlight, { flight: stub.flight })}</h1>
        <p className="result__sub">{subtitle}</p>
        <ScopeNotes scope={scope} delay={decision.event === "delay"} />
        {sentence && <p className="result__sentence">{keepTogether(sentence)}</p>}
      </header>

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
                view={view}
                stub={stub}
                labels={{ owed: s.result.pass.owed, stillOwed: s.result.pass.stillOwed }}
                tiles={passTiles(view, s)}
                tearing={tearing || torn}
                show={{ ask: s.result.stubAsk, label: s.result.showAtCounter, onShow: openCounter }}
              />
            )}
          </div>
        </div>
      </div>
      {view.passCap && (
        <p className="small">
          <button type="button" className="link-action" onClick={() => navigate("/check", { state: { focus: "fare" } })}>
            {s.result.enterFare}
          </button>
        </p>
      )}
      {view.noCashNote && view.passNote === undefined && view.noCashBasis && <p className="small">{view.noCashBasis}</p>}
      {view.passNote && view.tone === "none" && <p className="result-lead">{keepTogether(view.passNote)}</p>}

      {/* What to do first. Which steps show comes from the engine's outcome (lib/doNow.ts). */}
      {steps.length > 0 && (
        <section className="donow" aria-labelledby="donow">
          <h2 id="donow" className="section-title">
            {s.result.doNow.title}
          </h2>
          <ol className="donow__list">
            {steps.map((st) => (
              <li key={st.id} className={`donow__step${done[st.id] ? " donow__step--done" : ""}`}>
                <div className="donow__top">
                  <span className="donow__box">
                    <input
                      type="checkbox"
                      className="donow__check"
                      aria-labelledby={`donow-t-${st.id}`}
                      checked={Boolean(done[st.id])}
                      onChange={(e) => setDone((d) => ({ ...d, [st.id]: e.target.checked }))}
                    />
                    <span className="donow__circle" aria-hidden="true" />
                  </span>
                  <p className="donow__title" id={`donow-t-${st.id}`}>
                    {s.result.doNow[st.id].title}
                  </p>
                  <KindTag kind={STEP_KIND[st.id]} />
                </div>
                {st.id === "refund" && <p>{keepTogether(fill(s.result.doNow.refund.body, { options: st.title }))}</p>}
                {st.id === "card" && <p>{keepTogether(s.result.doNow.card.body)}</p>}
                {st.id === "reason" && <p>{keepTogether(s.result.doNow.reason.body)}</p>}
                <div className="donow__foot">
                  {st.id === "card" && (
                    <Button type="button" variant="secondary" className="btn--auto" onClick={openCounter}>
                      {s.result.doNow.card.button}
                    </Button>
                  )}
                  {st.id === "reason" && (
                    <Button type="button" variant="secondary" className="btn--auto" onClick={() => navigate("/reason")}>
                      {s.result.doNow.reason.button}
                    </Button>
                  )}
                  {st.id === "refund" && <span className="para">{st.cite}</span>}
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* A sample has no letter to send, so it shows the letter as a preview, directly after Do this now. */}
      {sample && !nothingOwed && <ClaimPreview />}

      <div className="nextcards">
        {!sample && (
          <button type="button" className="nextcard" onClick={() => navigate("/claim")}>
            <span className="nextcard__title">{s.result.next.claimTitle}</span>
            <span className="nextcard__body">{s.result.next.claimBody}</span>
          </button>
        )}
        {tracking && (
          <button type="button" className="nextcard" onClick={() => navigate("/follow-up")}>
            <span className="nextcard__title">{s.result.next.trackTitle}</span>
            <span className="nextcard__body">{s.result.next.trackBody}</span>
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

      {/* The three reference sections, closed, one under another. */}
      <div className="folds">
        <Fold id="applies" title={s.result.rowsTitle} answer={fill(s.result.rowsAnswer, { n: view.rows.length, open: view.rows.filter((r) => r.status === "owed" || r.status === "conditional").length })}>
          <p className="small">{s.result.proof.hint}</p>
          <div className="owed-list">
            {view.rows.map((r, i) => {
              const key = `row-${i}`;
              const isOpen = open === key;
              return (
                <div key={key} className={`owed-row${r.status === "owed" || r.status === "conditional" ? " owed-row--open" : ""}${isOpen ? " owed-row--expanded" : ""}`}>
                  <button type="button" className="tap" aria-expanded={isOpen} aria-controls={`proof-${key}`} onClick={() => setOpen(isOpen ? null : key)}>
                    <span className="tap__text">
                      <span className="owed-row__title">{r.title}</span>
                      <span className="owed-row__status">{keepTogether(r.statusLine)}</span>
                      <KindTag kind="rule" />
                    </span>
                    <span className="para para--dark">{r.cite}</span>
                    <span className="tap__go">
                      <span className="visually-hidden">{isOpen ? s.result.proof.hide : s.result.proof.show}</span>
                      <svg className="tap__chev" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
                        <path d="M4 7l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                  </button>
                  {isOpen && <ProofPanel id={`proof-${key}`} spec={r.proof} />}
                </div>
              );
            })}
          </div>
        </Fold>

        <Fold id="why" title={s.result.whyTitle} answer={view.why[0]}>
          {view.passTierId && decision.entitlements.some((e) => e.ruleId === "cancel.cash" && e.tierId === view.passTierId) && <AmountChart tierId={view.passTierId} />}
          <ul className="why-list">
            {view.why.map((w, i) => {
              const key = `why-${i}`;
              const isOpen = open === key;
              return (
                <li key={key}>
                  <button type="button" className="tap" aria-expanded={isOpen} aria-controls={`proof-${key}`} onClick={() => setOpen(isOpen ? null : key)}>
                    <span className="tap__text">
                      {keepTogether(w)}
                      <KindTag kind={view.whyKinds[i] ?? "rule"} />
                    </span>
                    <span className="tap__go">
                      <span className="visually-hidden">{isOpen ? s.result.proof.hide : s.result.proof.show}</span>
                      <svg className="tap__chev" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
                        <path d="M4 7l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                  </button>
                  {isOpen && view.whyProofs[i] && <ProofPanel id={`proof-${key}`} spec={view.whyProofs[i]!} />}
                </li>
              );
            })}
          </ul>
        </Fold>

        <Fold id="decides" title={s.decides.title} answer={s.decides.answer}>
          <p className="small">{s.decides.intro}</p>
          <ul className="decides__facts">
            {decidingFacts(form, sources, decision, lang, s).map((x) => (
              <li key={x.key} className="decides__fact">
                <span className="decides__label">{x.label}</span>
                <span className="decides__value">{keepTogether(x.value)}</span>
                <KindTag kind="message" entered={x.origin === "entered"} missing={x.origin === null} />
              </li>
            ))}
          </ul>
          <h3 className="evidence__title">{s.decides.changesTitle}</h3>
          {(() => {
            const changes = whatWouldChange(form, decision, lang, s, view.changes);
            return changes.length === 0 ? (
              <p className="small">{s.decides.changesNone}</p>
            ) : (
              <ul className="decides__changes">
                {changes.map((c, i) => (
                  <li key={i} className="decides__change">
                    <span className="decides__when">{c.when}</span>
                    <span>{keepTogether(`${c.title}: ${c.statusLine}`)}</span>
                    <span className="para para--dark">{c.cite}</span>
                    <KindTag kind="rule" />
                  </li>
                ))}
              </ul>
            );
          })()}
        </Fold>

        {/* Evidence: labelled facts from other sources. They take no part in the decision above. The IndiGo list check
            is shown only when the flight is on the list's own date; on any other date the list says nothing. */}
        {(fog || showList) && (
          <Fold id="evidence" title={s.evidence.title} answer={s.evidence.answer}>
            <p className="small">{s.evidence.note}</p>
            {listCheckApplies(listed) && (
              <>
                <h3 className="evidence__title">{s.evidence.cancelled.title}</h3>
                <KindTag kind="evidence" />
                <CancelledEvidence check={listed} route={form.from && form.to ? fill(s.result.pass.route, { from: fromCode, to: toCode }) : ""} />
              </>
            )}
            {fog && (
              <>
                <h3 className="evidence__title">{s.evidence.weather.title}</h3>
                <KindTag kind="evidence" />
                <WeatherEvidence icao={icaoForCode(fromCode)} dep={form.dep} />
              </>
            )}
          </Fold>
        )}
        <Fold id="limits" title={s.limits.title} answer={fill(s.limits.answer, { version: defaultRules._meta.rules_version, verified: verifiedCount, total: clauseTotal })}>
          <ul className="limits__list">
            <li>{fill(s.limits.version, { version: defaultRules._meta.rules_version })}</li>
            <li>{fill(s.limits.verified, { verified: verifiedCount, total: clauseTotal })}</li>
            <li>{s.limits.scope}</li>
            <li>{s.limits.advice}</li>
          </ul>
          <h3 className="evidence__title">{s.limits.notCoveredTitle}</h3>
          <ul className="limits__list">
            {s.limits.notCovered.map((t) => (
              <li key={t}>
                {keepTogether(t)} <KindTag kind="not_covered" />
              </li>
            ))}
          </ul>
        </Fold>

        <Fold id="legend" title={s.kinds.legendTitle} answer={s.kinds.legendAnswer}>
          {lang === "hi" && <p className="small">{s.kinds.unreviewed}</p>}
          <ul className="legend">
            {CLAIM_KINDS.map((k) => (
              <li key={k} className="legend__item">
                <KindTag kind={k} />
                <span>{s.kinds[k].means}</span>
              </li>
            ))}
            <li className="legend__item">
              <KindTag kind="message" entered />
              <span>{s.kinds.enteredMeans}</span>
            </li>
          </ul>
        </Fold>
      </div>

      {/* No cash owed: what is still open to her. Each item is there only when it is true for this flight. */}
      {view.tone === "none" && (
        <section className="still" aria-labelledby="still">
          <h2 id="still" className="section-title">
            {s.result.still.title}
          </h2>
          <p className="small">{s.result.still.intro}</p>
          <ul className="still__list">
            {canAskReasonInWriting(decision) && (
              <li className="still__item">
                <p className="still__title">{s.result.still.reason.title}</p>
                <KindTag kind="rule" />
                <p>{keepTogether(s.result.still.reason.body)}</p>
                <Button type="button" variant="secondary" className="btn--auto" onClick={() => navigate("/reason")}>
                  {s.result.still.reason.button}
                </Button>
              </li>
            )}
            {steps.some((st) => st.id === "refund") && (
              <li className="still__item">
                <p className="still__title">{s.result.still.refund.title}</p>
                <KindTag kind="rule" />
                <p>{keepTogether(fill(s.result.still.refund.body, { options: steps.find((st) => st.id === "refund")!.title }))}</p>
              </li>
            )}
            <li className="still__item">
              <p className="still__title">{s.result.still.records.title}</p>
              <KindTag kind="suggestion" />
              <p>{keepTogether(s.result.still.records.body)}</p>
            </li>
            <li className="still__item">
              <p className="still__title">{s.result.still.grievance.title}</p>
              <KindTag kind="rule" />
              <p>{keepTogether(s.result.still.grievance.body)}</p>
            </li>
          </ul>
        </section>
      )}

      <TrustLine kind={allVerified ? "checked" : "review"}>{allVerified ? s.result.checked : s.result.unverified}</TrustLine>
      <p className="source-label" data-source={source}>
        {s.result.source[source]}
      </p>

      <p className="small">
        <Link to="/how" className="how-link">
          {s.how.link}
        </Link>
      </p>
      <p className="small">{s.disclaimer}</p>
    </main>
  );
}

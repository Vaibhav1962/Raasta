import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { Navigate, useNavigate } from "react-router-dom";
import { defaultRules } from "../../../rules";
import { describeOutcome } from "../lib/describe";
import { fill, fmtDate, fmtTime } from "../lib/format";
import { airportForCode, codeForCity, icaoForCode } from "../lib/iata";
import { checkSnapshot } from "../lib/cancelled";
import { isFogCase } from "../lib/weather";
import { evaluate } from "../lib/form";
import { doNowSteps, stepClausesVerified } from "../lib/doNow";
import { laterEntitlements } from "../lib/later";
import { dayById } from "../lib/replay";
import { useClaim } from "../state/claim";
import { useEvaluation } from "../state/evaluation";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";
import { ProofPanel } from "../ui/ProofPanel";
import { AmountChart } from "../ui/AmountChart";
import { Pass } from "../ui/Pass";
import { CancelledEvidence, WeatherEvidence } from "../ui/Evidence";
import { TrustLine } from "../ui/TrustLine";

export function Result() {
  const { s, lang } = useLang();
  const navigate = useNavigate();
  const [tearing, setTearing] = useState(false);
  const { form, parsed, sample, ladder } = useClaim();
  const [done, setDone] = useState<Record<string, boolean>>({});
  // One rule open at a time.
  const [open, setOpen] = useState<string | null>(null);
  const { decision, source } = useEvaluation();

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
    window.setTimeout(() => {
      doc.startViewTransition!(() => flushSync(() => navigate("/card")));
    }, 180);
  }

  if (!parsed) return <Navigate to="/" replace />;
  if (decision.status !== "ok") return <Navigate to="/check" replace />;

  const view = describeOutcome(decision, lang, s, defaultRules, laterEntitlements(form, decision));
  const stub = {
    flight: form.flightNumber.trim() || form.airline.trim(),
    route: form.from && form.to ? fill(s.result.pass.route, { from: codeForCity(form.from), to: codeForCity(form.to) }) : form.airline.trim(),
    date: fmtDate(form.dep, lang),
    time: fmtTime(form.dep),
  };
  const steps = doNowSteps(decision, view);
  // The page names clause 3.10.3 when it offers the reason message, so that clause counts here too.
  const allVerified = view.allClausesVerified && stepClausesVerified(steps, defaultRules);
  const fog = isFogCase(decision);
  const fromCode = codeForCity(form.from);
  const toCode = codeForCity(form.to);
  const listed = checkSnapshot({
    flightNumber: form.flightNumber,
    dep: form.dep,
    event: decision.event,
    from: airportForCode(fromCode) ? fromCode : "",
    to: airportForCode(toCode) ? toCode : "",
  });
  const sentence = view.tone === "none" && (view.noCashNote || view.passNote) ? (view.noCashNote ?? s.result.noCashTitle) : null;

  const routeText = form.from && form.to ? fill(s.result.pass.route, { from: form.from.trim(), to: form.to.trim() }) + ", " : "";
  const subtitle = fill(s.result.subtitle, {
    route: routeText,
    date: fmtDate(form.dep, lang),
    time: fmtTime(form.dep),
    event: s.confirm.events[decision.event as keyof typeof s.confirm.events] ?? "",
  });
  const tracking = !sample && Boolean(ladder.sent.customer_care);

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
        {sentence && <p className="result__sentence">{sentence}</p>}
      </header>

      <Pass
        view={view}
        stub={stub}
        labels={{ owed: s.result.pass.owed, stillOwed: s.result.pass.stillOwed }}
        tearing={tearing}
        show={{ ask: s.result.stubAsk, label: s.result.showAtCounter, onShow: openCounter }}
      />
      {view.noCashNote && view.passNote === undefined && view.noCashBasis && <p className="small">{view.noCashBasis}</p>}
      {view.passNote && view.tone === "none" && <p className="result-lead">{view.passNote}</p>}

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
                </div>
                {st.id === "refund" && <p>{fill(s.result.doNow.refund.body, { options: st.title })}</p>}
                {st.id === "card" && <p>{s.result.doNow.card.body}</p>}
                {st.id === "reason" && <p>{s.result.doNow.reason.body}</p>}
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

      {/* Nothing owed: say why, and what the engine says would change it. Both come from the rules file and the engine. */}
      {steps.length === 0 && (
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
                  <span className="owed-row__status">{x.statusLine}</span>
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
                    <span className="owed-row__status">{c.statusLine}</span>
                    <span className="owed-row__cite">{c.cite}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {view.passTierId && decision.entitlements.some((e) => e.ruleId === "cancel.cash" && e.tierId === view.passTierId) && <AmountChart tierId={view.passTierId} />}

      <section aria-labelledby="applies">
        <h2 id="applies" className="section-title">
          {s.result.rowsTitle}
        </h2>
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
                    <span className="owed-row__status">{r.statusLine}</span>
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
      </section>

      <section aria-labelledby="why">
        <h2 id="why" className="section-title">
          {s.result.whyTitle}
        </h2>
        <ul className="why-list">
          {view.why.map((w, i) => {
            const key = `why-${i}`;
            const isOpen = open === key;
            return (
              <li key={key}>
                <button type="button" className="tap" aria-expanded={isOpen} aria-controls={`proof-${key}`} onClick={() => setOpen(isOpen ? null : key)}>
                  <span className="tap__text">{w}</span>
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
      </section>

      {/* Evidence: labelled facts from other sources. They take no part in the decision above. */}
      {(fog || listed.kind !== "not_applicable") && (
        <section aria-labelledby="evidence" className="evidence">
          <h2 id="evidence" className="section-title">
            {s.evidence.title}
          </h2>
          <p className="small">{s.evidence.note}</p>
          {listed.kind !== "not_applicable" && (
            <>
              <h3 className="evidence__title">{s.evidence.cancelled.title}</h3>
              <CancelledEvidence check={listed} route={form.from && form.to ? fill(s.result.pass.route, { from: fromCode, to: toCode }) : ""} />
            </>
          )}
          {fog && (
            <>
              <h3 className="evidence__title">{s.evidence.weather.title}</h3>
              <WeatherEvidence icao={icaoForCode(fromCode)} dep={form.dep} />
            </>
          )}
        </section>
      )}

      <TrustLine kind={allVerified ? "checked" : "review"}>{allVerified ? s.result.checked : s.result.unverified}</TrustLine>
      <p className="source-label" data-source={source}>
        {s.result.source[source]}
      </p>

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
        <button type="button" className="nextcard" onClick={() => navigate("/reply")}>
          <span className="nextcard__title">{s.reply.open}</span>
          <span className="nextcard__body">{s.reply.openBody}</span>
        </button>
      </div>
      <p className="small">{s.disclaimer}</p>
    </main>
  );
}

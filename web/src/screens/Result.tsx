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
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";
import { ProofPanel } from "../ui/ProofPanel";
import { Pass } from "../ui/Pass";
import { CancelledEvidence, WeatherEvidence } from "../ui/Evidence";
import { TrustLine } from "../ui/TrustLine";

export function Result() {
  const { s, lang } = useLang();
  const navigate = useNavigate();
  const [tearing, setTearing] = useState(false);
  const { form, parsed, sample } = useClaim();
  // One rule open at a time.
  const [open, setOpen] = useState<string | null>(null);
  const { decision } = useMemo(() => evaluate(form), [form]);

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

  return (
    <main className="sheet">
      {sample && (
        <p className="sample-banner" role="note">
          {sample.dayId === "samples" ? s.days.bannerSample : s.days.banner.replace("{day}", dayById(sample.dayId)?.title[lang] ?? "")}
        </p>
      )}

      {/* What to do first, ahead of the pass. Which steps show comes from the engine's outcome (lib/doNow.ts). */}
      {steps.length > 0 && (
        <section className="donow" aria-labelledby="donow">
          <h2 id="donow" className="section-title">
            {s.result.doNow.title}
          </h2>
          <ol className="donow__list">
            {steps.map((st) => (
              <li key={st.id} className="donow__step">
                {st.id === "refund" && (
                  <>
                    <p className="donow__title">{s.result.doNow.refund.title}</p>
                    <p>{fill(s.result.doNow.refund.body, { options: st.title })}</p>
                    <p className="owed-row__cite">{st.cite}</p>
                  </>
                )}
                {st.id === "card" && (
                  <>
                    <p className="donow__title">{s.result.doNow.card.title}</p>
                    <p>{s.result.doNow.card.body}</p>
                    <Button type="button" variant="secondary" onClick={openCounter}>
                      {s.result.doNow.card.button}
                    </Button>
                  </>
                )}
                {st.id === "reason" && (
                  <>
                    <p className="donow__title">{s.result.doNow.reason.title}</p>
                    <p>{s.result.doNow.reason.body}</p>
                    <Button type="button" variant="secondary" onClick={() => navigate("/reason")}>
                      {s.result.doNow.reason.button}
                    </Button>
                  </>
                )}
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

      {/* The honest case says its sentence (page 13) directly above the pass; otherwise the heading is for screen readers. */}
      {sentence ? <h1>{sentence}</h1> : <h1 className="visually-hidden">{s.result.title}</h1>}

      <Pass view={view} stub={stub} labels={{ owed: s.result.pass.owed, stillOwed: s.result.pass.stillOwed }} tearing={tearing} />
      {view.noCashNote && view.passNote === undefined && view.noCashBasis && <p className="small">{view.noCashBasis}</p>}
      {view.passNote && view.tone === "none" && <p className="result-lead">{view.passNote}</p>}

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
              <div key={key} className={`owed-row${r.status === "owed" || r.status === "conditional" ? " owed-row--open" : ""}`}>
                <button type="button" className="tap" aria-expanded={isOpen} aria-controls={`proof-${key}`} onClick={() => setOpen(isOpen ? null : key)}>
                  <span className="tap__text">
                    <span className="owed-row__title">{r.title}</span>
                    <span className="owed-row__status">{r.statusLine}</span>
                    <span className="owed-row__cite">{r.cite}</span>
                  </span>
                  <span className="tap__go">{isOpen ? s.result.proof.hide : s.result.proof.show}</span>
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
                  <span className="tap__go">{isOpen ? s.result.proof.hide : s.result.proof.show}</span>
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

      <div className="actions">
        {!sample && (
          <Button type="button" onClick={() => navigate("/claim")}>
            {s.result.claim}
          </Button>
        )}
      </div>
      <p className="small">{s.disclaimer}</p>
    </main>
  );
}

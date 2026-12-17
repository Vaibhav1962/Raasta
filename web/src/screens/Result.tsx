import { useEffect, useMemo, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { defaultRules } from "../../../rules";
import { describeOutcome } from "../lib/describe";
import { fill, fmtDate, fmtTime } from "../lib/format";
import { codeForCity } from "../lib/iata";
import { evaluate } from "../lib/form";
import { dayById } from "../lib/replay";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";
import { ProofPanel } from "../ui/ProofPanel";
import { Pass } from "../ui/Pass";
import { TrustLine } from "../ui/TrustLine";

export function Result() {
  const { s, lang } = useLang();
  const navigate = useNavigate();
  const location = useLocation();
  const arrivedByTap = (location.state as { reveal?: boolean } | null)?.reveal === true;
  // Remembered from the first render: clearing the navigation state below must not cancel the animation.
  const [reveal] = useState(arrivedByTap);
  const { form, parsed, sample } = useClaim();
  // One rule open at a time.
  const [open, setOpen] = useState<string | null>(null);
  const { decision } = useMemo(() => evaluate(form), [form]);

  // The reveal belongs to the tap that opened this screen, so a reload or a Back does not replay it.
  useEffect(() => {
    if (arrivedByTap) navigate(location.pathname, { replace: true, state: null });
  }, [arrivedByTap, navigate, location.pathname]);

  if (!parsed) return <Navigate to="/" replace />;
  if (decision.status !== "ok") return <Navigate to="/check" replace />;

  const view = describeOutcome(decision, lang, s, defaultRules);
  const stub = {
    flight: form.flightNumber.trim() || form.airline.trim(),
    route: form.from && form.to ? fill(s.result.pass.route, { from: codeForCity(form.from), to: codeForCity(form.to) }) : form.airline.trim(),
    date: fmtDate(form.dep, lang),
    time: fmtTime(form.dep),
  };
  const sentence = view.tone === "none" && (view.noCashNote || view.passNote) ? (view.noCashNote ?? s.result.noCashTitle) : null;

  return (
    <main className="sheet">
      {/* The honest case leads with its sentence (page 13); otherwise the pass leads and the heading is for screen readers. */}
      {sentence ? <h1>{sentence}</h1> : <h1 className="visually-hidden">{s.result.title}</h1>}
      {sample && (
        <p className="sample-banner" role="note">
          {sample.dayId === "samples" ? s.days.bannerSample : s.days.banner.replace("{day}", dayById(sample.dayId)?.title[lang] ?? "")}
        </p>
      )}

      <Pass view={view} stub={stub} labels={{ owed: s.result.pass.owed, stillOwed: s.result.pass.stillOwed }} reveal={reveal} />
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

      <TrustLine kind={view.allClausesVerified ? "checked" : "review"}>{view.allClausesVerified ? s.result.checked : s.result.unverified}</TrustLine>

      <div className="actions">
        <Button type="button" onClick={() => navigate("/card")}>
          {s.result.counter}
        </Button>
        {!sample && (
          <Button type="button" variant="secondary" onClick={() => navigate("/claim")}>
            {s.result.claim}
          </Button>
        )}
      </div>
      <p className="small">{s.disclaimer}</p>
    </main>
  );
}

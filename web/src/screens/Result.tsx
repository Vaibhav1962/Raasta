import { useMemo } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { defaultRules } from "../../../rules";
import { describeOutcome } from "../lib/describe";
import { fmtDate } from "../lib/format";
import { evaluate } from "../lib/form";
import { dayById } from "../lib/replay";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";
import { Pass } from "../ui/Pass";
import { TrustLine } from "../ui/TrustLine";

export function Result() {
  const { s, lang } = useLang();
  const navigate = useNavigate();
  const { form, parsed, sample } = useClaim();
  const { decision } = useMemo(() => evaluate(form), [form]);

  if (!parsed) return <Navigate to="/" replace />;
  if (decision.status !== "ok") return <Navigate to="/check" replace />;

  const view = describeOutcome(decision, lang, s, defaultRules);
  const stub = [`${form.airline} ${form.flightNumber}`.trim(), fmtDate(form.dep, lang)].filter(Boolean);

  return (
    <main className="sheet">
      <button type="button" className="back" onClick={() => navigate(-1)}>
        {s.back}
      </button>
      <h1>{s.result.title}</h1>
      {sample && (
        <p className="sample-banner" role="note">
          {s.days.banner.replace("{day}", dayById(sample.dayId)?.title[lang] ?? "")}
        </p>
      )}

      <Pass view={view} stub={stub} />
      {view.noCashNote && <p className="no-cash-note">{view.noCashNote}</p>}
      {view.noCashBasis && <p className="small">{view.noCashBasis}</p>}

      <section aria-labelledby="applies">
        <h2 id="applies" className="section-title">
          {s.result.rowsTitle}
        </h2>
        <div className="owed-list">
          {view.rows.map((r) => (
            <div key={`${r.kind}-${r.ruleId}`} className={`owed-row${r.status === "owed" || r.status === "conditional" ? " owed-row--open" : ""}`}>
              <p className="owed-row__title">{r.title}</p>
              <p className="owed-row__status">{r.statusLine}</p>
              <p className="owed-row__cite">{r.cite}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="why">
        <h2 id="why" className="section-title">
          {s.result.whyTitle}
        </h2>
        <ul className="why-list">
          {view.why.map((w) => (
            <li key={w}>{w}</li>
          ))}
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

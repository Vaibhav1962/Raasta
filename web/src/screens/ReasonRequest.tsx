import { useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { defaultRules } from "../../../rules";
import { copyText, downloadText } from "../lib/clipboard";
import { airlineEntry } from "../lib/directory";
import { fill } from "../lib/format";
import { evaluate } from "../lib/form";
import { mailtoHref, type LetterInput } from "../lib/letter";
import { canAskReasonInWriting, chooseReasonRequest, reasonSubject, REASON_CLAUSE } from "../lib/reasonRequest";
import { useClaim } from "../state/claim";
import { useEvaluation } from "../state/evaluation";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";
import { FieldRow } from "../ui/FieldRow";
import { LetterView } from "../ui/LetterView";
import { TrustLine } from "../ui/TrustLine";

/** The short message that asks the airline for the reason in writing. Same checks and same send path as the claim letter. */
export function ReasonRequest() {
  const { s } = useLang();
  const { form, parsed, name, setName, sample } = useClaim();
  const { facts, decision } = useEvaluation();
  const [copied, setCopied] = useState(false);

  const input = useMemo<LetterInput | null>(
    () => (decision.status === "ok" && canAskReasonInWriting(decision) ? { outcome: decision, facts, rules: defaultRules, airline: form.airline, from: form.from.trim(), to: form.to.trim(), name } : null),
    [decision, facts, form.airline, form.from, form.to, name],
  );
  const chosen = useMemo(() => (input ? chooseReasonRequest(input) : null), [input]);

  if (!parsed) return <Navigate to="/paste" replace />;
  if (!input || !chosen) return <Navigate to="/result" replace />;

  const entry = airlineEntry(form.airline);
  const care = entry?.customer_care;
  const isPortal = care?.kind === "portal";
  const address = care?.kind === "email" ? (care.email ?? null) : null;
  const portalHref = care?.kind === "portal" ? (care.portal_url ?? care.page_url ?? null) : null;
  const clauseVerified = defaultRules.clauses[REASON_CLAUSE]?.verified === true;
  const nameMissing = name.trim().length === 0;
  const canSend = !sample && chosen.check.ok && !nameMissing;
  const c = s.reason;
  const claim = s.claim;

  return (
    <main className="sheet">
      <h1>{fill(c.title, { airline: form.airline })}</h1>
      {sample && <p className="sample-banner" role="note">{c.sampleNote}</p>}

      <section className="rows" aria-label={fill(c.title, { airline: form.airline })}>
        <FieldRow label={claim.to} note={entry ? undefined : fill(claim.unverifiedAirline, { airline: form.airline })}>
          <span>{isPortal ? fill(claim.openPortal, { airline: form.airline }) : fill(claim.toValue, { airline: form.airline })}</span>
        </FieldRow>
        <FieldRow label={claim.nameLabel} htmlFor="f-name" needs={!sample && nameMissing ? claim.nameNeeded : undefined}>
          <input id="f-name" className="row__input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder={claim.namePlaceholder} />
        </FieldRow>
      </section>

      <section aria-labelledby="reason-title">
        <h2 id="reason-title" className="section-title">
          {c.letterTitle}
        </h2>
        <LetterView text={chosen.text} check={chosen.check} note={c.letterNote} />
        <TrustLine kind={clauseVerified ? "checked" : "review"}>{clauseVerified ? s.result.checked : s.result.unverified}</TrustLine>
      </section>

      <div className="actions">
        {isPortal ? (
          <>
            <Button type="button" disabled={!canSend || !portalHref} onClick={() => portalHref && window.open(portalHref, "_blank", "noopener,noreferrer")}>
              {fill(claim.openPortal, { airline: form.airline })}
            </Button>
            <p className="small">{claim.portalNote}</p>
          </>
        ) : (
          <>
            <Button
              type="button"
              disabled={!canSend}
              onClick={() => {
                window.location.href = mailtoHref(address, reasonSubject(input), chosen.text);
              }}
            >
              {c.send}
            </Button>
            <p className="small">{c.sendNote}</p>
          </>
        )}
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            copyText(chosen.text).then(
              () => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              },
              () => undefined,
            );
          }}
        >
          {copied ? claim.copied : c.copy}
        </Button>
        <Button type="button" variant="secondary" onClick={() => downloadText(`praapya-reason-${form.flightNumber.replace(/\s+/g, "-")}.txt`, chosen.text)}>
          {c.download}
        </Button>
      </div>
      <p className="small">{s.disclaimer}</p>
    </main>
  );
}

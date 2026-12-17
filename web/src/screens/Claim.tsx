import { useMemo, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { tracedSpans } from "../../../checker/check";
import { defaultRules } from "../../../rules";
import { airlineEntry } from "../lib/directory";
import { fill } from "../lib/format";
import { evaluate } from "../lib/form";
import { chooseLetter, letterSubject, mailtoHref, type LetterInput } from "../lib/letter";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";
import { FieldRow } from "../ui/FieldRow";
import { TrustLine } from "../ui/TrustLine";

/** Mail links break in some apps past about 2,000 characters. */
const SAFE_LINK_LENGTH = 1900;

function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  return new Promise((resolve, reject) => {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    ok ? resolve() : reject(new Error("copy failed"));
  });
}

export function Claim() {
  const { s } = useLang();
  const navigate = useNavigate();
  const { form, parsed, name, setName } = useClaim();
  const { facts, decision } = useMemo(() => evaluate(form), [form]);
  const [copied, setCopied] = useState(false);

  const input = useMemo<LetterInput | null>(
    () => (decision.status === "ok" ? { outcome: decision, facts, rules: defaultRules, airline: form.airline, from: form.from.trim(), to: form.to.trim(), name } : null),
    [decision, facts, form.airline, form.from, form.to, name],
  );
  const chosen = useMemo(() => (input ? chooseLetter(input) : null), [input]);

  if (!parsed) return <Navigate to="/" replace />;
  if (!input || !chosen) return <Navigate to="/check" replace />;

  const entry = airlineEntry(form.airline);
  const address = entry?.customer_care.kind === "email" ? (entry.customer_care.email ?? null) : null;
  const href = mailtoHref(address, letterSubject(input), chosen.text);
  const nameMissing = name.trim().length === 0;
  const canSend = chosen.check.ok && !nameMissing;
  const c = s.claim;

  // The letter with everything the checker traced underlined in green.
  const parts: { text: string; traced: boolean }[] = [];
  let at = 0;
  for (const sp of tracedSpans(chosen.text)) {
    if (sp.start > at) parts.push({ text: chosen.text.slice(at, sp.start), traced: false });
    parts.push({ text: chosen.text.slice(sp.start, sp.end), traced: true });
    at = sp.end;
  }
  if (at < chosen.text.length) parts.push({ text: chosen.text.slice(at), traced: false });

  const n = chosen.check.numbers.checked;
  const q = chosen.check.quotes.checked;

  const download = () => {
    const url = URL.createObjectURL(new Blob([chosen.text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `raasta-claim-${form.flightNumber.replace(/\s+/g, "-")}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="sheet">
      <button type="button" className="back" onClick={() => navigate(-1)}>
        {s.back}
      </button>
      <h1>{fill(c.title, { airline: form.airline })}</h1>

      <section className="rows" aria-label={c.title.replace("{airline}", form.airline)}>
        <FieldRow label={c.to} note={address ? undefined : fill(c.noAddress, { airline: form.airline, where: entry?.website ?? c.whereGeneric })}>
          <span>{fill(c.toValue, { airline: form.airline })}</span>
        </FieldRow>
        <FieldRow label={c.nameLabel} htmlFor="f-name" needs={nameMissing ? c.nameNeeded : undefined}>
          <input id="f-name" className="row__input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder={c.namePlaceholder} />
        </FieldRow>
      </section>

      <section aria-labelledby="letter-title">
        <h2 id="letter-title" className="section-title">
          {c.letterTitle}
        </h2>
        <div className="letter">
          {parts.map((p, i) => (p.traced ? <span key={i} className="trace">{p.text}</span> : <span key={i}>{p.text}</span>))}
        </div>
        <p className="small letter-note">{c.letterNote}</p>
      </section>

      <section className="checks" aria-live="polite">
        {chosen.usedStandard && <p className="note">{c.usedStandard}</p>}
        {chosen.check.ok ? (
          <>
            {n > 0 && <TrustLine kind="checked">{n === 1 ? c.checkNumbersOne : fill(c.checkNumbers, { n })}</TrustLine>}
            {q > 0 && <TrustLine kind="checked">{q === 1 ? c.checkQuotesOne : fill(c.checkQuotes, { n: q })}</TrustLine>}
            <TrustLine kind="checked">{c.checkDetails}</TrustLine>
          </>
        ) : (
          <p className="error" role="alert">
            {c.blocked}
          </p>
        )}
      </section>

      <div className="actions">
        <Button
          type="button"
          disabled={!canSend}
          onClick={() => {
            window.location.href = href;
          }}
        >
          {c.send}
        </Button>
        <p className="small">{c.sendNote}</p>
        {href.length > SAFE_LINK_LENGTH && <p className="small">{c.tooLong}</p>}
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            copyText(chosen.text).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            }, () => undefined);
          }}
        >
          {copied ? c.copied : c.copy}
        </Button>
        <Button type="button" variant="secondary" onClick={download}>
          {c.download}
        </Button>
      </div>
      <p className="small">{s.disclaimer}</p>
    </main>
  );
}

import { useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { defaultRules } from "../../../rules";
import { DGCA_SOURCE_URL } from "../lib/links";
import { copyText, downloadText } from "../lib/clipboard";
import { describeOutcome, type ResultView } from "../lib/describe";
import { airlineEntry } from "../lib/directory";
import { fill } from "../lib/format";
import { evaluate } from "../lib/form";
import { buildLadder, GAP_DAYS, nowLocal } from "../lib/ladder";
import { mailtoHref, type LetterInput } from "../lib/letter";
import {
  buildFollowUp,
  caseReply,
  excerpt,
  followUpSubject,
  openCash,
  rulesFor,
  readReply,
  type CaseMatch,
  type NextRung,
  type ReplyContext,
} from "../lib/replyReader";
import { useClaim } from "../state/claim";
import { useEvaluation } from "../state/evaluation";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";
import { FieldRow } from "../ui/FieldRow";
import { GmailOpen } from "../ui/GmailOpen";
import { LetterView } from "../ui/LetterView";

/** Mail links break in some apps past about 2,000 characters. */
const SAFE_LINK_LENGTH = 1900;
/** How many of the passenger's own passages one case shows. */
const SHOWN = 2;

/**
 * "Airline replied?": she pastes the airline's reply, and plain phrase lists say what kind of answer it is.
 * The pasted text lives only in this component's state: it is not put in the claim, the browser's storage, a log or a request.
 */
export function ReplyReader() {
  const { s, lang } = useLang();
  const { form, parsed, name, setName, ladder, sample } = useClaim();
  const { facts, decision } = useEvaluation();
  const [text, setText] = useState("");
  const [read, setRead] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const input = useMemo<LetterInput | null>(
    () => (decision.status === "ok" ? { outcome: decision, facts, rules: defaultRules, airline: form.airline, from: form.from.trim(), to: form.to.trim(), name } : null),
    [decision, facts, form.airline, form.from, form.to, name],
  );
  const entry = airlineEntry(form.airline);
  const next: NextRung = (buildLadder(entry, ladder, nowLocal()).find((st) => st.number > 1 && st.status !== "sent")?.key ?? "nodal_officer") as NextRung;
  const reading = useMemo(() => (read === null ? null : readReply(read)), [read]);
  const docs = reading?.cases.find((c) => c.id === "documents")?.docs ?? [];
  const ctx = useMemo<ReplyContext | null>(() => (input ? { input, next, docs } : null), [input, next, docs]);
  const followUp = useMemo(() => (reading && ctx ? buildFollowUp(reading.cases.map((c) => c.id), ctx) : null), [reading, ctx]);

  if (!parsed) return <Navigate to="/paste" replace />;
  if (decision.status !== "ok" || !input || !ctx) return <Navigate to="/check" replace />;

  const view = describeOutcome(decision, lang, s, defaultRules);
  const c = s.reply;
  const claim = s.claim;
  const care = entry?.customer_care;
  const isPortal = care?.kind === "portal";
  const address = care?.kind === "email" ? (care.email ?? null) : null;
  const portalHref = care?.kind === "portal" ? (care.portal_url ?? care.page_url ?? null) : null;
  const nameMissing = name.trim().length === 0;
  const canSend = !sample && Boolean(followUp?.check.ok) && !nameMissing;
  const href = followUp ? mailtoHref(address, followUpSubject(input), followUp.text) : "";

  return (
    <main className="sheet reply">
      <header className="reply__head">
        <h1>{c.title}</h1>
        <p>{c.intro}</p>
      </header>
      {sample && (
        <p className="sample-banner" role="note">
          {c.sampleNote}
        </p>
      )}

      <section className="reply__paste" aria-label={c.label}>
        <label htmlFor="reply-text" className="section-title">
          {c.label}
        </label>
        <textarea
          id="reply-text"
          className="field-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={c.placeholder}
          autoComplete="off"
          spellCheck={false}
        />
        <div className="actions">
          <Button type="button" className="btn--auto" disabled={text.length === 0} onClick={() => setRead(text)}>
            {c.read}
          </Button>
        </div>
      </section>

      {reading && read !== null && followUp && (
        <>
          <section aria-labelledby="found-title" className="reply__found">
            <h2 id="found-title" className="section-title">
              {c.foundTitle}
            </h2>
            {reading.none ? (
              <div className="replycase replycase--plain">
                <h3>{c.noMatch.title}</h3>
                <p>{c.noMatch.body}</p>
                <p className="note">{c.noMatch.next}</p>
              </div>
            ) : (
              <>
                <p className="small">{c.foundNote}</p>
                {reading.cases.map((m) => (
                  <CaseCard key={m.id} match={m} text={read} input={input} ctx={ctx} view={view} next={next} />
                ))}
              </>
            )}
          </section>

          <section aria-labelledby="letter-title" className="reply__letter">
            <h2 id="letter-title" className="section-title">
              {c.letterTitle}
            </h2>
            <FieldRow label={claim.nameLabel} htmlFor="f-name" needs={!sample && nameMissing ? claim.nameNeeded : undefined}>
              <input id="f-name" className="row__input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder={claim.namePlaceholder} />
            </FieldRow>
            <LetterView text={followUp.text} check={followUp.check} note={c.letterNote} />
            {followUp.short && <p className="small">{c.shortNote}</p>}
            <div className="reply__hindi" lang="hi">
              <h3>{c.hindiTitle}</h3>
              <ul>
                {followUp.hindi.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>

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
                      window.location.href = href;
                    }}
                  >
                    {claim.send}
                  </Button>
                  <p className="small">{claim.sendNote}</p>
                  <GmailOpen
                    airline={form.airline}
                    stage="customer_care"
                    subject={followUpSubject(input)}
                    body={followUp?.text ?? ""}
                    sample={Boolean(sample)}
                    disabled={!followUp?.check.ok || (!sample && nameMissing)}
                  />
                  {href.length > SAFE_LINK_LENGTH && <p className="small">{claim.tooLong}</p>}
                </>
              )}
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  copyText(followUp.text).then(
                    () => {
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 2000);
                    },
                    () => undefined,
                  );
                }}
              >
                {copied ? claim.copied : claim.copy}
              </Button>
              <Button type="button" variant="secondary" onClick={() => downloadText(`praapya-reply-${form.flightNumber.replace(/\s+/g, "-")}.txt`, followUp.text)}>
                {claim.download}
              </Button>
            </div>
          </section>
        </>
      )}
      <p className="small">{s.disclaimer}</p>
    </main>
  );
}

/** One matched case: what the airline said (her own words), what the rules say, what she can reply. */
function CaseCard({ match, text, input, ctx, view, next }: { match: CaseMatch; text: string; input: LetterInput; ctx: ReplyContext; view: ResultView; next: NextRung }) {
  const { s, lang } = useLang();
  const c = s.reply;
  const rules = rulesFor(match.id, input);
  const cash = openCash(input);
  const cashRow = view.rows.find((r) => r.kind === "cash_compensation");

  // The same sentence is not shown twice.
  const seen = new Set<string>();
  const shown = match.hits
    .map((h) => excerpt(text, h))
    .filter((e) => {
      const key = `${e.before}${e.match}${e.after}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const technical = match.id === "extraordinary" ? match.hits.find((h) => h.kind === "technical") : undefined;

  return (
    <article className="replycase" aria-labelledby={`case-${match.id}`}>
      <h3 id={`case-${match.id}`}>{c.cases[match.id]}</h3>

      <div className="replycase__part">
        <h4>{c.said}</h4>
        {shown.slice(0, SHOWN).map((e, i) => (
          <blockquote className="said" key={i}>
            {e.cutStart && "…"}
            {e.before}
            <mark className="src">{e.match}</mark>
            {e.after}
            {e.cutEnd && "…"}
          </blockquote>
        ))}
        {shown.length > SHOWN && <p className="small">{fill(c.morePassages, { n: shown.length - SHOWN })}</p>}
      </div>

      <div className="replycase__part">
        <h4>{c.rules}</h4>
        {match.id === "voucher" && (
          <>
            <p>{cash ? c.plain.voucher : c.plain.voucherNoCash}</p>
            {cash && view.passAmount && <EngineLine view={view} />}
          </>
        )}
        {match.id === "extraordinary" && (
          <>
            <p>{c.plain.extraordinary}</p>
            {technical && <p className="note">{fill(c.plain.technical, { word: technical.phrase })}</p>}
            {cash?.conditions.includes("unless_extraordinary_circumstances") && <EngineLine view={view} />}
          </>
        )}
        {match.id === "refund_only" &&
          (cash ? (
            <>
              <p>{c.plain.refundCash}</p>
              <EngineLine view={view} />
            </>
          ) : (
            <>
              <p>{c.plain.refundNoCash}</p>
              {cashRow && <p className="small">{cashRow.statusLine}</p>}
            </>
          ))}
        {match.id === "documents" && <p>{c.plain.documents}</p>}
        {match.id === "rejection" && <p>{fill(c.plain.rejection, { step: fill(s.follow.steps[next], { airline: input.airline }), days: GAP_DAYS })}</p>}
        {rules.quotes.map((q, i) => (
          <blockquote className="rule-quote" key={i}>
            <p lang="en">“{q.text}”</p>
            <footer>
              {fill(s.result.cite, { ids: q.clauseId })}{" "}
              <a href={DGCA_SOURCE_URL} target="_blank" rel="noopener noreferrer">
                {s.foot.source}
              </a>
            </footer>
          </blockquote>
        ))}
      </div>

      <div className="replycase__part">
        <h4>{c.canReply}</h4>
        <p className="replytext" lang="en">
          {caseReply(match.id, ctx)}
        </p>
      </div>
    </article>
  );
}

/** What the engine says for this flight, in its own words: the condition, then the amount, as on the pass. */
function EngineLine({ view }: { view: ResultView }) {
  const { s } = useLang();
  return (
    <p className="engineline">
      <span className="small">{s.reply.engineSays}</span>
      {view.passCondition && <span>{view.passCondition}</span>}
      {view.passAmount && <strong>{view.passAmount}</strong>}
      {view.passNote && <span>{view.passNote}</span>}
    </p>
  );
}

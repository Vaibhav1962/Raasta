import { useMemo, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { defaultRules } from "../../../rules";
import { copyText, downloadText } from "../lib/clipboard";
import { airlineEntry } from "../lib/directory";
import { chooseEscalation, type EscalationInput, type EscalationStep } from "../lib/escalation";
import { fill, fmtDate, fmtTime, fmtLongDate } from "../lib/format";
import { evaluate } from "../lib/form";
import { buildIcs } from "../lib/ics";
import { LadderPanel } from "../ui/LadderPanel";
import { LADDER_API, WORD_FOR_REPLY } from "../lib/ladderApi";
import { buildLadder, GAP_DAYS, markSent, nowLocal, recordReply, STEP_ORDER, type Reply, type StepKey, type StepView } from "../lib/ladder";
import { mailtoHref } from "../lib/letter";
import { quoteBetween } from "../lib/quotes";
import { useClaim } from "../state/claim";
import { useEvaluation } from "../state/evaluation";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";
import { FieldRow } from "../ui/FieldRow";
import { GmailOpen } from "../ui/GmailOpen";
import { LetterView } from "../ui/LetterView";

const SAFE_LINK_LENGTH = 1900;

export function Followup() {
  const { s, lang } = useLang();
  const f = s.follow;
  const navigate = useNavigate();
  const { form, parsed, name, ladder, setLadder, serverClaimId, sample } = useClaim();
  const { facts, decision } = useEvaluation();
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState(false);

  const entry = airlineEntry(form.airline);
  const now = nowLocal();
  const steps = buildLadder(entry, ladder, now);
  const isPortal = entry?.customer_care.kind === "portal";
  const firstSent = ladder.sent.customer_care ?? "";
  const ready = steps.find((st) => st.number > 1 && st.status === "ready" && st.key !== "consumer_commission");
  const blocked = steps.find((st) => st.status === "blocked");
  const next = steps.find((st) => st.number > 1 && (st.status === "waiting" || st.status === "ready" || st.status === "blocked") && st.key !== "consumer_commission");

  const airline = form.airline;
  const statusLine = (st: StepView): string => {
    switch (st.status) {
      case "sent":
        return fill(st.key === "customer_care" && isPortal ? f.status.sentPortal : f.status.sentEmail, { date: fmtDate(st.sentAt!, lang) });
      case "ready":
        return f.status.ready;
      case "waiting":
        return fill(f.status.waiting, { date: fmtDate(st.dueAt!, lang) });
      case "blocked":
        return f.status.blocked;
      case "last":
        return f.status.last;
      case "resolved":
        return f.status.resolved;
      case "upcoming":
        return (f.status.upcoming as Record<string, string>)[st.key] ?? "";
    }
  };

  const sentSummary = fill(isPortal ? f.filedLine : f.sentLine, { airline, date: fmtDate(firstSent, lang), time: fmtTime(firstSent) });

  // The next letter, drafted for review.
  const escalation = useEscalation({ ready, ladder, entry, form, facts, decision, name });

  const calendar = () => {
    const due = next?.dueAt;
    if (!due) return;
    const stamp = nowLocal();
    downloadText(
      "praapya-reminders.ics",
      buildIcs(
        [
          {
            uid: `${next!.key}-${form.flightNumber.replace(/\s+/g, "")}-${due.slice(0, 10)}@praapya`,
            date: due.slice(0, 10),
            summary: fill(f.calendarSummary, { airline }),
            description: fill(f.calendarBody, { days: GAP_DAYS }),
          },
        ],
        stamp,
      ),
      "text/calendar;charset=utf-8",
    );
  };

  const reply = (outcome: Reply["outcome"]) => {
    setLadder((l) => recordReply(l, { at: nowLocal(), outcome }));
    setAsking(false);
    // Only the word goes to the server (paid, refused or more_info), never the reply she pasted.
    if (LADDER_API && serverClaimId) void LADDER_API.event(serverClaimId, WORD_FOR_REPLY[outcome]);
  };

  const sentNext = (key: StepKey) => {
    setLadder((l) => markSent(l, key, nowLocal()));
    if (LADDER_API && serverClaimId) void LADDER_API.event(serverClaimId, "sent");
  };

  // Every hook has run by here, so these redirects are safe.
  if (!parsed) return <Navigate to="/paste" replace />;
  if (sample) return <Navigate to="/result" replace />;
  if (decision.status !== "ok") return <Navigate to="/check" replace />;
  if (!ladder.sent.customer_care) return <Navigate to="/claim" replace />;

  return (
    <main className="sheet">
      <h1>{isPortal ? f.titleFiled : f.title}</h1>
      <p>{sentSummary}</p>
      {next?.dueAt && (
        <Button type="button" variant="secondary" onClick={calendar}>
          {f.calendar}
        </Button>
      )}

      {ready && (
        <p className="deadline" role="status">
          {fill(f.deadline, { days: GAP_DAYS, airline })}
        </p>
      )}

      <section aria-labelledby="steps">
        <h2 id="steps" className="section-title">
          {f.stepsTitle}
        </h2>
        <ol className="ladder">
          {steps.map((st) => (
            <li key={st.key} className={`ladder__step ladder__step--${st.status}`}>
              <span className="ladder__n" aria-hidden="true">
                {st.number}
              </span>
              <div>
                <p className="ladder__title">{fill(f.steps[st.key], { airline })}</p>
                <p className="ladder__status">{statusLine(st)}</p>
                {st.status === "last" && <ConsumerQuote />}
              </div>
            </li>
          ))}
        </ol>
        <p className="small">{fill(f.gapNote, { days: GAP_DAYS })}</p>
        <LadderPanel claimId={serverClaimId} airline={airline} />
        {!entry && <p className="note">{fill(f.unverified, { airline })}</p>}
      </section>

      {isPortal && !ladder.sent.nodal_officer && (
        <FieldRow label={f.caseIdLabel} htmlFor="f-case" needs={blocked ? f.status.blocked : undefined} note={f.caseIdHint}>
          <input
            id="f-case"
            className="row__input"
            value={ladder.caseId}
            onChange={(e) => {
              const v = e.target.value;
              setLadder((l) => ({ ...l, caseId: v }));
            }}
            placeholder={f.caseIdPlaceholder}
          />
        </FieldRow>
      )}

      {ready && escalation && (
        <section aria-labelledby="next-title" className="next">
          <h2 id="next-title" className="section-title">
            {f.nextTitle}
          </h2>
          <p className="small">{f.nextFor[ready.key as EscalationStep]}</p>
          {escalation.step !== "airsewa" && (
            <FieldRow label={f.to} note={escalation.address ? undefined : fill(f.unverified, { airline })}>
              <span>{escalation.address ?? ""}</span>
            </FieldRow>
          )}
          <LetterView text={escalation.chosen.text} check={escalation.chosen.check} />
          <div className="actions">
            {escalation.step === "airsewa" ? (
              <>
                <Button type="button" variant="secondary" onClick={() => window.open(ready.address, "_blank", "noopener,noreferrer")}>
                  {f.openAirsewa}
                </Button>
                <p className="small">{f.airsewaNote}</p>
                {!ready.verified && <p className="small">{f.airsewaUnverified}</p>}
              </>
            ) : (
              <>
                <Button
                  type="button"
                  disabled={!escalation.chosen.check.ok}
                  onClick={() => {
                    window.location.href = escalation.href;
                  }}
                >
                  {f.sendEmail}
                </Button>
                <p className="small">{f.sendNote}</p>
                {escalation.href.length > SAFE_LINK_LENGTH && <p className="small">{s.claim.tooLong}</p>}
                {(escalation.step === "nodal_officer" || escalation.step === "appellate_authority") && (
                  <GmailOpen airline={airline} stage={escalation.step} subject={escalation.subject} body={escalation.chosen.text} sample={Boolean(sample)} disabled={!escalation.chosen.check.ok} />
                )}
              </>
            )}
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                copyText(escalation.chosen.text).then(
                  () => {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 2000);
                  },
                  () => undefined,
                )
              }
            >
              {copied ? s.claim.copied : s.claim.copy}
            </Button>
            <Button type="button" variant="secondary" disabled={!escalation.chosen.check.ok} onClick={() => sentNext(ready.key)}>
              {ready.key === "airsewa" ? f.iFiled : f.iSent}
            </Button>
          </div>
        </section>
      )}

      <section aria-labelledby="reply-title" className="replypanel">
        <h2 id="reply-title" className="visually-hidden">
          {f.reply}
        </h2>
        {ladder.reply && !asking ? (
          <p className="note" role="status">
            {fill(f.replyDone[ladder.reply.outcome], { airline, days: GAP_DAYS })}
          </p>
        ) : null}
        {asking ? (
          <div className="reply-choices" role="group" aria-label={fill(f.replyAsk, { airline })}>
            <p>{fill(f.replyAsk, { airline })}</p>
            <Button type="button" variant="secondary" onClick={() => reply("paid")}>
              {f.replyPaid}
            </Button>
            <Button type="button" variant="secondary" onClick={() => reply("refused")}>
              {f.replyRefused}
            </Button>
            <Button type="button" variant="secondary" onClick={() => reply("more_info")}>
              {f.replyMore}
            </Button>
          </div>
        ) : (
          <>
            <Button type="button" variant="secondary" onClick={() => setAsking(true)}>
              {f.reply}
            </Button>
            <Button type="button" variant="secondary" onClick={() => navigate("/reply")}>
              {s.reply.open}
            </Button>
          </>
        )}
      </section>

      <p className="small">{s.disclaimer}</p>
    </main>
  );
}

function ConsumerQuote() {
  const { s } = useLang();
  const q = quoteBetween(defaultRules, "3.9.3", "the passenger has liberty", "laws.");
  return (
    <>
      <p className="small">{s.follow.consumerHelp}</p>
      <blockquote className="rule-quote">
        <p>“{q.text}”</p>
        <footer>{`CAR ${q.clauseId}`}</footer>
      </blockquote>
    </>
  );
}

/** Drafts the next letter for the step that is ready, from the same outcome as the claim. */
function useEscalation(args: {
  ready: StepView | undefined;
  ladder: ReturnType<typeof useClaim>["ladder"];
  entry: ReturnType<typeof airlineEntry>;
  form: ReturnType<typeof useClaim>["form"];
  facts: ReturnType<typeof evaluate>["facts"];
  decision: ReturnType<typeof evaluate>["decision"];
  name: string;
}) {
  const { ready, ladder, entry, form, facts, decision, name } = args;
  return useMemo(() => {
    if (!ready || decision.status !== "ok") return null;
    const step = ready.key as EscalationStep;
    const prior = STEP_ORDER.filter((k) => ladder.sent[k]).map((k) => ({ key: k, at: ladder.sent[k]! }));
    const input: EscalationInput = {
      outcome: decision,
      facts,
      rules: defaultRules,
      airline: form.airline,
      from: form.from.trim(),
      to: form.to.trim(),
      name,
      step,
      prior,
      ...(entry?.customer_care.kind === "portal" && ladder.caseId.trim() ? { caseId: ladder.caseId.trim() } : {}),
    };
    const chosen = chooseEscalation(input);
    const address = ready.address;
    const subject = `Escalation: flight ${facts.flightNumber}, ${fmtLongDate(facts.scheduledDeparture!)}`;
    return { step, chosen, address, subject, href: mailtoHref(step === "airsewa" ? null : (address ?? null), subject, chosen.text) };
  }, [ready, ladder, entry, form, facts, decision, name]);
}

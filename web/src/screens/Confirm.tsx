import { useEffect, useMemo } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import type { EventType } from "../../../rules";
import { defaultRules } from "../../../rules";
import { boardLines } from "../lib/boardLines";
import { describeOutcome } from "../lib/describe";
import { fill } from "../lib/format";
import { evaluate, problems, timesProblem, type Form, type FormKey } from "../lib/form";
import { useClaim } from "../state/claim";
import { useEvaluation } from "../state/evaluation";
import { useLang } from "../state/lang";
import { Board } from "../ui/Board";
import { Button } from "../ui/Button";
import { Choice } from "../ui/Choice";
import { FieldRow } from "../ui/FieldRow";
import { MessageWithSources } from "../ui/MessageWithSources";
import { TrustLine } from "../ui/TrustLine";
import { ScopeNotice } from "../ui/ScopeNotice";
import { scopeOf } from "../lib/scope";

type YesNo = "yes" | "no";
type YesNoUnsure = "yes" | "no" | "unsure";

export function Confirm() {
  const { s, lang } = useLang();
  const c = s.confirm;
  const navigate = useNavigate();
  const location = useLocation();
  const { form, sources, parsed, message, setField } = useClaim();
  // "Enter your fare" on another screen lands here with the fare box focused.
  const focusFare = (location.state as { focus?: string } | null)?.focus === "fare";
  useEffect(() => {
    if (focusFare) document.getElementById("f-fare")?.focus();
  }, [focusFare]);
  const { decision } = useEvaluation();
  const scope = scopeOf(form);
  const probs = useMemo(() => problems(decision, form), [decision, form]);

  if (!parsed) return <Navigate to="/paste" replace />;

  // The live answer: the same view the result screen builds, from the same engine, as the fields change.
  const live = decision.status === "ok" ? describeOutcome(decision, lang, s, defaultRules) : null;
  const liveLines = live ? boardLines(live) : [];

  const text = (key: FormKey) => (e: { target: { value: string } }) => setField(key, e.target.value as never);
  // A departure left empty because two dates or times could be it says so ("check this"), not only "we couldn't find it".
  const checkHint = (key: FormKey) => (key === "dep" && !form.dep ? (parsed.ambiguous?.includes("date") ? c.hints.checkDate : parsed.ambiguous?.includes("time") ? c.hints.checkTime : undefined) : undefined);
  const needs = (key: FormKey) => (probs.missing.has(key) ? (checkHint(key) ?? (c.hints as Record<string, string>)[key]) : undefined);
  const timesIssue = timesProblem(form);
  const error = (key: FormKey) => {
    if (!probs.invalid.has(key)) return undefined;
    const known = c.invalid as Record<string, string>;
    return known[key] ?? c.invalid.other;
  };
  const row = (key: FormKey) => ({ tag: sources[key], needs: needs(key), error: error(key) });

  const event = form.event;

  // One tap when the event is unclear: not found at all, or read from a word that can mean something else ("late").
  const eventKinds: EventType[] = ["cancellation", "delay", "denied_boarding"];
  const unsure = sources.event !== "entered" && (!form.event ? parsed.looksLikeFlightMessage : parsed.eventLow === true);
  const readWord = parsed.event && message ? message.slice(parsed.event.span.start, parsed.event.span.end) : "";
  const yesNo: { value: YesNo; label: string }[] = [
    { value: "yes", label: c.yes },
    { value: "no", label: c.no },
  ];

  return (
    <main className="sheet">
      <h1>{c.title}</h1>

      <div className="confirm">
      <div className="confirm__main">
      {message && (
        <section aria-labelledby="your-message" className="message-box">
          <p id="your-message" className="small message-box__label">
            {c.yourMessage}
          </p>
          <MessageWithSources text={message} parsed={parsed} />
        </section>
      )}

      {unsure && (
        <section className="suggest" aria-labelledby="suggest-title">
          <p id="suggest-title" className="suggest__text">
            {form.event ? fill(c.suggest.low, { word: readWord, event: c.events[form.event as EventType] }) : c.suggest.missing}
          </p>
          <div className="suggest__buttons">
            {(form.event ? [form.event as EventType, ...eventKinds.filter((k) => k !== form.event)] : eventKinds).map((k, i) => (
              <button key={k} type="button" className="chip" onClick={() => setField("event", k)}>
                {form.event ? fill(i === 0 ? c.suggest.yes : c.suggest.other, { event: c.events[k] }) : c.events[k]}
              </button>
            ))}
          </div>
        </section>
      )}

      {timesIssue && (
        <section className="suggest" role="alert" aria-labelledby="times-title">
          <p id="times-title" className="suggest__text">
            <strong>{c.timesNotice.title}.</strong> {c.timesNotice.toldAfter} {c.timesNotice.none}
          </p>
        </section>
      )}

      <section aria-label={c.title} className="rows">
        <FieldRow label={c.event} htmlFor="f-event" {...row("event")}>
          <select id="f-event" className="row__input" value={form.event} onChange={text("event")}>
            <option value="">{c.add}</option>
            {(["cancellation", "delay", "denied_boarding"] as EventType[]).map((e) => (
              <option key={e} value={e}>
                {c.events[e]}
              </option>
            ))}
          </select>
        </FieldRow>

        <FieldRow label={c.flight} htmlFor="f-airline" {...row("flightNumber")} needs={needs("airline") ?? needs("flightNumber")}>
          <input id="f-airline" className="row__input row__input--short" aria-label={c.airlineLabel} value={form.airline} onChange={text("airline")} placeholder={c.add} />
          <input id="f-number" className="row__input row__input--short" aria-label={c.flightNumberLabel} value={form.flightNumber} onChange={text("flightNumber")} placeholder={c.add} />
        </FieldRow>

        <FieldRow label={c.route} htmlFor="f-from" tag={sources.from}>
          <input id="f-from" className="row__input row__input--short" aria-label={c.fromLabel} value={form.from} onChange={text("from")} placeholder={c.fromLabel} />
          <input id="f-to" className="row__input row__input--short" aria-label={c.toLabel} value={form.to} onChange={text("to")} placeholder={c.toLabel} />
        </FieldRow>

        <FieldRow label={c.dep} htmlFor="f-dep" {...row("dep")}>
          <input id="f-dep" type="datetime-local" className="row__input" value={form.dep} onChange={text("dep")} />
        </FieldRow>

        <FieldRow label={c.arr} htmlFor="f-arr" {...row("arr")}>
          <input id="f-arr" type="datetime-local" className="row__input" value={form.arr} onChange={text("arr")} />
        </FieldRow>

        {event === "cancellation" && (
          <>
            <FieldRow label={c.told} htmlFor="f-told" {...row("told")}>
              <input id="f-told" type="datetime-local" className="row__input" value={form.told} onChange={text("told")} />
            </FieldRow>
            <FieldRow label={c.reason} htmlFor="f-reason" tag={sources.reason}>
              <input id="f-reason" className="row__input row__input--text" value={form.reason} onChange={text("reason")} placeholder={c.reasonPlaceholder} />
            </FieldRow>
            <FieldRow label={c.contact} labelId="l-contact" stack {...row("contact")}>
              <Choice<YesNo> labelId="l-contact" value={form.contact} options={yesNo} onChange={(v) => setField("contact", v)} />
            </FieldRow>
          </>
        )}

        {event === "delay" && (
          <>
            <FieldRow label={c.delayed} htmlFor="f-delayed" {...row("delayed")}>
              <input id="f-delayed" type="datetime-local" className="row__input" value={form.delayed} onChange={text("delayed")} />
            </FieldRow>
            <FieldRow label={c.reason} htmlFor="f-reason" tag={sources.reason}>
              <input id="f-reason" className="row__input row__input--text" value={form.reason} onChange={text("reason")} placeholder={c.reasonPlaceholder} />
            </FieldRow>
            <FieldRow label={c.checkedIn} labelId="l-checked" stack tag={sources.checkedIn} note={c.hints.checkedIn}>
              <Choice<YesNo> labelId="l-checked" value={form.checkedIn} options={yesNo} onChange={(v) => setField("checkedIn", v)} />
            </FieldRow>
            <FieldRow label={c.domestic} labelId="l-domestic" stack tag={sources.domestic} needs={needs("domestic")} note={c.hints.domestic}>
              <Choice<YesNo> labelId="l-domestic" value={form.domestic} options={yesNo} onChange={(v) => setField("domestic", v)} />
            </FieldRow>
          </>
        )}

        {event === "denied_boarding" && (
          <>
            <FieldRow
              label={c.alt}
              labelId="l-alt"
              stack
              tag={sources.alt}
              needs={needs("alt")}
              note={c.hints.alt}
            >
              <Choice<"none" | "taken">
                labelId="l-alt"
                value={form.alt}
                options={[
                  { value: "none", label: c.altOptions.none },
                  { value: "taken", label: c.altOptions.taken },
                ]}
                onChange={(v) => setField("alt", v as Form["alt"])}
              />
            </FieldRow>
            {form.alt === "taken" && (
              <FieldRow label={c.altAt} htmlFor="f-altat" {...row("altAt")}>
                <input id="f-altat" type="datetime-local" className="row__input" value={form.altAt} onChange={text("altAt")} />
              </FieldRow>
            )}
            <FieldRow label={c.oversold} labelId="l-over" stack tag={sources.oversold} note={c.hints.oversold}>
              <Choice<YesNoUnsure>
                labelId="l-over"
                value={form.oversold}
                options={[...yesNo, { value: "unsure", label: c.unsure }]}
                onChange={(v) => setField("oversold", v)}
              />
            </FieldRow>
          </>
        )}

        <FieldRow label={c.fare} htmlFor="f-fare" tag={sources.fare} note={c.hints.fare} error={error("fare")}>
          <input id="f-fare" inputMode="numeric" className="row__input" value={form.fare} onChange={text("fare")} placeholder={c.farePlaceholder} />
        </FieldRow>
      </section>

      <div className="confirm-end">
        <TrustLine kind="review">{c.trustReview}</TrustLine>
        <p className="small">{c.readBy}</p>
      </div>
      </div>

      <aside className="confirm__side" aria-labelledby="live-title">
        <h2 id="live-title" className={scope.inScope ? "confirm__live-title" : "visually-hidden"}>
          {c.liveTitle}
        </h2>
        {!scope.inScope ? (
          <ScopeNotice scope={scope} from={form.from} to={form.to} airline={form.airline} />
        ) : live ? (
          <>
            <Board variant="dark" size="card" lines={liveLines} flipKey={liveLines.join("|")} />
            {(live.passNote ?? live.noCashNote) && <p className="confirm__why">{live.passNote ?? live.noCashNote}</p>}
            {live.passCap && (
              <button type="button" className="link-action confirm__fare" onClick={() => document.getElementById("f-fare")?.focus()}>
                {s.result.enterFare}
              </button>
            )}
          </>
        ) : (
          <p className="confirm__waiting">{c.liveWaiting}</p>
        )}
        <Button type="button" disabled={decision.status !== "ok" && scope.inScope} onClick={() => navigate("/result", { state: { from: "flip" } })}>
          {scope.inScope ? c.submit : s.scope.seeNotice}
        </Button>
        {decision.status !== "ok" && scope.inScope && <p className="small submit-note">{c.missingCount}</p>}
      </aside>
      </div>
      <p className="small">{s.disclaimer}</p>
    </main>
  );
}

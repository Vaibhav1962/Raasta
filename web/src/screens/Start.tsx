import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router-dom";
import { deviceToday, extractFields } from "../lib/extract";
import { formFromParsed } from "../lib/form";
import { departureRows, rowForSample, statusOf, summarize, type StatusKey } from "../lib/departures";
import { flipDuration, prefersReducedMotion, units } from "../lib/flap";
import { fill, fmtRupees } from "../lib/format";
import { defaultRules } from "../../../rules";
import { SAMPLES_ID, runSample, sampleList, type Sample } from "../lib/samples";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";
import { LOW_CONFIDENCE, OcrError, lowConfidenceWords, readScreenshot } from "../lib/ocr";
import { OcrReview } from "../ui/OcrReview";
import { DepartureBoard } from "../ui/Departures";

export function Start() {
  const { s, lang } = useLang();
  const navigate = useNavigate();
  const claim = useClaim();
  const [message, setMessage] = useState(claim.message);
  const [reading, setReading] = useState(false);
  const [notFlight, setNotFlight] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  type Ocr = { kind: "idle" } | { kind: "reading"; progress: number } | { kind: "review"; text: string; low: string[] } | { kind: "error"; message: string };
  const [ocr, setOcr] = useState<Ocr>({ kind: "idle" });
  const empty = message.trim().length === 0;

  // The hero board: five rows. Two are the samples' own flights, three are invented and labelled as samples.
  // One invented row flips from ON TIME to CANCELLED once when the page loads, and that is the only motion
  // the page makes by itself. Picking a sample flips its row to the status the engine gives it (below).
  const today = useMemo(deviceToday, []);
  const rows = useMemo(() => departureRows(today), [today]);
  const samples = sampleList();
  const reduced = prefersReducedMotion();
  const [statuses, setStatuses] = useState<Record<string, StatusKey>>(() =>
    Object.fromEntries(rows.map((r) => [r.id, r.autoplay && reduced ? "cancelled" : r.status])),
  );
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<string | null>(null);
  const [carry, setCarry] = useState<string | null>(null);
  const alive = useRef(true);
  const busy = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    const auto = rows.find((r) => r.autoplay);
    if (!auto || reduced) return;
    const t = window.setTimeout(() => setStatuses((p) => ({ ...p, [auto.id]: "cancelled" })), 900);
    return () => window.clearTimeout(t);
  }, [rows, reduced]);
  const topCash = Math.max(...defaultRules.rules["cancel.cash"].tiers.map((x) => x.amount_inr));

  // A sample fills the box and goes through the real parser and engine. Its row on the board flips to the
  // status the engine gives it, then the row is carried to the result, where it opens into the pass.
  async function useSample(sample: Sample) {
    if (busy.current) return;
    const run = runSample(sample, today);
    setMessage(run.message);
    setNotFlight(false);
    claim.begin(run.message, run.parsed, run.form, run.sources, { dayId: SAMPLES_ID, passengerId: sample.id });
    const row = rowForSample(rows, sample);
    const status = statusOf(run.decision);
    if (!row || !status || run.decision.status !== "ok") {
      navigate("/result", { state: { from: "board" } });
      return;
    }
    busy.current = true;
    const { nothingOwed } = summarize(run.form, run.decision, lang, s);
    const flips = (statuses[row.id] ?? row.status) !== status;
    setPicked(row.id);
    setStatuses((p) => ({ ...p, [row.id]: status }));
    setNotes((p) => ({ ...p, [row.id]: nothingOwed ? s.board.nothingOwed : "" }));
    const go = () => navigate("/result", { state: { from: "board" } });
    if (reduced) {
      go();
      return;
    }
    await new Promise((r) => window.setTimeout(r, flips ? flipDuration(units(s.board.status[statuses[row.id] ?? row.status].toLocaleUpperCase("en")), units(s.board.status[status].toLocaleUpperCase("en"))) + 300 : 300));
    if (!alive.current) return;
    const doc = document as Document & { startViewTransition?: (update: () => void) => unknown };
    if (!doc.startViewTransition) {
      go();
      return;
    }
    flushSync(() => setCarry(row.id));
    doc.startViewTransition(() => flushSync(go));
  }

  async function check(text: string = message) {
    setReading(true);
    setNotFlight(false);
    const parsed = await extractFields(text);
    setReading(false);
    if (!parsed.looksLikeFlightMessage) {
      setNotFlight(true);
      return false;
    }
    const { form, sources } = formFromParsed(parsed);
    claim.begin(text, parsed, form, sources);
    navigate("/check");
    return true;
  }

  // A screenshot is read on this device, shown for correction, and only then treated as a message.
  async function onFile(file: File | undefined) {
    if (!file) return;
    setNotFlight(false);
    setOcr({ kind: "reading", progress: 0 });
    try {
      const result = await readScreenshot(file, (progress) => setOcr({ kind: "reading", progress }));
      setOcr({ kind: "review", text: result.text, low: lowConfidenceWords(result.words, LOW_CONFIDENCE) });
    } catch (e) {
      const kind = e instanceof OcrError ? e.kind : "failed";
      setOcr({ kind: "error", message: kind === "not_image" ? s.ocr.notImage : kind === "no_text" ? s.ocr.noText : s.ocr.failed });
    }
  }

  return (
    <main className="start">
      <section className="hero on-night" aria-labelledby="hero-title">
        <span className="hero__pole hero__pole--l" aria-hidden="true" />
        <span className="hero__pole hero__pole--r" aria-hidden="true" />
        <div className="hero__in">
          <h1 id="hero-title">{s.start.heroTitle}</h1>
          <p className="hero__sub">{s.start.heroBody}</p>
          <div className="hero__board">
            <DepartureBoard rows={rows} statuses={statuses} notes={notes} pickedId={picked} carryId={carry} />
            <p className="hero__note">{s.board.sampleNote}</p>
          </div>
          <div className="hero__try">
            <p className="hero__try-title" id="samples-title">
              {s.start.samplesTitle}
            </p>
            <div className="hero__samples" role="group" aria-labelledby="samples-title">
              {samples.map((smp) => (
                <button key={smp.id} type="button" className="chip chip--night" onClick={() => void useSample(smp)}>
                  {smp.label[lang]}
                </button>
              ))}
            </div>
            <p className="hero__note">{s.start.samplesNote}</p>
          </div>
        </div>
      </section>

      <section className="paste" aria-labelledby="paste-title">
        <div className="paste__in">
          <h2 id="paste-title">{s.start.pasteTitle}</h2>
          {ocr.kind === "review" ? (
            <OcrReview
              text={ocr.text}
              low={ocr.low}
              onText={(t) => setOcr({ kind: "review", text: t, low: ocr.low })}
              onUse={async () => {
                setMessage(ocr.text);
                if (await check(ocr.text)) setOcr({ kind: "idle" });
              }}
              onAnother={() => fileInput.current?.click()}
            />
          ) : (
            <>
              <label htmlFor="message" className="visually-hidden">
                {s.start.messageLabel}
              </label>
              <textarea
                id="message"
                ref={box}
                className="field-text"
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  setNotFlight(false);
                }}
                placeholder={s.start.messagePlaceholder}
                aria-describedby={notFlight ? "not-flight" : undefined}
              />
              {notFlight && (
                <p id="not-flight" className="error" role="alert">
                  {s.start.notFlight}
                </p>
              )}
              <div className="paste__actions">
                <Button type="button" className="btn--auto" disabled={empty || reading || ocr.kind === "reading"} onClick={() => check()}>
                  {reading ? s.start.reading : s.start.check}
                </Button>
                <button type="button" className="btn btn--secondary btn--auto" disabled={ocr.kind === "reading"} onClick={() => fileInput.current?.click()}>
                  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
                    <path d="M9 12V3m0 0L5.5 6.5M9 3l3.5 3.5M3 12.5v2h12v-2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  {s.ocr.upload}
                </button>
              </div>
              <p className="small">{s.ocr.privacy}</p>
            </>
          )}
          {ocr.kind === "reading" && (
            <p className="note" role="status">
              {s.ocr.reading} {Math.round(ocr.progress * 100)}%
            </p>
          )}
          {ocr.kind === "error" && (
            <p className="error" role="alert">
              {ocr.message}
            </p>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            hidden
            data-testid="screenshot"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </section>

      <section className="how" aria-labelledby="how-title">
        <div className="how__in">
          <h2 id="how-title" className="visually-hidden">
            {s.start.stepsTitle}
          </h2>
          <ol className="how__steps">
            {s.start.steps.map((step, i) => (
              <li key={step.title} className="how__step">
                <span className="how__n" aria-hidden="true">
                  {i + 1}
                </span>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="decide" aria-labelledby="decide-title">
        <div className="decide__in">
          <h2 id="decide-title">{s.start.decide.title}</h2>
          <p className="decide__q">{s.start.decide.question}</p>
          <div className="decide__branches">
            <div className="decide__card">
              <p className="decide__when">{s.start.decide.ownWhen}</p>
              <p className="decide__then">{fill(s.start.decide.ownThen, { amount: fmtRupees(topCash) })}</p>
            </div>
            <div className="decide__card">
              <p className="decide__when">{s.start.decide.outsideWhen}</p>
              <p className="decide__then">{s.start.decide.outsideThen}</p>
            </div>
          </div>
          <p className="small">{s.start.decide.unclear}</p>
        </div>
      </section>
    </main>
  );
}

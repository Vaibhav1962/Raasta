import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { deviceToday, extractFields } from "../lib/extract";
import { formFromParsed } from "../lib/form";
import { describeOutcome } from "../lib/describe";
import { fill, fmtDate, fmtTime } from "../lib/format";
import { codeForCity } from "../lib/iata";
import { defaultRules } from "../../../rules";
import { dayById, passengerState, replayDays } from "../lib/replay";
import { SAMPLES_ID, runSample, sampleList, type Sample } from "../lib/samples";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";
import { LOW_CONFIDENCE, OcrError, lowConfidenceWords, readScreenshot } from "../lib/ocr";
import { OcrReview } from "../ui/OcrReview";
import { Pass } from "../ui/Pass";
import { TrustLine } from "../ui/TrustLine";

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
  const days = replayDays();

  // The example on the wide page is the real engine's answer for a sample passenger, not a picture.
  const example = (() => {
    const day = dayById("indigo-crew-2025-12-05");
    const p = day?.passengers[0];
    if (!day || !p) return null;
    const st = passengerState(day, p);
    if (st.decision.status !== "ok") return null;
    const view = describeOutcome(st.decision, lang, s, defaultRules);
    return {
      view,
      stub: {
        flight: st.form.flightNumber,
        route: fill(s.result.pass.route, { from: codeForCity(st.form.from), to: codeForCity(st.form.to) }),
        date: fmtDate(st.form.dep, lang),
        time: fmtTime(st.form.dep),
      },
      // told, why the cause is open, and the limit
      lines: view.why.filter((_, i) => [0, 2, 3].includes(i)),
      verified: view.allClausesVerified,
    };
  })();

  // A sample fills the box, goes through the real parser and engine, and opens the result.
  function useSample(sample: Sample) {
    const run = runSample(sample, deviceToday());
    setMessage(run.message);
    setNotFlight(false);
    claim.begin(run.message, run.parsed, run.form, run.sources, { dayId: SAMPLES_ID, passengerId: sample.id });
    navigate("/result", { state: { reveal: true } });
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
    <main className="sheet sheet--start">
      <section className="start__promise">
        <h1>{s.start.promiseTitle}</h1>
        <p>{s.start.promiseBody}</p>
        <div className="start__buttons">
          <Button type="button" onClick={() => box.current?.focus()}>
            {s.start.checkMyFlight}
          </Button>
          <Link to={`/days/${days[days.length - 1]!.id}`} className="btn btn--secondary">
            {s.start.replayLink.replace("{day}", days[days.length - 1]!.title[lang])}
          </Link>
        </div>
        <ul className="points">
          {s.start.points.map((p) => (
            <li key={p.title}>
              <strong>{p.title}</strong>
              <span>{p.body}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="start__product">
        {example && (
          <div className="start__example">
            <p className="small">{s.start.exampleLabel}</p>
            <Pass view={example.view} stub={example.stub} labels={{ owed: s.result.pass.owed, stillOwed: s.result.pass.stillOwed }} />
            <ul className="example-lines">
              {example.lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            <TrustLine kind={example.verified ? "checked" : "review"}>{example.verified ? s.result.checked : s.result.unverified}</TrustLine>
          </div>
        )}
        <h1 className="start__title">{s.start.title}</h1>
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
            <label htmlFor="message" className="start__label">
              {s.start.title}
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
            <Button type="button" disabled={empty || reading || ocr.kind === "reading"} onClick={() => check()}>
              {reading ? s.start.reading : s.start.check}
            </Button>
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
        {ocr.kind !== "review" && (
          <div className="upload">
            <button type="button" className="link-action" disabled={ocr.kind === "reading"} onClick={() => fileInput.current?.click()}>
              {s.ocr.upload}
            </button>
            <p className="small">{s.ocr.privacy}</p>
          </div>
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

        <section aria-labelledby="samples-title" className="samples">
          <h2 id="samples-title" className="section-title">
            {s.start.samplesTitle}
          </h2>
          <div className="chips">
            {sampleList().map((sample) => (
              <button key={sample.id} type="button" className="chip" onClick={() => useSample(sample)}>
                <span className="chip__label">{sample.label[lang]}</span>
                <span className="tag tag--entered">{s.start.sampleTag}</span>
              </button>
            ))}
          </div>
          <p className="small">{s.start.samplesNote}</p>
        </section>

        <section aria-labelledby="real-days" className="real-days">
          <h2 id="real-days" className="section-title">
            {s.days.realDays}
          </h2>
          <ul className="day-list">
            {days.map((d) => (
              <li key={d.id}>
                <Link to={`/days/${d.id}`} className="day-row">
                  <span className="day-row__title">{d.title[lang]}</span>
                  <span className="day-row__date">{d.date.split("-").reverse().join(" / ")}</span>
                  <span className="day-row__go">{s.days.replay}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <p className="small">{s.disclaimer}</p>
      </section>
    </main>
  );
}

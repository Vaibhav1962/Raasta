import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { deviceToday, extractFields } from "../lib/extract";
import { formFromParsed } from "../lib/form";
import { departureRows, rowForSample, statusOf, summarize, type StatusKey } from "../lib/departures";
import { flipDuration, prefersReducedMotion, units } from "../lib/flap";
import { SAMPLES_ID, runSample, sampleList, type Sample } from "../lib/samples";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";
import { LOW_CONFIDENCE, OcrError, lowConfidenceWords, readScreenshot } from "../lib/ocr";
import { OcrReview } from "../ui/OcrReview";
import { DepartureBoard } from "../ui/Departures";

export function Paste() {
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
  const alive = useRef(true);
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

  // A sample always replaces whatever is in the box (typed, pasted or read from a screenshot) and goes through the real
  // parser and engine. Its row on the board flips to the status the engine gives it, then the passenger lands on the
  // Confirm screen with everything prefilled and editable, the fare box included, so "up to" can become an exact amount.
  // The last sample tapped wins: a tap during an earlier sample's flip takes over from it.
  const latest = useRef(0);
  async function useSample(sample: Sample) {
    const mine = ++latest.current;
    const run = runSample(sample, today);
    setMessage(run.message);
    setNotFlight(false);
    setOcr({ kind: "idle" });
    claim.begin(run.message, run.parsed, run.form, run.sources, { dayId: SAMPLES_ID, passengerId: sample.id });
    const go = () => navigate("/check");
    const row = rowForSample(rows, sample);
    const status = statusOf(run.decision);
    if (!row || !status || run.decision.status !== "ok" || reduced) {
      go();
      return;
    }
    const { nothingOwed } = summarize(run.form, run.decision, lang, s);
    const flips = (statuses[row.id] ?? row.status) !== status;
    setPicked(row.id);
    setStatuses((p) => ({ ...p, [row.id]: status }));
    setNotes((p) => ({ ...p, [row.id]: nothingOwed ? s.board.nothingOwed : "" }));
    await new Promise((r) => window.setTimeout(r, flips ? flipDuration(units(s.board.status[statuses[row.id] ?? row.status].toLocaleUpperCase("en")), units(s.board.status[status].toLocaleUpperCase("en"))) + 300 : 300));
    if (alive.current && latest.current === mine) go();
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
    <main className="paste-page">
      <div className="pp__in">
        <h1>{s.start.pasteHeading}</h1>
        <p className="pp__hint">{s.start.pasteHint}</p>
        <div className="pp__grid">
          <section className="pp__card" aria-labelledby="paste-title">
            <h2 id="paste-title" className="visually-hidden">
              {s.start.pasteTitle}
            </h2>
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
                <div className="pp__box">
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
                  <button type="button" className="pp__upload" disabled={ocr.kind === "reading"} onClick={() => fileInput.current?.click()}>
                    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
                      <rect x="2" y="3" width="14" height="12" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
                      <circle cx="6.5" cy="7.5" r="1.3" fill="currentColor" />
                      <path d="m3 13 4-4 3 3 2-2 3 3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                    </svg>
                    {s.ocr.upload}
                  </button>
                </div>
                {notFlight && (
                  <p id="not-flight" className="error" role="alert">
                    {s.start.notFlight}
                  </p>
                )}
                <p className="small">{s.ocr.privacy}</p>
                <div className="pp__samples" role="group" aria-labelledby="samples-title">
                  <span className="pp__samples-title" id="samples-title">
                    {s.start.pasteSampleLabel}
                  </span>
                  {samples.map((smp) => (
                    <button key={smp.id} type="button" className="chip" onClick={() => void useSample(smp)}>
                      {smp.label[lang]}
                    </button>
                  ))}
                </div>
                <p className="small">{s.start.samplesNote}</p>
                <Button type="button" className="btn--auto pp__go" disabled={empty || reading || ocr.kind === "reading"} onClick={() => check()}>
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
          </section>
          <div className="pp__side">
            <DepartureBoard rows={rows} statuses={statuses} notes={notes} pickedId={picked} carryId={null} />
            <p className="small">{s.board.sampleNote}</p>
          </div>
        </div>
      </div>
    </main>
  );
}

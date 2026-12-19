import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { extractFields } from "../lib/extract";
import { formFromParsed } from "../lib/form";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";
import { LOW_CONFIDENCE, OcrError, lowConfidenceWords, readScreenshot } from "../lib/ocr";
import { OcrReview } from "../ui/OcrReview";

export function Paste() {
  const { s } = useLang();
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
        </div>
      </div>
    </main>
  );
}

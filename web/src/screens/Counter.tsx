import { useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { defaultRules } from "../../../rules";
import { buildCard } from "../lib/card";
import { describeOutcome } from "../lib/describe";
import { fmtDateTime } from "../lib/format";
import { evaluate } from "../lib/form";
import { speech, speechLines, type SpeechAvailability } from "../lib/speech";
import { Button } from "../ui/Button";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";
import { en } from "../strings/en";
import { hi } from "../strings/hi";

/** Keeps the screen awake while the card is open, where the browser allows it. */
function useScreenAwake() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        const l = await navigator.wakeLock?.request("screen");
        if (cancelled) await l?.release();
        else lock = l ?? null;
      } catch {
        /* not supported or refused: the card still works */
      }
    };
    void request();
    const again = () => {
      if (document.visibilityState === "visible") void request();
    };
    document.addEventListener("visibilitychange", again);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", again);
      void lock?.release().catch(() => undefined);
    };
  }, []);
}

/**
 * The pass made large, for the airline staff: Hindi first and big, English under it. Sodium when
 * something is owed, grey when it is not, the same two states as the pass.
 */
export function Counter() {
  const { s, lang } = useLang();
  const navigate = useNavigate();
  const { form, parsed } = useClaim();
  const { decision } = useMemo(() => evaluate(form), [form]);
  useScreenAwake();

  // The voice is the browser's, behind a provider that Polly can replace. It never plays by itself.
  const [voice, setVoice] = useState<SpeechAvailability | "checking">("checking");
  const [playing, setPlaying] = useState(false);
  const [playFailed, setPlayFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void speech.availability().then((a) => live && setVoice(a));
    return () => {
      live = false;
      speech.stop();
    };
  }, []);

  if (!parsed) return <Navigate to="/" replace />;
  if (decision.status !== "ok") return <Navigate to="/check" replace />;

  const flight = form.flightNumber.trim() || form.airline.trim();
  const card = buildCard(decision, flight, defaultRules);
  const tone = describeOutcome(decision, lang, s, defaultRules).tone;
  // For the staff, so English: "Delhi to Bengaluru, Fri 18 Dec, 06:00".
  const where = [form.from && form.to ? `${form.from} to ${form.to}` : "", fmtDateTime(form.dep, "en")].filter(Boolean).join(", ");

  return (
    <main className={`card card--${tone}`}>
      <p className="card__for">
        <span lang="hi">{hi.card.forStaff}</span>
        <span lang="en">{en.card.forStaff}</span>
      </p>

      {card.blocks.map((b, i) => (
        <section className="card__block" key={i}>
          <p className="card__hi" lang="hi">
            {b.text.hi}
          </p>
          <p className="card__en" lang="en">
            {b.text.en}
          </p>
          {b.big && (
            <div className="card__amount">
              <p className="card__big" lang="hi">
                {b.big.hi}
              </p>
              <p className="card__big-en" lang="en">
                {b.big.en}
              </p>
            </div>
          )}
          {b.tails?.map((t, j) => (
            <div className="card__tail" key={j}>
              <p className="card__tail-hi" lang="hi">
                {t.hi}
              </p>
              <p className="card__tail-en" lang="en">
                {t.en}
              </p>
            </div>
          ))}
        </section>
      ))}

      {card.quote && (
        <blockquote className="card__quote">
          <p lang="en">“{card.quote.text}”</p>
          <footer>
            <span lang="hi">{card.quote.cite.hi}</span>
            <span lang="en">{card.quote.cite.en}</span>
          </footer>
        </blockquote>
      )}

      <p className="card__where">{[card.flight, where].filter(Boolean).join(", ")}</p>

      <div className="card__audio">
        {voice === "checking" ? (
          <p className="card__note" role="status">
            {s.card.preparing}
          </p>
        ) : (
          <>
            <Button
              type="button"
              disabled={!voice.available}
              onClick={async () => {
                if (playing) {
                  speech.stop();
                  setPlaying(false);
                  return;
                }
                setPlayFailed(false);
                setPlaying(true);
                try {
                  await speech.speak(speechLines(card));
                } catch {
                  setPlayFailed(true);
                } finally {
                  setPlaying(false);
                }
              }}
            >
              {playing ? s.card.stop : s.card.playHindi}
            </Button>
            {!voice.available && (
              <p className="card__note" role="status">
                {voice.reason === "unsupported" ? s.card.speechUnsupported : s.card.noHindiVoice}
              </p>
            )}
            {playFailed && (
              <p className="card__note" role="alert">
                {s.card.speakFailed}
              </p>
            )}
          </>
        )}
      </div>

      <div className="card__close">
        <button type="button" className="link-action" onClick={() => navigate("/result")}>
          {s.card.close}
        </button>
      </div>
    </main>
  );
}

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Navigate, useNavigate } from "react-router-dom";
import { prefersReducedMotion } from "../lib/flap";
import { defaultRules } from "../../../rules";
import { buildCard } from "../lib/card";
import { describeOutcome } from "../lib/describe";
import { fmtDate } from "../lib/format";
import { evaluate } from "../lib/form";
import { speech, speechLines, type SpeechAvailability } from "../lib/speech";
import { Button } from "../ui/Button";
import { useClaim } from "../state/claim";
import { useEvaluation } from "../state/evaluation";
import { CounterCard } from "../ui/CounterCard";
import { useLang } from "../state/lang";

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
 * The pass made large, for the airline staff, in one language at a time: the app's language (the toggle here and the one in
 * the header are the same setting, kept on the device). "Play in Hindi" speaks Hindi whichever language is shown. Sodium when
 * something is owed, grey when it is not, the same two states as the pass.
 */
export function Counter() {
  const { s, lang, setLang } = useLang();
  const navigate = useNavigate();
  const [large, setLarge] = useState(false);
  const { form, parsed, setField } = useClaim();
  const { decision } = useEvaluation();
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

  // Back undoes the tear: the card shrinks back into the stub, which settles onto the pass (Result.tsx). Without
  // view transitions, or with reduced motion, it just returns to the result.
  function back() {
    const doc = document as Document & { startViewTransition?: (update: () => void) => unknown };
    if (prefersReducedMotion() || !doc.startViewTransition) {
      navigate("/result");
      return;
    }
    doc.startViewTransition(() => flushSync(() => navigate("/result", { state: { from: "card" } })));
  }

  if (!parsed) return <Navigate to="/paste" replace />;
  if (decision.status !== "ok") return <Navigate to="/check" replace />;

  const flight = form.flightNumber.trim() || form.airline.trim();
  const dateBi = form.dep ? { en: fmtDate(form.dep, "en"), hi: fmtDate(form.dep, "hi") } : undefined;
  const card = buildCard(decision, flight, defaultRules, { ...(form.from && form.to ? { from: form.from, to: form.to } : {}), ...(dateBi ? { date: dateBi } : {}) });
  const cardView = describeOutcome(decision, lang, s, defaultRules);
  const tone = cardView.tone;

  return (
    <main className="counter">
      <div className="counter__bar">
        <button type="button" className="link-action counter__close" onClick={back}>
          ← {s.back}
        </button>
        <div className="counter__tools">
          <button type="button" className="counter__large" aria-pressed={large} onClick={() => setLarge((v) => !v)}>
            {large ? s.card.normal : s.card.larger}
          </button>
          <div className="lang-switch" role="group" aria-label={s.card.mainLanguage}>
            <button type="button" className="lang-switch__opt" lang="hi" aria-pressed={lang === "hi"} onClick={() => setLang("hi")}>
              हिंदी
            </button>
            <button type="button" className="lang-switch__opt" lang="en" aria-pressed={lang === "en"} onClick={() => setLang("en")}>
              English
            </button>
          </div>
          {/* Sticky with the bar, so it is in reach however far the card is scrolled. It never plays by itself. */}
          {voice !== "checking" && (
            <Button
              type="button"
              className="btn--auto counter__play"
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
          )}
        </div>
      </div>

      <CounterCard card={card} lang={lang} s={s} tone={tone} large={large} fare={form.fare} showFare={Boolean(card.amount?.capped) || form.fare.trim() !== ""} onFare={(v) => setField("fare", v)} />

      <div className="card__audio">
        {voice === "checking" ? (
          <p className="card__note" role="status">
            {s.card.preparing}
          </p>
        ) : (
          <>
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
    </main>
  );
}

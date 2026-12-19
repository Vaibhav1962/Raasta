import { Fragment, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Navigate, useNavigate } from "react-router-dom";
import { DGCA_SOURCE_URL } from "../lib/links";
import { prefersReducedMotion } from "../lib/flap";
import { defaultRules } from "../../../rules";
import { buildCard } from "../lib/card";
import { describeOutcome } from "../lib/describe";
import { fmtDateTime } from "../lib/format";
import { evaluate } from "../lib/form";
import { speech, speechLines, type SpeechAvailability } from "../lib/speech";
import { Button } from "../ui/Button";
import { useClaim } from "../state/claim";
import { useEvaluation } from "../state/evaluation";
import { KindTag } from "../ui/KindTag";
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
  const [main, setMain] = useState<"hi" | "en">("hi"); // the language shown big; the other sits under it
  const [large, setLarge] = useState(false);
  const { form, parsed } = useClaim();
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
  const card = buildCard(decision, flight, defaultRules);
  const cardView = describeOutcome(decision, lang, s, defaultRules);
  const tone = cardView.tone;
  // For the staff, so English: "Delhi to Bengaluru, Fri 18 Dec, 06:00".
  const where = [form.from && form.to ? `${form.from} to ${form.to}` : "", fmtDateTime(form.dep, "en")].filter(Boolean).join(", ");

  const sub = main === "hi" ? "en" : "hi";
  const forStaff = { hi: hi.card.forStaff, en: en.card.forStaff };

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
            <button type="button" className="lang-switch__opt" lang="hi" aria-pressed={main === "hi"} onClick={() => setMain("hi")}>
              हिंदी
            </button>
            <button type="button" className="lang-switch__opt" lang="en" aria-pressed={main === "en"} onClick={() => setMain("en")}>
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

      <article className={`card card--${tone}${large ? " card--large" : ""}`}>
        <span className="card__edge" aria-hidden="true" />
        <p className="card__for">
          <span lang={main}>{forStaff[main]}</span>
          <span lang={sub}>{forStaff[sub]}</span>
        </p>

        {card.blocks.map((b, i) => (
          <Fragment key={i}>
            <section className="card__block">
              <KindTag kind={i === 0 ? "message" : "rule"} />
              <p className="card__main" lang={main}>
                {b.text[main]}
              </p>
              <p className="card__sub" lang={sub}>
                {b.text[sub]}
              </p>
              {b.big && (
                <div className="card__amount">
                  <p className="card__big" lang={main}>
                    {b.big[main]}
                  </p>
                  <p className="card__big-sub" lang={sub}>
                    {b.big[sub]}
                  </p>
                  {/* Beside the amount, where it matters: a cap is not the exact amount until her fare is in. */}
                  {cardView.passCap && (
                    <button type="button" className="link-action card__fare" onClick={() => navigate("/check", { state: { focus: "fare" } })}>
                      {s.result.enterFare}
                    </button>
                  )}
                </div>
              )}
            </section>
            {/* Each condition once, straight after what happened, and naming what it covers. */}
            {i === 0 && card.conditions.length > 0 && (
              <section className="card__block card__conditions">
                <KindTag kind="rule" />
                {card.conditions.map((c, j) => (
                  <div className="card__tail" key={j}>
                    <p className="card__tail-main" lang={main}>
                      {c.text[main]}
                    </p>
                    <p className="card__tail-sub" lang={sub}>
                      {c.text[sub]}
                    </p>
                  </div>
                ))}
              </section>
            )}
          </Fragment>
        ))}

        {card.quote && (
          <blockquote className="card__quote">
            <KindTag kind="rule" />
            <p lang="en">“{card.quote.text}”</p>
            {/* One citation, in English like the quote it belongs to (the Hindi and English lines said the same thing twice). */}
            <footer>
              <span lang="en">{card.quote.cite.en}</span>
              {" "}
              <a href={DGCA_SOURCE_URL} target="_blank" rel="noopener noreferrer" lang="en">
                {s.foot.source}
              </a>
            </footer>
          </blockquote>
        )}

        <p className="card__where">{[card.flight, where].filter(Boolean).join(", ")}</p>
      </article>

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

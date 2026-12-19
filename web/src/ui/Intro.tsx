import { useEffect, useRef, type AnimationEvent } from "react";
import { prefersReducedMotion } from "../lib/flap";
import { useLang } from "../state/lang";
import { INTRO_SCENE } from "./introScene";

/**
 * Whether the intro is rendered at all: never for a person who has asked for less motion. (The CSS also hides it
 * for them, as the original file does.)
 */
export function introWanted(): boolean {
  return typeof window !== "undefined" && !prefersReducedMotion();
}

/** The file's own fallback: if "animationend" never arrives, the overlay is removed after 7 s. */
const FALLBACK_MS = 7000;

/**
 * The landing intro: a plane runs down a runway and tries to take off, a boom barrier drops, the status strip flips
 * from ON TIME to CANCELLED, a caption fades in and the overlay slides up. The markup and the CSS (ui/intro.css) are
 * ported unchanged from raasta-landing-intro.html. Text is the four strings the file has, from the app's strings.
 * It removes itself on "animationend" of "iout", after 7 s at the latest, or on "Skip intro".
 */
export function Intro({ onDone }: { onDone: () => void }) {
  const { s } = useLang();
  const t = s.start.intro;
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const timer = window.setTimeout(() => done.current(), FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const end = (e: AnimationEvent) => {
    if (e.animationName === "iout") onDone();
  };
  return (
    <div className="intro" id="intro" role="presentation" onAnimationEnd={end}>
      <div className="istage">
        <div className="ibrd" aria-hidden="true">
          <span className="itx">{t.flight}</span>
          <span className="ist">
            <span className="is1">{t.onTime}</span>
            <span className="is2">{t.cancelled}</span>
          </span>
        </div>
        <div dangerouslySetInnerHTML={{ __html: INTRO_SCENE }} style={{ display: "contents" }} />
        <p className="icap" aria-hidden="true">
          {t.caption}
        </p>
        <p className="sr">{t.label}</p>
        <button type="button" className="isk" id="intro-skip" onClick={onDone}>
          {t.skip}
        </button>
      </div>
    </div>
  );
}

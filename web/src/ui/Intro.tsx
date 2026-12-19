import { useEffect, useRef, type AnimationEvent } from "react";
import { prefersReducedMotion } from "../lib/flap";
import { useLang } from "../state/lang";
import { INTRO_SCENE } from "./introScene";

/** The session's note that the intro has played. sessionStorage, so a new visit (a new tab or window) plays it again and nothing outlives the session. */
export const SEEN_KEY = "praapya.intro.seen";

function seenThisSession(): boolean {
  try {
    return sessionStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false; // storage blocked: play it, as before
  }
}

/**
 * Whether the intro is rendered at all: never for a person who has asked for less motion, and once per session
 * (not on every return to the landing page). The CSS also hides it for reduced motion, as the original file does.
 */
export function introWanted(): boolean {
  return typeof window !== "undefined" && !prefersReducedMotion() && !seenThisSession();
}

/** The animation runs this much faster than the file's own 6.6 s, by playing the same animations at a higher rate (3.3 s). The file's CSS is untouched. */
export const INTRO_RATE = 2;

/** The file's own fallback: if "animationend" never arrives, the overlay is removed after 7 s. */
const FALLBACK_MS = 7000;

/**
 * The landing intro: a plane runs down a runway and tries to take off, a boom barrier drops, the status strip flips
 * from ON TIME to CANCELLED, a caption fades in and the overlay slides up. The markup and the CSS (ui/intro.css) are
 * ported unchanged from praapya-landing-intro.html. Text is the four strings the file has, from the app's strings.
 * It plays once per session, at twice the file's speed. It removes itself on "animationend" of "iout", after 7 s at
 * the latest, or on "Skip intro".
 */
export function Intro({ onDone }: { onDone: () => void }) {
  const { s } = useLang();
  const t = s.start.intro;
  const done = useRef(onDone);
  done.current = onDone;
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
      /* blocked: it will play again next time */
    }
    // The same animations, played faster. Done in the browser's animation API so the ported CSS stays as the file has it.
    root.current?.getAnimations?.({ subtree: true }).forEach((a) => {
      a.playbackRate = INTRO_RATE;
    });
    const timer = window.setTimeout(() => done.current(), FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const end = (e: AnimationEvent) => {
    if (e.animationName === "iout") onDone();
  };
  return (
    <div className="intro" id="intro" role="presentation" onAnimationEnd={end} ref={root}>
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

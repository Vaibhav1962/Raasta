import { useEffect, useState } from "react";
import { prefersReducedMotion } from "../lib/flap";
import { useLang } from "../state/lang";

const KEY = "raasta.intro";

/** Whether the opening animation should play: once per visit, and never for a person who asked for less motion. */
export function introWanted(): boolean {
  if (typeof window === "undefined" || prefersReducedMotion()) return false;
  try {
    return window.sessionStorage.getItem(KEY) !== "seen";
  } catch {
    return true;
  }
}

/** Total time before the overlay is gone by itself. The CSS timeline in intro.css is shorter than this. */
export const INTRO_MS = 6200;

/**
 * The opening scene: a plane runs down the runway to take off, the flight flips from ON TIME to CANCELLED and a
 * barrier closes the runway. It covers the page, plays once (about six seconds) and can be skipped at any time.
 * It is decoration: it is hidden from a screen reader, which gets one sentence, and the page underneath is
 * usable as soon as the overlay goes.
 */
export function Intro({ onDone }: { onDone: () => void }) {
  const { s } = useLang();
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setLeaving(true), INTRO_MS - 500);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => finish(), 500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);

  function finish() {
    try {
      window.sessionStorage.setItem(KEY, "seen");
    } catch {
      /* private mode: it just plays again next visit */
    }
    onDone();
  }

  const i = s.start.intro;
  return (
    <div className={`intro${leaving ? " intro--leaving" : ""}`} role="region" aria-label={i.label}>
      <div className="intro__stage" aria-hidden="true">
        <p className="intro__pill">
          <span className="intro__flight">{i.flight}</span>
          <span className="intro__status">
            <span className="intro__ok">{i.onTime}</span>
            <span className="intro__bad">{i.cancelled}</span>
          </span>
        </p>
        <div className="intro__runway">
          <svg className="intro__plane" viewBox="0 0 120 40" width="120" height="40" focusable="false">
            <path d="M14 12 22 2h9l-6 11Z" fill="var(--sodium)" />
            <path d="M4 14c0-3 3-4 8-4h72c18 0 30 6 34 11 1 2-1 4-4 4H20c-9 0-16-4-16-11Z" fill="#fbf7ee" />
            <path d="M12 21h98" stroke="var(--sodium)" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M52 22 66 34h10L66 21Z" fill="#cfc7b6" />
            {[24, 32, 40, 48, 56, 64, 72, 80, 88].map((x) => (
              <circle key={x} cx={x} cy="16" r="1.6" fill="#3a362f" />
            ))}
          </svg>
          <span className="intro__strip" />
          <span className="intro__barrier">
            <span className="intro__arm" />
            <span className="intro__lamp" />
          </span>
        </div>
      </div>
      <button type="button" className="intro__skip" onClick={finish}>
        {i.skip}
      </button>
    </div>
  );
}

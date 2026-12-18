import { Board } from "./Board";
import type { ResultView } from "../lib/describe";
import { notchPath } from "../lib/notch";
import { keepTogether } from "../lib/format";

export interface Stub {
  flight: string;
  /** "DEL to BLR" */
  route: string;
  date: string;
  time: string;
}

interface Props {
  view: ResultView;
  stub: Stub;
  /** Kicker texts, already in the passenger's language. */
  labels: { owed: string; stillOwed: string };
  /** What goes on the split-flap tiles: the status word and the amount, and nothing else (lib/boardLines.ts passTiles). */
  tiles: string[];
  /** Stub below the main part instead of beside it, for a narrow column. */
  stacked?: boolean;
  /** Id of the title element; give each pass its own when several share a page. */
  titleId?: string;
  /** The stub is torn off the pass: set from the tap on Show at the counter until the card opens, and while it comes back. */
  tearing?: boolean;
  /** When given, the stub carries the "show at the counter" button. */
  show?: { ask: string; label: string; onShow: () => void };
}

/**
 * The entitlement pass: a white card with a light departures board, and a dark stub that tears off
 * into the counter card. The tiles carry the status word and the amount only; the condition, the refund
 * note and what is still owed are set in full in plain type directly beneath, so a conditional amount is
 * never without its condition. The same shape in grey says "no cash".
 */
export function Pass({ view, stub, labels, tiles, tearing, stacked, show, titleId = "pass-title" }: Props) {
  const grey = view.tone === "none";
  const kicker = grey ? (view.stillOwed ? labels.stillOwed : undefined) : view.passAmount ? view.passTitle : labels.owed;
  const tileWords = tiles.join(", ");
  const spoken = [tileWords, view.passCondition, view.passNote].filter(Boolean).join(". ");
  return (
    <section className={`pass pass--${view.tone}${tearing ? " pass--torn" : ""}${stacked ? " pass--stacked" : ""}`} aria-labelledby={titleId}>
      <svg className="pass__defs" width="0" height="0" aria-hidden="true" focusable="false">
        <defs>
          <clipPath id="stub-notch-top" clipPathUnits="objectBoundingBox">
            <path d={notchPath("top", 22, 0.05)} />
          </clipPath>
          <clipPath id="stub-notch-left" clipPathUnits="objectBoundingBox">
            <path d={notchPath("left", 12, 0.04)} />
          </clipPath>
        </defs>
      </svg>
      <div className="pass__main">
        {kicker && <p className="pass__kicker">{kicker}</p>}
        <p className="visually-hidden" id={titleId}>
          {spoken}
        </p>
        <Board variant="light" size="card" lines={tiles} label={tileWords} />
        {/* The words, in full and in plain type. A conditional amount sits directly above its condition. */}
        {view.passCondition && <p className="pass__words">{keepTogether(view.passCondition)}</p>}
        {view.passNote && !grey && <p className="pass__words">{keepTogether(view.passNote)}</p>}
        {grey && view.stillOwed && <p className="pass__words">{keepTogether(view.stillOwed)}</p>}
        {(view.passTierId || view.passCite) && (
          <p className="pass__cites">
            {view.passTierId && <span className="para">{view.passTierId}</span>}
            {view.passCite && <span className="para para--dark">{view.passCite}</span>}
          </p>
        )}
      </div>
      <div className="pass__stub">
        <p className="pass__plane" aria-hidden="true">
          <svg width="28" height="28" viewBox="0 0 24 24" focusable="false">
            <path d="M21 15.5v-1.7L13.5 9V4.2a1.5 1.5 0 0 0-3 0V9L3 13.8v1.7l7.5-2.2v4.1L8.7 18.8v1.4L12 19.3l3.3.9v-1.4l-1.8-1.4v-4.1z" fill="currentColor" />
          </svg>
        </p>
        <p className="pass__flight">{stub.flight}</p>
        <p className="pass__route">{stub.route}</p>
        <p className="pass__when">
          {stub.date}
          <br />
          {stub.time}
        </p>
        {show && (
          <>
            <p className="pass__ask">{show.ask}</p>
            <button type="button" className="btn btn--primary" onClick={show.onShow}>
              {show.label}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

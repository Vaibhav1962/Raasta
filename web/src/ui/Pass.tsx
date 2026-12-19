import { Board } from "./Board";
import type { ResultView } from "../lib/describe";
import { keepTogether } from "../lib/format";

/** The stub's barcode is decoration: bars of fixed widths, the same on every pass. It encodes nothing. */
const BARS: Array<[number, number]> = (() => {
  const widths = [2, 1, 3, 1, 2, 2, 1, 3, 2, 1, 1, 3, 2, 1, 2, 3, 1, 1, 2, 3, 1, 2, 2, 1, 3, 1, 2, 1, 3, 2];
  let x = 0;
  return widths.map((w, i) => {
    const bar: [number, number] = [x, w];
    x += w + (i % 3 === 0 ? 2 : 1) + 1;
    return bar;
  });
})();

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
  /** The words under the board are left to the page (the result page says them once, in its two tiers). */
  compact?: boolean;
  /** When given, the stub carries the "show at the counter" button. */
  show?: { ask: string; label: string; onShow: () => void };
}

/**
 * The entitlement pass: a white card with a light departures board, and a dark stub that tears off
 * into the counter card. The tiles carry the status word and the amount only; the condition, the refund
 * note and what is still owed are set in full in plain type directly beneath, so a conditional amount is
 * never without its condition. The same shape in grey says "no cash".
 */
export function Pass({ view, stub, labels, tiles, tearing, stacked, show, compact = false, titleId = "pass-title" }: Props) {
  const grey = view.tone === "none";
  const kicker = grey ? (view.stillOwed ? labels.stillOwed : undefined) : view.passAmount ? view.passTitle : labels.owed;
  const tileWords = tiles.join(", ");
  const spoken = [tileWords, view.passCondition, view.passNote].filter(Boolean).join(". ");
  return (
    <section className={`pass pass--${view.tone}${tearing ? " pass--torn" : ""}${stacked ? " pass--stacked" : ""}`} aria-labelledby={titleId}>
      <div className="pass__main">
        <p className="pass__kicker">
          <span>{kicker}</span>
          <span>{stub.flight}</span>
        </p>
        <p className="visually-hidden" id={titleId}>
          {spoken}
        </p>
        <Board variant="dark" size="card" lines={tiles} label={tileWords} />
        {/* The words, in full and in plain type. A conditional amount sits directly above its condition. */}
        {!compact && view.passCondition && <p className="pass__words">{keepTogether(view.passCondition)}</p>}
        {!compact && view.passNote && !grey && <p className="pass__words">{keepTogether(view.passNote)}</p>}
        {!compact && grey && view.stillOwed && <p className="pass__words">{keepTogether(view.stillOwed)}</p>}
        {(view.passTierId || view.passCite) && (
          <p className="pass__cites">
            {view.passTierId && <span className="para">{view.passTierId}</span>}
            {view.passCite && <span className="para para--dark">{view.passCite}</span>}
          </p>
        )}
      </div>
      <div className="pass__stub">
        <svg className="pass__barcode" viewBox="0 0 120 40" width="120" height="40" aria-hidden="true" focusable="false">
          {BARS.map(([x, w]) => (
            <rect key={x} x={x} y="0" width={w} height="40" fill="currentColor" />
          ))}
        </svg>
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

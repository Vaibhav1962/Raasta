import type { ResultView } from "../lib/describe";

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
  /** Stub below the main part instead of beside it, for a narrow column. */
  stacked?: boolean;
  /** Id of the title element; give each pass its own when several share a page. */
  titleId?: string;
  /** The stub is tearing off: set only for the instant after the passenger taps Show at the counter. */
  tearing?: boolean;
}

/**
 * The one bold element: a boarding pass. Main part, a dashed perforation with two notches, and a
 * stub. Square corners, no shadow. Sodium when something is owed, grey for the honest no-cash
 * case; the shape is the same. A conditional amount always has its condition directly above it.
 */
export function Pass({ view, stub, labels, tearing, stacked, titleId = "pass-title" }: Props) {
  const grey = view.tone === "none";
  // With an amount, the small line names it ("Compensation"). Without one, the title is the headline
  // and the small line is "You're owed", so nothing is said twice.
  const kicker = grey ? (view.stillOwed ? labels.stillOwed : undefined) : view.passAmount ? view.passTitle : labels.owed;
  const headline = grey ? (view.stillOwed ?? view.passTitle) : view.passAmount ? undefined : view.passTitle;
  return (
    <section className={`pass pass--${view.tone}${tearing ? " pass--tearing" : ""}${stacked ? " pass--stacked" : ""}`} aria-labelledby={titleId}>
      <div className="pass__main">
        {kicker && <p className="pass__kicker">{kicker}</p>}
        {/* An amount never appears without its condition directly above it. */}
        {view.passAmount && view.passCondition && <p className="pass__condition">{view.passCondition}</p>}
        {view.passAmount && (
          <p className="pass__amount" id={titleId}>
            {view.passAmount}
          </p>
        )}
        {headline && (
          <p className="pass__headline" id={titleId}>
            {headline}
          </p>
        )}
        {/* With no amount, the condition follows the headline it qualifies. */}
        {!view.passAmount && view.passCondition && <p className="pass__condition">{view.passCondition}</p>}
        {view.passNote && !grey && <p className="pass__note">{view.passNote}</p>}
      </div>
      <div className="pass__stub">
        <p className="pass__flight">{stub.flight}</p>
        <p className="pass__route">{stub.route}</p>
        <p className="pass__when">
          {stub.date}
          <br />
          {stub.time}
        </p>
      </div>
    </section>
  );
}

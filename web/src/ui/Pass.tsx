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
  /** Play the one reveal. Only ever set when the passenger has just tapped to open the result. */
  reveal?: boolean;
}

/**
 * The one bold element: a boarding pass. Main part, a dashed perforation with two notches, and a
 * stub. Square corners, no shadow. Sodium when something is owed, grey for the honest no-cash
 * case; the shape is the same. A conditional amount always has its condition directly above it.
 */
export function Pass({ view, stub, labels, reveal }: Props) {
  const grey = view.tone === "none";
  const kicker = grey ? (view.stillOwed ? labels.stillOwed : undefined) : view.passTitle || labels.owed;
  const headline = grey ? (view.stillOwed ?? view.passTitle) : undefined;
  return (
    <section className={`pass pass--${view.tone}${reveal ? " pass--reveal" : ""}`} aria-labelledby="pass-title">
      <div className="pass__main">
        {kicker && <p className="pass__kicker">{kicker}</p>}
        {view.passCondition && <p className="pass__condition">{view.passCondition}</p>}
        {view.passAmount && (
          <p className="pass__amount" id="pass-title">
            {view.passAmount}
          </p>
        )}
        {headline && (
          <p className="pass__headline" id="pass-title">
            {headline}
          </p>
        )}
        {!view.passAmount && !headline && (
          <p className="pass__headline" id="pass-title">
            {view.passTitle}
          </p>
        )}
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

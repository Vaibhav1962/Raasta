import type { ResultView } from "../lib/describe";

interface Props {
  view: ResultView;
  /** Printed on the stub: flight and date. */
  stub: string[];
}

/**
 * The one bold element: a boarding pass with a torn stub. Sodium amber when something is
 * owed, grey for the honest no-cash case. It slides up once. A conditional amount always
 * has its condition directly above it.
 */
export function Pass({ view, stub }: Props) {
  const headline = view.passAmount === undefined;
  return (
    <section className={`pass pass--${view.tone}${headline ? " pass--headline" : ""}`} aria-labelledby="pass-title">
      <div className="pass__main">
        <p className="pass__title" id="pass-title">
          {view.passTitle}
        </p>
        {view.passCondition && <p className="pass__condition">{view.passCondition}</p>}
        {view.passAmount && <p className="pass__amount">{view.passAmount}</p>}
        {view.passNote && <p className="pass__note">{view.passNote}</p>}
      </div>
      <div className="pass__stub">
        {stub.map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>
    </section>
  );
}

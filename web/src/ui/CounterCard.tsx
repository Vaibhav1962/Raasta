import { useState } from "react";
import { DGCA_SOURCE_URL } from "../lib/links";
import type { CardAsk, CardModel } from "../lib/card";
import { fill } from "../lib/format";
import type { Lang } from "../lib/format";
import type { Strings } from "../strings/en";

interface Props {
  card: CardModel;
  lang: Lang;
  s: Strings;
  /** "owed" (the sodium state) or "none" (grey), the same two states as the pass. */
  tone: string;
  large: boolean;
  fare: string;
  /** The fare box is shown while the amount is a cap, and stays once a fare has been typed. */
  showFare: boolean;
  onFare: (value: string) => void;
}

/**
 * The exact clause behind a card. Closed, it is only the words "Show the clause": the clause text is not in the page until
 * it is opened, so a card in Hindi has no English sentence on it. The official wording is English; opened in Hindi, it
 * says so.
 */
function Clause({ ask, lang, s }: { ask: CardAsk; lang: Lang; s: Strings }) {
  const [open, setOpen] = useState(false);
  if (!ask.quote) return null;
  const q = ask.quote;
  return (
    <details className="ask__clause" onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>{s.card.showClause}</summary>
      {open && (
        <div className="ask__quote">
          <blockquote lang="en">“{q.text}”</blockquote>
          <p className="ask__cite">
            <span lang="en">{fill(s.card.quoteFrom, { id: q.clauseId })}</span>{" "}
            <a href={DGCA_SOURCE_URL} target="_blank" rel="noopener noreferrer">
              {s.foot.source}
            </a>
          </p>
          {lang === "hi" && <p className="ask__note">{s.card.clauseNote}</p>}
        </div>
      )}
    </details>
  );
}

/**
 * The counter card, in one language at a time. On a wide screen the facts are on the left (what happened, then the amount with
 * the fare box beside it) and what to ask for is a grid of cards on the right; on a phone it is one column.
 * It takes everything it shows as props, so a test can render it in each language.
 */
export function CounterCard({ card, lang, s, tone, large, fare, showFare, onFare }: Props) {
  return (
    <article className={`card card--${tone}${large ? " card--large" : ""}`} lang={lang}>
      <span className="card__edge" aria-hidden="true" />
      <div className="card__grid">
        <section className="card__facts" aria-labelledby="card-headline">
          <p className="card__for">{s.card.forStaff}</p>
          <h1 id="card-headline" className="card__headline">
            {card.headline[lang]}
          </h1>
          {card.amount && (
            <div className="card__amount">
              <p className="card__big">{card.amount.big[lang]}</p>
              {card.amount.when.length > 0 && <p className="card__amount-when">{card.amount.when.map((w) => w[lang]).join(" · ")}</p>}
              {/* Beside the amount: a cap is not the exact figure until her fare is in. */}
              {showFare && (
                <div className="card__farebox">
                  <label htmlFor="card-fare" className="card__fare-label">
                    {s.result.fareBox.label}
                  </label>
                  <input id="card-fare" inputMode="numeric" className="card__fare" value={fare} onChange={(e) => onFare(e.target.value)} placeholder={s.confirm.farePlaceholder} />
                  <p className="card__fare-hint">{s.result.fareBox.hint}</p>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="card__asks" aria-labelledby="card-asks-title">
          <h2 id="card-asks-title" className="card__asks-title">
            {s.card.askTitle}
          </h2>
          <ul className="card__cards">
            {card.asks.map((a) => (
              <li key={a.id} className="ask">
                <p className="ask__ask">{a.ask[lang]}</p>
                <p className="ask__why">
                  <span>{a.why[lang]}</span>
                  <span className="ask__ref" lang="en">
                    {a.ref}
                  </span>
                </p>
                {a.when.length > 0 && (
                  <p className="ask__when">
                    <span className="ask__when-label">{s.card.when}:</span> {a.when.map((w) => w[lang]).join(" · ")}
                  </p>
                )}
                <Clause ask={a} lang={lang} s={s} />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </article>
  );
}

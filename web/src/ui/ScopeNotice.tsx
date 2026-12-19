import { Link } from "react-router-dom";
import { EUR_LEX_261, type Scope } from "../lib/scope";
import { codeForCity } from "../lib/iata";
import { fill } from "../lib/format";
import { useLang } from "../state/lang";

interface Props {
  scope: Scope;
  from: string;
  to: string;
  airline: string;
  /** The full page version, with the way on. Without it, a short block for the confirm screen. */
  page?: boolean;
}

/**
 * Said when neither end of the route is in India: what Praapya checks, why this flight is outside it, that no amount is shown,
 * and for a flight leaving the EU or the UK a link to the Regulation's own text. It states no amount and no claim about
 * what that Regulation gives.
 */
export function ScopeNotice({ scope, from, to, airline, page }: Props) {
  const { s } = useLang();
  const t = s.scope;
  const route = from.trim() && to.trim() ? { from: codeForCity(from), to: codeForCity(to) } : null;
  return (
    <section className={`scope${page ? " scope--page" : ""}`} aria-labelledby="scope-title" role="note">
      {page ? <h1 id="scope-title">{t.title}</h1> : <h2 id="scope-title" className="scope__title">{t.title}</h2>}
      <p className="scope__notice">{t.notice}</p>
      <ul className="scope__why">
        {scope.reasons.includes("neither_end_in_india") && route && <li>{fill(t.neitherEnd, route)}</li>}
      </ul>
      <p className="small">{t.noAmount}</p>
      {scope.euUk && (
        <p className="scope__eu">
          {t.eu}{" "}
          <a href={EUR_LEX_261} target="_blank" rel="noopener noreferrer" lang="en">
            {t.euLink}
          </a>
        </p>
      )}
      {page && (
        <div className="actions">
          <Link to="/check" className="btn btn--secondary btn--auto">
            {t.change}
          </Link>
          <Link to="/paste" className="btn btn--primary btn--auto">
            {t.another}
          </Link>
        </div>
      )}
    </section>
  );
}

/**
 * Notes on a flight that is in scope: it is international (Praapya's reading of CAR 1.1, 1.2 and 1.7), the airline is not
 * an Indian one Praapya knows (CAR 3.6.1), 3.4.2 is not offered, and, for a flight leaving the EU or the UK, a link to the
 * Regulation's text. Nothing here states an amount or what another regime gives.
 */
export function ScopeNotes({ scope, delay }: { scope: Scope; delay: boolean }) {
  const { s } = useLang();
  const t = s.scope;
  if (!scope.international && !scope.euUk) return null;
  return (
    <section className="scope scope--notes" role="note">
      <ul className="scope__notes">
        {scope.international && <li>{t.international}</li>}
        {scope.foreignCarrier && <li>{t.foreign}</li>}
        {scope.international && delay && <li>{t.domesticOnly}</li>}
        {scope.euUk && (
          <li>
            {t.eu}{" "}
            <a href={EUR_LEX_261} target="_blank" rel="noopener noreferrer" lang="en">
              {t.euLink}
            </a>
          </li>
        )}
      </ul>
    </section>
  );
}

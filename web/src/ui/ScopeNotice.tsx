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
 * Said when a route leaves India or the airline is one Raasta does not cover: what Raasta checks, why this flight is
 * outside it, that no amount is shown, and for an EU or UK route a link to the Regulation's own text. It states no amount
 * and no claim about what that Regulation gives.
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
        {scope.reasons.includes("international") && <li>{route ? fill(t.international, route) : t.internationalNoRoute}</li>}
        {scope.reasons.includes("airline_not_supported") && <li>{fill(t.airline, { airline: airline.trim() })}</li>}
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

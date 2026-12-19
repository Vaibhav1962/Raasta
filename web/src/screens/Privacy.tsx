import { Link, useNavigate } from "react-router-dom";
import { DRAFT_DAYS, FOLLOWED_DAYS } from "../lib/store";
import { fill } from "../lib/format";
import { FEEDBACK_URL } from "../lib/links";
import { weatherLookupAvailable } from "../lib/weather";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";

/** What is kept on the device, what can leave it, and how to clear it. The numbers are the store's own constants. */
export function Privacy() {
  const { s } = useLang();
  const { clearAll } = useClaim();
  const navigate = useNavigate();
  const p = s.privacy;
  return (
    <main className="sheet">
      <h1>{p.title}</h1>
      <p>{p.intro}</p>
      {p.sections.map((sec, n) => (
        <section key={sec.title} className="privacy__block">
          <h2 className="hid__title">{sec.title}</h2>
          <ul className="privacy__list">
            {sec.items.map((it) => (
              <li key={it}>{fill(it, { draft: DRAFT_DAYS, followed: FOLLOWED_DAYS })}</li>
            ))}
            {/* "What can leave this device" is the last section: the weather lookup is listed only where it exists. */}
            {n === p.sections.length - 1 && weatherLookupAvailable() ? <li key="weather">{p.weatherLookup}</li> : null}
          </ul>
        </section>
      ))}
      <p>
        <Link to="/how" className="how-link">
          {p.aws}
        </Link>
      </p>
      <div>
        <Button
          type="button"
          variant="secondary"
          className="btn--auto"
          onClick={() => {
            clearAll();
            navigate("/");
          }}
        >
          {s.foot.clear}
        </Button>
      </div>
      <p>
        <a href={FEEDBACK_URL} className="how-link" target="_blank" rel="noopener noreferrer">
          {p.feedback}
        </a>
      </p>
    </main>
  );
}

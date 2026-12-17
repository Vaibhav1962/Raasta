import { Link, Outlet, useLocation } from "react-router-dom";
import { useLang } from "../state/lang";

export function Shell() {
  const { s, toggle } = useLang();
  const wide = useLocation().pathname === "/"; // only the start screen splits wide
  return (
    <div className="app">
      <header className={`bar${wide ? " bar--wide" : ""}`}>
        <Link to="/" className="wordmark">
          {s.appName}
        </Link>
        <button type="button" className="lang-toggle" onClick={toggle} aria-label={s.langToggleLabel}>
          {s.langToggle}
        </button>
      </header>
      <Outlet />
    </div>
  );
}

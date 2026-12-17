import { Link, Outlet } from "react-router-dom";
import { useLang } from "../state/lang";

export function Shell() {
  const { s, toggle } = useLang();
  return (
    <div className="app">
      <header className="bar">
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

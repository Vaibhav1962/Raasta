import { useLayoutEffect } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";

/** Where Back goes from each screen. Fixed parents, so a deep link still has somewhere to go. */
function parentOf(path: string, sampleDay: string | undefined): string | null {
  if (path === "/" || path === "/follow-up") return null;
  if (path === "/check" || path === "/days") return "/";
  if (path === "/result") return sampleDay === "samples" ? "/" : sampleDay ? `/days/${sampleDay}` : "/check";
  if (path === "/card" || path === "/claim" || path === "/reason") return "/result";
  if (path.startsWith("/days/")) return "/days";
  return "/";
}

export function Shell() {
  const { s, toggle } = useLang();
  const { sample } = useClaim();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const parent = parentOf(pathname, sample?.dayId);

  // A new screen starts at the top. Without this the next screen opens at the previous one's scroll position.
  // A layout effect, so it happens before the page is painted (or before a view transition takes its snapshot).
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  const wide = pathname === "/" || pathname.startsWith("/days/");
  const bare = pathname === "/card"; // the counter card fills the screen and has no header

  return (
    <div className="app">
      <div className={`page${wide ? " page--wide" : ""}${bare ? " page--card" : ""}`}>
        {!bare && (
        <header className="top">
          {parent ? (
            <button type="button" className="back" onClick={() => navigate(parent)}>
              {s.back}
            </button>
          ) : (
            <Link to="/" className="wordmark">
              {s.appName}
            </Link>
          )}
          <div className="top__right">
            {pathname === "/" && (
              <Link to="/days" className="top__link">
                {s.days.title}
              </Link>
            )}
            <button type="button" className="lang-toggle" onClick={toggle} aria-label={s.langToggleLabel}>
              {s.langToggle}
            </button>
          </div>
        </header>
        )}
        <Outlet />
      </div>
    </div>
  );
}

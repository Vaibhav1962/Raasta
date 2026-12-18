import { useLayoutEffect } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";

/** Where Back goes from each screen. Fixed parents, so a deep link still has somewhere to go. */
function parentOf(path: string, sampleDay: string | undefined, tracking: boolean): string | null {
  if (path === "/" || path === "/follow-up") return null;
  if (path === "/check" || path === "/days" || path === "/how") return "/";
  if (path === "/result") return sampleDay === "samples" ? "/" : sampleDay ? `/days/${sampleDay}` : "/check";
  if (path === "/reply") return tracking ? "/follow-up" : "/result";
  if (path === "/card" || path === "/claim" || path === "/reason") return "/result";
  if (path.startsWith("/days/")) return "/days";
  return "/";
}

export function Shell() {
  const { s, lang, setLang } = useLang();
  const { sample, ladder } = useClaim();
  const { pathname, key, state } = useLocation();
  const navigate = useNavigate();
  const tracking = !sample && Boolean(ladder.sent.customer_care);
  const parent = parentOf(pathname, sample?.dayId, tracking);

  // A new screen starts at the top. Without this the next screen opens at the previous one's scroll position.
  // A layout effect, so it happens before the page is painted (or before a view transition takes its snapshot).
  // Coming back from the counter card, the stub is where the eye is going, so bring it into view instead.
  useLayoutEffect(() => {
    const stub = (state as { from?: string } | null)?.from === "card" ? document.querySelector(".pass__stub") : null;
    if (stub) stub.scrollIntoView({ block: "center", behavior: "instant" });
    else window.scrollTo(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  const dark = pathname === "/"; // the start screen's hero is Night, so its header is too
  const bare = pathname === "/card"; // the counter card fills the screen and has no header
  // "Track a claim" only when there is a claim to track (see `tracking` above); otherwise the link would bounce back.

  return (
    <div className="app">
      <div className="page">
        {!bare && (
          <header className={`top${dark ? " top--dark" : ""}`}>
            <div className="top__in">
              <Link to="/" className="logo" aria-label={s.appName}>
                <span className="logo__mark" aria-hidden="true">
                  ₹
                </span>
                <span className="logo__name">{s.appName}</span>
              </Link>
              <div className="top__right">
                <nav className="top__nav" aria-label={s.appName}>
                  <NavLink to="/days" className="top__link">
                    {s.nav.replay}
                  </NavLink>
                  {tracking && (
                    <NavLink to="/follow-up" className="top__link">
                      {s.nav.track}
                    </NavLink>
                  )}
                </nav>
                <div className="lang-switch" role="group" aria-label={s.langToggleLabel}>
                  <button type="button" className="lang-switch__opt" lang="hi" aria-pressed={lang === "hi"} onClick={() => setLang("hi")}>
                    हिंदी
                  </button>
                  <button type="button" className="lang-switch__opt" lang="en" aria-pressed={lang === "en"} onClick={() => setLang("en")}>
                    English
                  </button>
                </div>
              </div>
            </div>
          </header>
        )}
        {!bare && parent && (
          <div className="crumb">
            <button type="button" className="back" onClick={() => (pathname === "/reply" && key !== "default" ? navigate(-1) : navigate(parent))}>
              ← {s.back}
            </button>
          </div>
        )}
        <Outlet />
        {!bare && (
          <footer className="foot">
            <div className="foot__in">
              <p>{s.foot.law}</p>
              <p>
                <Link to="/how" className="foot__link">
                  {s.how.title}
                </Link>
              </p>
              <p className="foot__tag" lang="hi">
                {s.foot.tagline}
              </p>
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}

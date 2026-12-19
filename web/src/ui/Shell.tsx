import { useEffect, useLayoutEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { FEEDBACK_URL, DGCA_SOURCE_URL } from "../lib/links";
import { pageTitle } from "../lib/pageTitle";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";

/** Where Back goes from each screen. Fixed parents, so a deep link still has somewhere to go. */
function parentOf(path: string, sampleDay: string | undefined, tracking: boolean): string | null {
  if (path === "/" || path === "/follow-up") return null;
  if (path === "/paste" || path === "/days" || path === "/how" || path === "/privacy") return "/";
  if (path === "/check") return "/paste";
  if (path === "/result") return sampleDay === "samples" ? "/paste" : sampleDay ? `/days/${sampleDay}` : "/check";
  if (path === "/reply") return tracking ? "/follow-up" : "/result";
  if (path === "/card" || path === "/claim" || path === "/reason") return "/result";
  if (path.startsWith("/days/")) return "/days";
  return "/";
}

/** Which of the five steps a screen is, or 0 where there is no stepper (the landing page, the counter card, the rest). */
export function stepOf(path: string): number {
  return ({ "/paste": 1, "/check": 2, "/result": 3, "/claim": 4, "/follow-up": 5 } as Record<string, number>)[path] ?? 0;
}

/** The mark: an orange rounded square with an R, and a ticket notch on each side. */
function LogoMark() {
  return (
    <svg className="logo__mark" viewBox="0 0 36 36" width="36" height="36" aria-hidden="true" focusable="false">
      <path d="M10 0h16a10 10 0 0 1 10 10v5.5a2.5 2.5 0 0 0 0 5V26a10 10 0 0 1-10 10H10A10 10 0 0 1 0 26v-5.5a2.5 2.5 0 0 0 0-5V10A10 10 0 0 1 10 0Z" fill="var(--sodium)" />
      <text x="18" y="25.5" textAnchor="middle" fontSize="21" fontWeight="800" fill="var(--night)" fontFamily="var(--font-heading)">
        R
      </text>
    </svg>
  );
}

export function Shell() {
  const { s, lang, setLang } = useLang();
  const { sample, ladder, clearAll } = useClaim();
  const [cleared, setCleared] = useState(false);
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
  // The tab's title names the screen, in the language the person is reading, and follows a language change.
  useEffect(() => {
    document.title = pageTitle(pathname, s);
  }, [pathname, s]);
  const step = stepOf(pathname);
  // Only the stages this claim has. A sample has no letter to send and no follow-up (three stages); a real claim has a
  // letter (four) and gets a fifth, following it, once the letter is marked sent.
  const stages = s.stepper.steps.slice(0, sample ? 3 : tracking ? 5 : 4);
  const bare = pathname === "/card"; // the counter card fills the screen and has no header
  // "Track a claim" only when there is a claim to track (see `tracking` above); otherwise the link would bounce back.

  return (
    <div className="app">
      <div className="page">
        {!bare && (
          <header className="top">
            <div className="top__in">
              <Link to="/" className="logo" aria-label={s.appName}>
                <LogoMark />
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
            {step > 0 && step <= stages.length && (
              <nav className="stepper" aria-label={s.stepper.label}>
                <ol>
                  {stages.map((name, i) => {
                    const n = i + 1;
                    const state = n < step ? "done" : n === step ? "now" : "next";
                    return (
                      <li key={name} className={`stepper__step stepper__step--${state}`} aria-current={n === step ? "step" : undefined}>
                        <span className="stepper__n" aria-hidden="true">
                          {n}
                        </span>
                        <span className="stepper__name">{name}</span>
                      </li>
                    );
                  })}
                </ol>
              </nav>
            )}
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
              <p>{s.foot.disclaimer}</p>
              <p>{s.foot.law}</p>
              <p>
                <Link to="/how" className="foot__link">
                  {s.how.title}
                </Link>
              </p>
              <p className="foot__links">
                <Link to="/privacy" className="foot__link">
                  {s.foot.privacy}
                </Link>
                <a href={DGCA_SOURCE_URL} className="foot__link" target="_blank" rel="noopener noreferrer">
                  {s.foot.source}
                </a>
                <a href={FEEDBACK_URL} className="foot__link" target="_blank" rel="noopener noreferrer">
                  {s.foot.feedback}
                </a>
              </p>
              <p>
                <button
                  type="button"
                  className="foot__link foot__clear"
                  onClick={() => {
                    clearAll();
                    setCleared(true);
                    navigate("/");
                  }}
                >
                  {s.foot.clear}
                </button>
                {cleared && (
                  <span className="foot__cleared" role="status">
                    {s.foot.cleared}
                  </span>
                )}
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

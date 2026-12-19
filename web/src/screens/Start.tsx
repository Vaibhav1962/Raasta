import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { defaultRules } from "../../../rules";
import { fill, fmtRupees } from "../lib/format";
import { useLang } from "../state/lang";
import { Board } from "../ui/Board";
import { Intro, introWanted } from "../ui/Intro";

/**
 * The landing page: the opening scene (once per visit), the promise, an example pass, the three steps and the
 * one question that decides the cash. Pasting a message is the next screen (/paste); this page holds no input.
 */
export function Start() {
  const { s } = useLang();
  // The intro plays on every load of the landing page, and only there (the router also shows this page for unknown paths).
  const onLanding = useLocation().pathname === "/";
  const [intro, setIntro] = useState(introWanted);
  const topCash = Math.max(...defaultRules.rules["cancel.cash"].tiers.map((x) => x.amount_inr));
  const amount = fmtRupees(topCash);
  const upTo = fill(s.result.pass.upTo, { amount });

  return (
    <main className="start">
      {intro && onLanding && <Intro onDone={() => setIntro(false)} />}
      <section className="land" aria-labelledby="hero-title">
        <div className="land__in">
          <div className="land__copy">
            <h1 id="hero-title">{s.start.heroTitle}</h1>
            <p className="land__sub">{s.start.heroBody}</p>
            <div className="land__cta">
              <Link to="/paste" className="btn btn--accent btn--auto">
                {s.start.heroCta}
              </Link>
              <Link to="/days" className="btn btn--secondary btn--auto">
                {s.start.heroSecondary}
              </Link>
            </div>
          </div>
          <figure className="land__pass">
            <figcaption className="land__pass-head">
              <span>{s.start.passEyebrow}</span>
              <span>{s.start.passExample}</span>
            </figcaption>
            <p className="land__if">{s.start.passIf}</p>
            <Board variant="dark" size="card" lines={[upTo]} label={upTo} />
            <p className="land__refund">{s.start.passRefund}</p>
            <p className="land__para">{s.start.passPara}</p>
          </figure>
        </div>
      </section>

      <section className="how" aria-labelledby="how-title">
        <div className="how__in">
          <h2 id="how-title" className="visually-hidden">
            {s.start.stepsTitle}
          </h2>
          <ol className="how__steps">
            {s.start.steps.map((step, i) => (
              <li key={step.title} className="how__step">
                <span className="how__n" aria-hidden="true">
                  {i + 1}
                </span>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="decide" aria-labelledby="decide-title">
        <div className="decide__in">
          <h2 id="decide-title">{s.start.decide.title}</h2>
          <p className="decide__note">{s.start.decideNote}</p>
          <div className="decide__branches">
            <div className="decide__card">
              <p className="decide__when">{s.start.decide.ownWhen}</p>
              <p className="decide__then">{fill(s.start.decide.ownThen, { amount })}</p>
            </div>
            <div className="decide__card">
              <p className="decide__when">{s.start.decide.outsideWhen}</p>
              <p className="decide__then">{s.start.decide.outsideThen}</p>
            </div>
          </div>
          <p className="small">{s.start.decide.unclear}</p>
          <Link to="/paste" className="btn btn--accent btn--auto">
            {s.start.heroCta}
          </Link>
        </div>
      </section>
    </main>
  );
}

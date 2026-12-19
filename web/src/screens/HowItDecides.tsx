import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { deviceToday } from "../lib/extract";
import { fill } from "../lib/format";
import { LIVE_FUNCTIONS, LIVE_FUNCTION_IDS } from "../lib/liveFunctions";
import { walkthrough } from "../lib/howItDecides";
import { fetchRuleCheck, fmtChecked, RULES_SHA256, RULE_STATUS_URL, type RuleCheck } from "../lib/ruleCheck";
import { SAMPLES_ID } from "../lib/samples";
import { keepTogether } from "../lib/format";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";
import { Board } from "../ui/Board";
import { KindTag } from "../ui/KindTag";
import { Button } from "../ui/Button";
import { TrustLine } from "../ui/TrustLine";
import "./how.css";

/**
 * How it decides: the six steps, from the message to the answer, followed with one real sample. Every figure on
 * it is read from the code that does the work (lib/howItDecides.ts); nothing here is typed in by hand.
 */
export function HowItDecides() {
  const { s, lang } = useLang();
  const navigate = useNavigate();
  const { begin } = useClaim();
  const today = useMemo(deviceToday, []);
  const w = useMemo(() => walkthrough(today, lang, s), [today, lang, s]);
  const h = s.how;
  const [check, setCheck] = useState<RuleCheck | null>(null);
  useEffect(() => {
    if (!RULE_STATUS_URL) return;
    const ctl = new AbortController();
    void fetchRuleCheck(RULE_STATUS_URL, RULES_SHA256, undefined, ctl.signal).then((c) => !ctl.signal.aborted && setCheck(c));
    return () => ctl.abort();
  }, []);
  if (!w) return null;
  const k = h.rules.check;
  const checkLine = !check
    ? null
    : check.kind === "failed"
      ? check.lastOkAt
        ? fill(k.failed, { date: fmtChecked(check.checkedAt, lang), last: fmtChecked(check.lastOkAt, lang) })
        : fill(k.failedNever, { date: fmtChecked(check.checkedAt, lang) })
      : fill(check.kind === "same" ? k.same : k.differs, { date: fmtChecked(check.checkedAt, lang) });

  const openResult = () => {
    begin(w.run.message, w.run.parsed, w.run.form, w.run.sources, { dayId: SAMPLES_ID, passengerId: w.sample.id });
    navigate("/result", { state: { from: "board" } });
  };

  const n = w.checker.numbers;
  const q = w.checker.quotes;
  const cites = w.checker.citations;
  const c = s.claim;
  const step = (i: number) => fill(h.stepOf, { n: i });

  return (
    <main className="sheet hid">
      <h1>{h.title}</h1>
      <p className="hid__intro">{keepTogether(h.intro)}</p>

      <ol className="hid__steps">
        <li className="hid__step">
          <p className="hid__n">{step(1)}</p>
          <h2 className="hid__title">{h.message.title}</h2>
          <KindTag kind="message" />
          <p className="hid__what">{keepTogether(h.message.what)}</p>
          <div className="hid__real">
            <p className="hid__tag">{h.sample}</p>
            <blockquote className="hid__message" lang="en">
              {w.run.message}
            </blockquote>
          </div>
        </li>

        <li className="hid__step">
          <p className="hid__n">{step(2)}</p>
          <h2 className="hid__title">{h.facts.title}</h2>
          <KindTag kind="message" />
          <p className="hid__what">{keepTogether(h.facts.what)}</p>
          <div className="hid__real">
            <p className="hid__tag">{h.inThisSample}</p>
            <dl className="hid__facts">
              {w.facts.map((r) => (
                <div key={r.key}>
                  <dt>{r.label}</dt>
                  <dd>
                    {r.value} <span className="hid__src">{s.confirm.tags[r.source]}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </li>

        <li className="hid__step">
          <p className="hid__n">{step(3)}</p>
          <h2 className="hid__title">{h.rules.title}</h2>
          <KindTag kind="rule" />
          <p className="hid__what">{keepTogether(h.rules.what)}</p>
          <p className="hid__what">{keepTogether(h.rules.scope)}</p>
          <div className="hid__real">
            <p className="hid__tag">{fill(h.rules.version, { version: w.rules.version })}</p>
            <p>{keepTogether(fill(w.rules.verified < w.rules.clauses ? h.rules.draft : h.rules.checked, { count: w.rules.clauses, verified: w.rules.verified }))}</p>
            {checkLine && <p className="hid__check">{keepTogether(checkLine)}</p>}
            <p className="hid__tag">{h.rules.used}</p>
            <p className="hid__paras">
              {w.rules.used.map((id) => (
                <span key={id} className="para para--dark">
                  {id}
                </span>
              ))}
            </p>
          </div>
        </li>

        <li className="hid__step">
          <p className="hid__n">{step(4)}</p>
          <h2 className="hid__title">{h.engine.title}</h2>
          <KindTag kind="rule" />
          <p className="hid__what">{keepTogether(h.engine.what)}</p>
          <div className="hid__real">
            <p className="hid__tag">{h.inThisSample}</p>
            <ul className="hid__lines">
              {w.engineLines.map((line, i) => (
                <li key={i}>{keepTogether(line)}</li>
              ))}
            </ul>
          </div>
        </li>

        <li className="hid__step">
          <p className="hid__n">{step(5)}</p>
          <h2 className="hid__title">{h.checker.title}</h2>
          <KindTag kind="rule" />
          <p className="hid__what">{keepTogether(h.checker.what)}</p>
          <div className="hid__real">
            <p className="hid__tag">{h.inThisSample}</p>
            <div className="hid__checks">
              {n > 0 && <TrustLine kind="checked">{n === 1 ? c.checkNumbersOne : fill(c.checkNumbers, { n })}</TrustLine>}
              {q > 0 && <TrustLine kind="checked">{q === 1 ? c.checkQuotesOne : fill(c.checkQuotes, { n: q })}</TrustLine>}
              {cites > 0 && <TrustLine kind="checked">{cites === 1 ? h.checker.citationsOne : fill(h.checker.citations, { n: cites })}</TrustLine>}
              <TrustLine kind="checked">{c.checkDetails}</TrustLine>
            </div>
          </div>
        </li>

        <li className="hid__step">
          <p className="hid__n">{step(6)}</p>
          <h2 className="hid__title">{h.answer.title}</h2>
          <KindTag kind="rule" />
          <p className="hid__what">{keepTogether(h.answer.what)}</p>
          <div className="hid__real">
            <Board variant="light" size="card" lines={w.answer.tiles} />
            {w.answer.condition && <p className="hid__words">{keepTogether(w.answer.condition)}</p>}
            {w.answer.note && <p className="hid__words">{keepTogether(w.answer.note)}</p>}
            <Button type="button" variant="secondary" className="btn--auto" onClick={openResult}>
              {h.answer.open}
            </Button>
          </div>
        </li>
      </ol>

      <p className="hid__where">{keepTogether(h.where)}</p>

      <section className="hid__aws" aria-labelledby="hid-aws">
        <h2 id="hid-aws" className="hid__title">
          {h.aws.title}
        </h2>
        <p>{keepTogether(h.aws.intro)}</p>
        <div className="hid__live" data-live={LIVE_FUNCTIONS.join(",")}>
          <h3 className="hid__livetitle">{h.aws.live.title}</h3>
          {LIVE_FUNCTIONS.length === 0 ? (
            <p>{keepTogether(h.aws.live.none)}</p>
          ) : (
            <>
              <p>{h.aws.live.some}</p>
              <ul>
                {LIVE_FUNCTIONS.map((id) => (
                  <li key={id}>{h.aws.live.items[id]}</li>
                ))}
              </ul>
              {LIVE_FUNCTION_IDS.some((id) => !LIVE_FUNCTIONS.includes(id)) && (
                <>
                  <p>{h.aws.live.notLive}</p>
                  <ul>
                    {LIVE_FUNCTION_IDS.filter((id) => !LIVE_FUNCTIONS.includes(id)).map((id) => (
                      <li key={id}>{h.aws.live.items[id]}</li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </div>
        <dl className="hid__services">
          {h.aws.services.map((sv) => (
            <div key={sv.name} className="hid__service">
              <dt lang="en">{sv.name}</dt>
              <dd>{keepTogether(sv.does)}</dd>
            </div>
          ))}
        </dl>
        <p className="hid__leaves">{keepTogether(h.aws.leaves)}</p>
      </section>
      <p className="small">{s.foot.disclaimer}</p>
    </main>
  );
}

import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { defaultRules } from "../../../rules";
import { describeOutcome } from "../lib/describe";
import { fmtDate, fmtTime } from "../lib/format";
import { dayById, passengerState, replayDays, type ReplayDay } from "../lib/replay";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";

const dayDate = (d: ReplayDay, lang: "en" | "hi") => fmtDate(`${d.date}T00:00`, lang).replace(/^\S+\s/, "") + ` ${d.date.slice(0, 4)}`;

/** The two real days, as a list. */
export function DaysList() {
  const { s, lang } = useLang();
  return (
    <main className="sheet">
      <Link to="/" className="back">
        {s.back}
      </Link>
      <h1>{s.days.title}</h1>
      <p>{s.days.intro}</p>
      <ul className="day-list">
        {replayDays().map((d) => (
          <li key={d.id}>
            <Link to={`/days/${d.id}`} className="day-link">
              <span className="day-link__title">{d.title[lang]}</span>
              <span className="day-link__date">{dayDate(d, lang)}</span>
              <span className="day-link__fact">{d.facts[0]!.text[lang]}</span>
              <span className="tag tag--entered">{s.days.replay}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="small">{s.disclaimer}</p>
    </main>
  );
}

/** One real day: its public facts, then each sample passenger's result from the real engine. */
export function DayReplay() {
  const { id } = useParams();
  const { s, lang } = useLang();
  const navigate = useNavigate();
  const { begin } = useClaim();
  const day = id ? dayById(id) : undefined;
  if (!day) return <Navigate to="/days" replace />;

  const open = (pid: string) => {
    const p = day.passengers.find((x) => x.id === pid)!;
    const st = passengerState(day, p);
    begin(p.message, st.parsed, st.form, st.sources, { dayId: day.id, passengerId: p.id });
    navigate("/result");
  };

  return (
    <main className="sheet">
      <Link to="/days" className="back">
        {s.back}
      </Link>
      <h1>
        {day.title[lang]}, {dayDate(day, lang)}
      </h1>

      <section aria-labelledby="reported">
        <h2 id="reported" className="section-title">
          {s.days.factsTitle}
        </h2>
        <ul className="fact-list">
          {day.facts.map((f) => (
            <li key={f.source_url}>
              <p>{f.text[lang]}</p>
              <p className="small">
                {s.days.source}:{" "}
                <a href={f.source_url} target="_blank" rel="noopener noreferrer">
                  {f.source_title}
                </a>
              </p>
            </li>
          ))}
        </ul>
        <p className="small">{s.days.sourcesNote}</p>
      </section>

      <section aria-labelledby="sample-passengers">
        <h2 id="sample-passengers" className="section-title">
          {s.days.passengersTitle}
        </h2>
        <p className="note">{s.days.banner.replace("{day}", day.title[lang])}</p>
        <ul className="replay-list">
          {day.passengers.map((p) => {
            const st = passengerState(day, p);
            if (st.decision.status !== "ok") return null;
            const v = describeOutcome(st.decision, lang, s, defaultRules);
            const headline = [v.passTitle, v.passAmount].filter(Boolean).join(": ");
            const detail = v.passCondition ?? v.noCashNote ?? v.passNote;
            return (
              <li key={p.id}>
                <button type="button" className="replay-row" onClick={() => open(p.id)}>
                  <span className="replay-row__time">{fmtTime(p.received)}</span>
                  <span className="replay-row__body">
                    <span className="replay-row__reason">
                      {st.form.flightNumber} · {st.form.reason || s.days.noReason}
                    </span>
                    <span className="replay-row__result">{headline}</span>
                    {detail && <span className="replay-row__detail">{detail}</span>}
                  </span>
                  <span className="tag tag--entered">{s.days.sample}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <p className="small">{s.disclaimer}</p>
    </main>
  );
}

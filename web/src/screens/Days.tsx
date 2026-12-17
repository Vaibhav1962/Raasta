import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { defaultRules } from "../../../rules";
import { describeOutcome } from "../lib/describe";
import { fill, fmtDate, fmtTime } from "../lib/format";
import { codeForCity } from "../lib/iata";
import { dayById, passengerState, replayDays, replayRow, type ReplayDay } from "../lib/replay";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";
import { Pass } from "../ui/Pass";

const dayDate = (d: ReplayDay, lang: "en" | "hi") => fmtDate(`${d.date}T00:00`, lang).replace(/^\S+\s/, "") + ` ${d.date.slice(0, 4)}`;

/** The two real days, as a list. */
export function DaysList() {
  const { s, lang } = useLang();
  return (
    <main className="sheet">
      <h1>{s.days.title}</h1>
      <p>{s.days.intro}</p>
      <ul className="day-list">
        {replayDays().map((d) => (
          <li key={d.id}>
            <Link to={`/days/${d.id}`} className="day-row">
              <span className="day-row__title">{d.title[lang]}</span>
              <span className="day-row__date">{dayDate(d, lang)}</span>
              <span className="day-row__go">{s.days.replay}</span>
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
      <h1>
        {day.title[lang]}, {dayDate(day, lang)}
      </h1>

      <section aria-labelledby="reported">
        <h2 id="reported" className="section-title">
          {s.days.factsTitle}
        </h2>
        <ul className="fact-list">
          {day.facts.map((f, i) => (
            <li key={i}>
              <p>{f.text[lang]}</p>
              <p className="small">
                {s.days.source}:{" "}
                <a href={f.source_url} target="_blank" rel="noopener noreferrer">
                  {f.source_title}
                </a>
              </p>
              {f.note && <p className="small">{f.note[lang]}</p>}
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
        {/* From 960 px the four passengers sit side by side, each with the same pass the result screen shows. */}
        <div className="compare">
          {day.passengers.map((p) => {
            const st = passengerState(day, p);
            if (st.decision.status !== "ok") return null;
            const view = describeOutcome(st.decision, lang, s, defaultRules);
            const row = replayRow(st.decision, lang, s);
            const stub = {
              flight: st.form.flightNumber,
              route: fill(s.result.pass.route, { from: codeForCity(st.form.from), to: codeForCity(st.form.to) }),
              date: fmtDate(st.form.dep, lang),
              time: fmtTime(st.form.dep),
            };
            return (
              <article className="compare__col" key={p.id} aria-label={`${fmtTime(p.received)} ${st.form.reason || s.days.noReason}`}>
                <h3 className="compare__title">{`${fmtTime(p.received)} ${st.form.reason || s.days.noReason}`}</h3>
                <Pass view={view} stub={stub} stacked titleId={`pass-title-${p.id}`} labels={{ owed: s.result.pass.owed, stillOwed: s.result.pass.stillOwed }} />
                {row?.detail && row.detail !== view.passCondition && <p className="compare__detail">{row.detail}</p>}
                <ul className="compare__lines">
                  {view.rows.map((r, i) => (
                    <li key={i}>
                      <span className="compare__line-title">{r.title}</span>
                      <span className="compare__line-status">{r.statusLine}</span>
                    </li>
                  ))}
                </ul>
                <button type="button" className="link-action" onClick={() => open(p.id)}>
                  {s.days.open}
                </button>
              </article>
            );
          })}
        </div>
        <ul className="replay-list">
          {day.passengers.map((p) => {
            const st = passengerState(day, p);
            const row = replayRow(st.decision, lang, s);
            if (!row) return null;
            const { headline, detail } = row;
            return (
              <li key={p.id}>
                <button type="button" className="replay-row" onClick={() => open(p.id)}>
                  <span className="replay-row__title">{`${fmtTime(p.received)} ${st.form.reason || s.days.noReason}`}</span>
                  <span className="replay-row__result">{headline}</span>
                  {detail && <span className="replay-row__detail">{detail}</span>}
                  <span className="replay-row__go">{s.days.open}</span>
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

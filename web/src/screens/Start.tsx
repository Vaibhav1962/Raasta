import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { extractFields } from "../lib/extract";
import { formFromParsed } from "../lib/form";
import { replayDays } from "../lib/replay";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";

export function Start() {
  const { s, lang } = useLang();
  const navigate = useNavigate();
  const claim = useClaim();
  const [message, setMessage] = useState(claim.message);
  const [reading, setReading] = useState(false);
  const [notFlight, setNotFlight] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const empty = message.trim().length === 0;
  const days = replayDays();

  async function check() {
    setReading(true);
    setNotFlight(false);
    const parsed = await extractFields(message);
    setReading(false);
    if (!parsed.looksLikeFlightMessage) {
      setNotFlight(true);
      return;
    }
    const { form, sources } = formFromParsed(parsed);
    claim.begin(message, parsed, form, sources);
    navigate("/check");
  }

  return (
    <main className="sheet sheet--start">
      <section className="start__promise">
        <h1>{s.start.promiseTitle}</h1>
        <p>{s.start.promiseBody}</p>
        <div className="start__buttons">
          <Button type="button" onClick={() => box.current?.focus()}>
            {s.start.checkMyFlight}
          </Button>
          <Link to={`/days/${days[days.length - 1]!.id}`} className="btn btn--secondary">
            {s.start.replayLink.replace("{day}", days[days.length - 1]!.title[lang])}
          </Link>
        </div>
        <ul className="points">
          {s.start.points.map((p) => (
            <li key={p.title}>
              <strong>{p.title}</strong>
              <span>{p.body}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="start__product">
        <h1 className="start__title">{s.start.title}</h1>
        <label htmlFor="message" className="start__label">
          {s.start.title}
        </label>
        <textarea
          id="message"
          ref={box}
          className="field-text"
          value={message}
          onChange={(e) => {
            setMessage(e.target.value);
            setNotFlight(false);
          }}
          placeholder={s.start.messagePlaceholder}
          aria-describedby={notFlight ? "not-flight" : undefined}
        />
        {notFlight && (
          <p id="not-flight" className="error" role="alert">
            {s.start.notFlight}
          </p>
        )}
        <Button type="button" disabled={empty || reading} onClick={check}>
          {reading ? s.start.reading : s.start.check}
        </Button>

        <section aria-labelledby="real-days" className="real-days">
          <h2 id="real-days" className="section-title">
            {s.days.realDays}
          </h2>
          <ul className="day-list">
            {days.map((d) => (
              <li key={d.id}>
                <Link to={`/days/${d.id}`} className="day-row">
                  <span className="day-row__title">{d.title[lang]}</span>
                  <span className="day-row__date">{d.date.split("-").reverse().join(" / ")}</span>
                  <span className="day-row__go">{s.days.replay}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <p className="small">{s.disclaimer}</p>
      </section>
    </main>
  );
}

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { extractFields } from "../lib/extract";
import { formFromParsed } from "../lib/form";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";
import { Button } from "../ui/Button";

export function Start() {
  const { s } = useLang();
  const navigate = useNavigate();
  const claim = useClaim();
  const [message, setMessage] = useState(claim.message);
  const [reading, setReading] = useState(false);
  const [notFlight, setNotFlight] = useState(false);
  const empty = message.trim().length === 0;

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
      <section className="start-promise">
        <h1>{s.start.promiseTitle}</h1>
        <p>{s.start.promiseBody}</p>
        <ul className="points">
          {s.start.points.map((p) => (
            <li key={p.title}>
              <strong>{p.title}</strong>
              <span>{p.body}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="start-product">
        <h1 className="start-title">{s.start.title}</h1>
        <label htmlFor="message" className="visually-hidden">
          {s.start.messageLabel}
        </label>
        <textarea
          id="message"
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
        <p className="small">{s.disclaimer}</p>
      </section>
    </main>
  );
}

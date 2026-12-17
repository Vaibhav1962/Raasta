import { useState } from "react";
import { Button } from "../ui/Button";
import { useLang } from "../state/lang";

export function Start() {
  const { s } = useLang();
  const [message, setMessage] = useState("");
  const empty = message.trim().length === 0;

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
          onChange={(e) => setMessage(e.target.value)}
          placeholder={s.start.messagePlaceholder}
        />
        <Button type="button" disabled={empty}>
          {s.start.check}
        </Button>
        <p className="small">{s.disclaimer}</p>
      </section>
    </main>
  );
}

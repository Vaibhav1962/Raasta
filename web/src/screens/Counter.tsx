import { useEffect, useMemo } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { defaultRules } from "../../../rules";
import { buildCard } from "../lib/card";
import { fmtDateTime } from "../lib/format";
import { evaluate } from "../lib/form";
import { useClaim } from "../state/claim";
import { useLang } from "../state/lang";
import { en } from "../strings/en";
import { hi } from "../strings/hi";

/** Keeps the screen awake while the card is open, where the browser allows it. */
function useScreenAwake() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        const l = await navigator.wakeLock?.request("screen");
        if (cancelled) await l?.release();
        else lock = l ?? null;
      } catch {
        /* not supported or refused: the card still works */
      }
    };
    void request();
    const again = () => {
      if (document.visibilityState === "visible") void request();
    };
    document.addEventListener("visibilitychange", again);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", again);
      void lock?.release().catch(() => undefined);
    };
  }, []);
}

export function Counter() {
  const { s } = useLang();
  const navigate = useNavigate();
  const { form, parsed } = useClaim();
  const { decision } = useMemo(() => evaluate(form), [form]);
  useScreenAwake();

  if (!parsed) return <Navigate to="/" replace />;
  if (decision.status !== "ok") return <Navigate to="/check" replace />;

  const flight = `${form.flightNumber}`.trim() || `${form.airline}`.trim();
  const card = buildCard(decision, flight, defaultRules);
  const meta = [form.from && form.to ? `${form.from} – ${form.to}` : "", fmtDateTime(form.dep, "en")].filter(Boolean).join(", ");

  return (
    <main className="sheet card">
      <div className="card__top">
        <p className="card__for">
          <span lang="hi">{hi.card.forStaff}</span>
          <span lang="en">{en.card.forStaff}</span>
        </p>
        <button type="button" className="card__close" onClick={() => navigate(-1)}>
          {s.card.close}
        </button>
      </div>

      <p className="card__flight">{card.flight}</p>
      <p className="card__meta">{meta}</p>

      {card.blocks.map((b, i) => (
        <section className="card__block" key={i}>
          <p className="card__hi" lang="hi">
            {b.text.hi}
          </p>
          <p className="card__en" lang="en">
            {b.text.en}
          </p>
          {b.big && (
            <>
              <p className="card__big" lang="hi">
                {b.big.hi}
              </p>
              <p className="card__big-en" lang="en">
                {b.big.en}
              </p>
            </>
          )}
          {b.tails?.map((t, j) => (
            <div className="card__tail-pair" key={j}>
              <p className="card__hi card__tail" lang="hi">
                {t.hi}
              </p>
              <p className="card__en card__tail" lang="en">
                {t.en}
              </p>
            </div>
          ))}
        </section>
      ))}

      {card.quote && (
        <blockquote className="card__quote">
          <p lang="en">“{card.quote.text}”</p>
          <footer>
            <span lang="hi">{card.quote.cite.hi}</span>
            <span lang="en">{card.quote.cite.en}</span>
          </footer>
        </blockquote>
      )}
    </main>
  );
}

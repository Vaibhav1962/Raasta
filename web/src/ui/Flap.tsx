import { useEffect, useRef, useState } from "react";
import { flapAt, flipDuration, isWordUnit, prefersReducedMotion, units } from "../lib/flap";

/**
 * Text on split-flap tiles. When `text` changes, each tile steps through the letters between the old one and
 * the new one (lib/flap.ts) and the tiles start one after another. It never moves on first render, only when
 * `text` changes, and not at all when the person has asked for less motion: then the new text just appears.
 * The tiles are decoration (aria-hidden); the words a screen reader needs sit beside them.
 */
export function Flap({ text, className }: { text: string; className?: string }) {
  const target = units(text);
  const [shown, setShown] = useState<string[]>(target);
  const [moving, setMoving] = useState<boolean[]>([]);
  const current = useRef(shown);
  current.current = shown;

  useEffect(() => {
    const to = units(text);
    const from = current.current;
    if (from.join("") === to.join("") || prefersReducedMotion()) {
      setShown(to);
      setMoving([]);
      return;
    }
    const total = flipDuration(from, to);
    const start = performance.now();
    let raf = 0;
    let last = from;
    const step = (now: number) => {
      const t = now - start;
      const next = t >= total ? to : flapAt(from, to, t);
      const previous = last;
      last = next;
      setShown(next);
      setMoving(t >= total ? [] : next.map((c, i) => c !== (previous[i] ?? " ")));
      if (t < total) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [text]);

  return (
    <span className={`flap${className ? ` ${className}` : ""}`} aria-hidden="true">
      {shown.map((c, i) =>
        c === " " ? (
          <span key={i} className="flap__gap" />
        ) : (
          <span key={moving[i] ? `${i}-${c}` : i} className={`flap__tile${isWordUnit(c) ? " flap__tile--word" : ""}${moving[i] ? " flap__tile--tick" : ""}`}>
            {c}
          </span>
        ),
      )}
    </span>
  );
}

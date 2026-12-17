import { useEffect, useRef, useState } from "react";

export type BoardLine = string | { text: string; dim?: boolean };

interface Props {
  lines: BoardLine[];
  /** Dark for the hero and the live board; light for the pass card. */
  variant?: "dark" | "light";
  size?: "hero" | "card" | "compact";
  /** The board's heading, top left ("Departures"), and a small text top right (a date). */
  heading?: string;
  corner?: string;
  /** When this changes after the first render, the tiles flip. Pass something only a tap changes. */
  flipKey?: string | number;
  /** The words a screen reader gets. Defaults to the lines read in order. */
  label?: string;
  className?: string;
}

const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("en", { granularity: "grapheme" }) : null;
const graphemes = (text: string): string[] => (segmenter ? Array.from(segmenter.segment(text), (x) => x.segment) : Array.from(text));

/**
 * A departures board: one tile per character, in words so a long line wraps between words.
 * The tiles are decoration: a screen reader gets the same words as plain text. A flip happens only
 * when a tap changes `flipKey`, never when the page loads, and not at all when the person has asked for less motion.
 */
export function Board({ lines, variant = "dark", size = "card", heading, corner, flipKey, label, className }: Props) {
  const [flips, setFlips] = useState(0);
  const prev = useRef(flipKey);
  useEffect(() => {
    if (prev.current !== flipKey) {
      prev.current = flipKey;
      setFlips((n) => n + 1);
    }
  }, [flipKey]);

  const norm = lines.map((l) => (typeof l === "string" ? { text: l, dim: false } : { text: l.text, dim: Boolean(l.dim) }));
  const spoken = label ?? norm.map((l) => l.text).join(". ");
  let index = 0;

  return (
    <div className={`board board--${variant} board--${size}${flips > 0 ? " board--flipped" : ""}${className ? ` ${className}` : ""}`}>
      {(heading || corner) && (
        <div className="board__head" aria-hidden="true">
          <span>{heading}</span>
          <span>{corner}</span>
        </div>
      )}
      <p className="visually-hidden">{spoken}</p>
      <div className="board__rows" aria-hidden="true">
        {norm.map((l, li) => (
          <div key={li} className={`board__row${l.dim ? " board__row--dim" : ""}`}>
            {l.text
              .toLocaleUpperCase("en")
              .split(/\s+/)
              .filter(Boolean)
              .map((word, wi) => (
                <span key={wi} className="board__word">
                  {graphemes(word).map((g, gi) => {
                    const i = index++;
                    return (
                      <span key={`${flips}-${gi}`} className="board__tile" style={{ ["--i" as string]: i }}>
                        {g}
                      </span>
                    );
                  })}
                </span>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}

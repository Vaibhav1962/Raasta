import type { ParsedMessage, Span } from "../lib/parseMessage";

/** The pasted message, with each value the parser read underlined in amber where it came from. */
export function MessageWithSources({ text, parsed }: { text: string; parsed: ParsedMessage }) {
  const spans: Span[] = [];
  const add = (f?: { span: Span }) => f && spans.push(f.span);
  add(parsed.event);
  add(parsed.flightNumber);
  add(parsed.from);
  add(parsed.to);
  add(parsed.date);
  add(parsed.time);
  add(parsed.newTime);
  add(parsed.told);
  add(parsed.arrival);
  add(parsed.delayMinutes);
  add(parsed.reason);
  spans.sort((a, b) => a.start - b.start);

  const parts: { text: string; src: boolean }[] = [];
  let at = 0;
  for (const sp of spans) {
    if (sp.start < at) continue; // overlapping reads: underline the first
    if (sp.start > at) parts.push({ text: text.slice(at, sp.start), src: false });
    parts.push({ text: text.slice(sp.start, sp.end), src: true });
    at = sp.end;
  }
  if (at < text.length) parts.push({ text: text.slice(at), src: false });

  return (
    <blockquote className="message">
      {parts.map((p, i) => (p.src ? <span key={i} className="src">{p.text}</span> : <span key={i}>{p.text}</span>))}
    </blockquote>
  );
}

import { tracedSpans, type CheckResult } from "../../../checker/check";
import { fill } from "../lib/format";
import { useLang } from "../state/lang";
import { TrustLine } from "./TrustLine";

interface Props {
  text: string;
  check: CheckResult;
  usedStandard?: boolean;
  /** The sentence under the letter. */
  note?: string;
}

/** A letter with everything the checker traced underlined in green, and the three check lines. */
export function LetterView({ text, check, usedStandard, note }: Props) {
  const { s } = useLang();
  const c = s.claim;
  const parts: { text: string; traced: boolean }[] = [];
  let at = 0;
  for (const sp of tracedSpans(text)) {
    if (sp.start > at) parts.push({ text: text.slice(at, sp.start), traced: false });
    parts.push({ text: text.slice(sp.start, sp.end), traced: true });
    at = sp.end;
  }
  if (at < text.length) parts.push({ text: text.slice(at), traced: false });

  const n = check.numbers.checked;
  const q = check.quotes.checked;
  return (
    <div className="letterview">
      <div className="letterview__doc">
        <div className="letter">
          {parts.map((p, i) => (p.traced ? <span key={i} className="trace">{p.text}</span> : <span key={i}>{p.text}</span>))}
        </div>
        <p className="small letter-note">{note ?? c.letterNote}</p>
      </div>
      <div className="checks" aria-live="polite">
        {usedStandard && <p className="note">{c.usedStandard}</p>}
        {check.ok ? (
          <>
            {n > 0 && <TrustLine kind="checked">{n === 1 ? c.checkNumbersOne : fill(c.checkNumbers, { n })}</TrustLine>}
            {q > 0 && <TrustLine kind="checked">{q === 1 ? c.checkQuotesOne : fill(c.checkQuotes, { n: q })}</TrustLine>}
            <TrustLine kind="checked">{c.checkDetails}</TrustLine>
          </>
        ) : (
          <p className="error" role="alert">
            {c.blocked}
          </p>
        )}
      </div>
    </div>
  );
}

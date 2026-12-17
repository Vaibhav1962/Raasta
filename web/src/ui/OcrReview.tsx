import { fill } from "../lib/format";
import { markWords } from "../lib/ocr";
import { useLang } from "../state/lang";
import { Button } from "./Button";

interface Props {
  text: string;
  low: string[];
  onText: (t: string) => void;
  onUse: () => void;
  onAnother: () => void;
}

/**
 * What the screenshot said, before anything is decided. Words the reader was unsure of are marked;
 * editing a word clears its mark. Nothing here is a claim yet.
 */
export function OcrReview({ text, low, onText, onUse, onAnother }: Props) {
  const { s } = useLang();
  const o = s.ocr;
  const pieces = markWords(text, low);
  const marked = pieces.filter((p) => p.low).length;
  return (
    <div className="ocr-review">
      <h2 className="section-title">{o.reviewTitle}</h2>
      <p>{o.reviewNote}</p>
      <p className="small" role="status">
        {marked > 0 ? fill(o.lowCount, { n: marked }) : o.lowNone}
      </p>
      <p className="ocr-preview" aria-label={o.previewLabel}>
        {pieces.map((p, i) => (p.low ? <mark key={i} className="ocr-low">{p.text}</mark> : <span key={i}>{p.text}</span>))}
      </p>
      <label htmlFor="ocr-text" className="section-title">
        {o.fixLabel}
      </label>
      <textarea id="ocr-text" className="field-text" value={text} onChange={(e) => onText(e.target.value)} />
      <Button type="button" disabled={text.trim().length === 0} onClick={onUse}>
        {o.use}
      </Button>
      <button type="button" className="link-action" onClick={onAnother}>
        {o.another}
      </button>
    </div>
  );
}

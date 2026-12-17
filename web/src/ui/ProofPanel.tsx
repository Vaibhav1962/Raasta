import { defaultRules } from "../../../rules";
import { fill, fmtLongDate } from "../lib/format";
import { renderProof, type ProofSpec } from "../lib/prove";
import { useLang } from "../state/lang";
import { TrustLine } from "./TrustLine";

/**
 * The exact clause text behind a line, from the rules file, with the words the line rests on underlined.
 * Nothing here is typed in code: the text, the section, the source and the date all come from the rules file.
 */
export function ProofPanel({ id, spec }: { id: string; spec: ProofSpec }) {
  const { s, lang } = useLang();
  const p = s.result.proof;
  const clauses = renderProof(spec, defaultRules);
  return (
    <div className="proof" id={id}>
      <p className="small">{p.lead}</p>
      {lang === "hi" && <p className="small">{p.englishNote}</p>}
      {clauses.map((c) => (
        <section className="proof__clause" key={c.id} aria-label={fill(s.result.cite, { ids: c.id })}>
          <h3 className="proof__head">
            {fill(s.result.cite, { ids: c.id })}
            {c.section && <span className="proof__section">{c.section}</span>}
          </h3>
          <p className="proof__text" lang="en">
            {c.pieces.map((x, i) => (x.marked ? <mark key={i} className="proof__mark">{x.text}</mark> : <span key={i}>{x.text}</span>))}
          </p>
          <p className="small proof__meta">
            {p.document}. {fill(p.checked, { date: fmtLongDate(`${c.checkedDate}T00:00`) })}.{" "}
            <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer">
              {p.source}
            </a>
          </p>
          <TrustLine kind={c.verified ? "checked" : "review"}>{c.verified ? p.verified : p.unverified}</TrustLine>
        </section>
      ))}
    </div>
  );
}

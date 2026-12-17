import { defaultRules } from "../../../rules";
import { fill, fmtDuration, fmtRupees } from "../lib/format";
import { useLang } from "../state/lang";

/**
 * How the cancellation cash is set: one bar per tier of the rules file, the passenger's tier marked.
 * Every amount and limit is read from the rules file; nothing is typed here.
 */
export function AmountChart({ tierId }: { tierId: string }) {
  const { s, lang } = useLang();
  const a = s.result.amount;
  const tiers = defaultRules.rules["cancel.cash"].tiers;
  const top = Math.max(...tiers.map((t) => t.amount_inr));
  const label = (i: number): string => {
    const t = tiers[i]!;
    if (t.block_minutes_up_to_and_including !== undefined) {
      const prev = tiers[i - 1]?.block_minutes_up_to_and_including;
      return prev === undefined
        ? fill(a.upTo, { d: fmtDuration(t.block_minutes_up_to_and_including, lang) })
        : fill(a.between, { a: fmtDuration(prev, lang), b: fmtDuration(t.block_minutes_up_to_and_including, lang) });
    }
    return fill(a.over, { d: fmtDuration(t.block_minutes_over ?? 0, lang) });
  };
  return (
    <section className="amount" aria-labelledby="amount-title">
      <h2 id="amount-title" className="section-title">
        {a.title}
      </h2>
      <p className="small">{a.note}</p>
      <ol className="amount__bars">
        {tiers.map((t, i) => {
          const mine = t.id === tierId;
          return (
            <li key={t.id} className={`amount__bar${mine ? " amount__bar--mine" : ""}`} aria-current={mine ? "true" : undefined}>
              <span className="amount__mark">{mine ? a.yours : ""}</span>
              <span className="amount__value">{fmtRupees(t.amount_inr)}</span>
              <span className="amount__fill" aria-hidden="true" style={{ height: `${Math.round((t.amount_inr / top) * 150)}px` }} />
              <span className="amount__label">{label(i)}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

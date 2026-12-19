import { useMemo, useState } from "react";
import { defaultRules } from "../../../rules";
import { copyText } from "../lib/clipboard";
import { PREVIEW_NAME, previewLetter } from "../lib/claimPreview";
import { claimSubject } from "../lib/letter";
import { fill } from "../lib/format";
import { useClaim } from "../state/claim";
import { useEvaluation } from "../state/evaluation";
import { useLang } from "../state/lang";
import { Button } from "./Button";
import { GmailOpen } from "./GmailOpen";
import { LetterView } from "./LetterView";

/**
 * "Your claim letter" on a sample result screen. The whole letter is shown, with a placeholder name, and Copy
 * works. Send (mailto) is shown but off. Open in Gmail works, as a sample: To is empty, the subject starts "[SAMPLE, do not
 * send]", and this component never looks up an airline address, so a sample letter cannot be addressed to an airline.
 */
export function ClaimPreview() {
  const { s } = useLang();
  const { form } = useClaim();
  const { facts, decision } = useEvaluation();
  const [copied, setCopied] = useState(false);
  const c = s.claim;

  const chosen = useMemo(
    () => (decision.status === "ok" ? previewLetter({ outcome: decision, facts, rules: defaultRules, airline: form.airline, from: form.from.trim(), to: form.to.trim() }) : null),
    [decision, facts, form.airline, form.from, form.to],
  );
  if (!chosen) return null;

  return (
    <section className="claimpreview" aria-labelledby="claim-preview-title">
      <div className="claimpreview__head">
        <h2 id="claim-preview-title" className="section-title">
          {fill(c.title, { airline: form.airline })}
        </h2>
        <span className="claimpreview__badge">{c.preview.badge}</span>
      </div>
      <p className="small">{c.preview.note}</p>
      <p className="small">{fill(c.preview.name, { name: PREVIEW_NAME })}</p>
      <LetterView text={chosen.text} check={chosen.check} usedStandard={chosen.usedStandard} />
      <div className="claimpreview__buttons">
        <Button type="button" disabled>
          {c.send}
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            copyText(chosen.text).then(
              () => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              },
              () => undefined,
            );
          }}
        >
          {copied ? c.copied : c.copy}
        </Button>
      </div>
      <GmailOpen airline={form.airline} stage="customer_care" subject={claimSubject(facts)} body={chosen.text} sample />
      <div className="claimpreview__notes">
        <p className="small">{c.preview.sendOff}</p>
        <p className="small">{c.preview.copyNote}</p>
      </div>
    </section>
  );
}

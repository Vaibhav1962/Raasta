import { useMemo, useState } from "react";
import { copyText } from "../lib/clipboard";
import { fill } from "../lib/format";
import { airlineSite, planGmail, type MailStage } from "../lib/gmail";
import { useLang } from "../state/lang";
import { Button } from "./Button";

interface Props {
  airline: string;
  stage: MailStage;
  subject: string;
  /** The letter, as it will be in the message. */
  body: string;
  /** A sample letter: To stays empty and the subject says so. */
  sample?: boolean;
  /** Off while the letter or the name is not ready. */
  disabled?: boolean;
  /** More buttons for the same row (Copy, Download): one action row, with Open in Gmail first. */
  children?: import("react").ReactNode;
}

/**
 * "Open in Gmail". A real link (target _blank, rel noopener) that opens a compose window with To, the subject and the
 * letter filled in; the passenger reads it and presses Send in Gmail. This component sends, posts and fetches nothing.
 * Beside the button it shows where the letter will go and where that address comes from, or says there is no address on
 * file. A letter too long for a link is copied on the click and Gmail opens with only To and the subject.
 */
export function GmailOpen({ airline, stage, subject, body, sample = false, disabled = false, children }: Props) {
  const { s } = useLang();
  const c = s.claim;
  const [outcome, setOutcome] = useState<"copied" | "failed" | null>(null);
  const plan = useMemo(() => planGmail({ airline, stage, subject, body, sample }), [airline, stage, subject, body, sample]);
  const site = airlineSite(airline);

  return (
    <div className="gmail">
      <div className="gmail__row">
      {disabled ? (
        <Button type="button" variant="secondary" disabled>
          {c.gmail}
        </Button>
      ) : (
        <a
          className="btn btn--secondary"
          href={plan.href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => {
            // The click itself opens the tab (the link). Over the limit, the same click also copies the letter.
            if (!plan.copyLetter) return;
            copyText(body).then(
              () => setOutcome("copied"),
              () => setOutcome("failed"),
            );
          }}
        >
          {c.gmail}
        </a>
      )}
      {children}
      </div>
      <p className="small">{c.gmailNote}</p>
      {plan.devOverride ? (
        <p className="small">{fill(c.gmailDev, { address: plan.to })}</p>
      ) : sample ? (
        <p className="small">{c.gmailSample}</p>
      ) : plan.recipient ? (
        <p className="small">
          {fill(c.gmailTo, { address: plan.recipient.address })}{" "}
          <a href={plan.recipient.sourceUrl} target="_blank" rel="noopener noreferrer" className="how-link">
            {c.gmailSource}
          </a>
        </p>
      ) : (
        <p className="small">
          {c.gmailNoAddress}{" "}
          {site && (
            <a href={site} target="_blank" rel="noopener noreferrer" className="how-link">
              {fill(c.gmailWebsite, { airline })}
            </a>
          )}
        </p>
      )}
      {plan.copyLetter && <p className="small">{c.gmailLong}</p>}
      {outcome && (
        <p className="small" role="status">
          {outcome === "copied" ? c.gmailCopied : c.gmailCopyFailed}
        </p>
      )}
    </div>
  );
}

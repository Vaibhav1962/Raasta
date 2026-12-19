import { useEffect, useState } from "react";
import { dueText, LADDER_API, LADDER_STAGES, type ServerClaim } from "../lib/ladderApi";
import { fill } from "../lib/format";
import { useLang } from "../state/lang";

const POLL_MS = 4000;

/**
 * One line from Praapya's own record of the claim: which step it is on and when the next is due. It is read when the
 * page opens, and again every few seconds only while the server says it is in demo timing (so a moving claim can be
 * watched). It never blocks the page and shows nothing without a server record. The demo badge shows whenever the
 * server reports demo timing.
 */
export function LadderPanel({ claimId, airline }: { claimId: string; airline: string }) {
  const { s, lang } = useLang();
  const f = s.follow;
  const [record, setRecord] = useState<ServerClaim | null>(null);
  const [demo, setDemo] = useState(false);

  useEffect(() => {
    if (!LADDER_API) return;
    let live = true;
    void LADDER_API.demo().then((d) => live && setDemo(d));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!LADDER_API || !claimId) return;
    let live = true;
    const read = () => void LADDER_API!.read(claimId).then((r) => live && r && setRecord(r));
    read();
    const timer = demo ? window.setInterval(read, POLL_MS) : undefined;
    return () => {
      live = false;
      if (timer) window.clearInterval(timer);
    };
  }, [claimId, demo]);

  if (!LADDER_API) return null;
  const n = record ? LADDER_STAGES.indexOf(record.stage) + 1 : 0;
  return (
    <div className="ladder__record">
      {demo && (
        <p className="ladder__demo" role="status">
          {f.demoBadge}
        </p>
      )}
      {record && (
        <p className="small" role="status">
          {record.nextStepAt
            ? fill(f.record, { n, step: fill(f.steps[record.stage], { airline }), date: dueText(record.nextStepAt, lang, demo) })
            : fill(f.recordNoNext, { n, step: fill(f.steps[record.stage], { airline }) })}
        </p>
      )}
    </div>
  );
}

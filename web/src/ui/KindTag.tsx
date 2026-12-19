import type { ClaimKind } from "../lib/claimKind";
import { useLang } from "../state/lang";

/**
 * The label on a claim line (lib/claimKind.ts). `entered` is for a fact the person typed: it is a "message" kind line with
 * the words "You entered". The design audit requires one of these on every claim line it knows (scripts/design-audit.mjs, claim-label).
 */
export function KindTag({ kind, entered = false, missing = false }: { kind: ClaimKind; entered?: boolean; missing?: boolean }) {
  const { s } = useLang();
  return (
    <span className={`kind kind--${kind}`} data-kind={kind}>
      {kind === "message" && missing ? s.kinds.missing : kind === "message" && entered ? s.kinds.entered : s.kinds[kind].label}
    </span>
  );
}

import type { ClaimKind } from "../lib/claimKind";
import { useLang } from "../state/lang";

/**
 * The label on a claim line (lib/claimKind.ts). `entered` is for a fact the person typed: it is a "message" kind line with
 * the words "You entered". The design audit requires one of these on every claim line it knows (scripts/design-audit.mjs, claim-label).
 *
 * `quiet` is for the result page: a line that rests on a paragraph, on the message or on evidence shows only its clause chip, and
 * the label stays in the page for a screen reader. Only "Praapya's reading" and "Not in the rules" are shown, as plain text,
 * because those are the two a passenger needs to be told about.
 */
export function KindTag({ kind, entered = false, missing = false, quiet = false }: { kind: ClaimKind; entered?: boolean; missing?: boolean; quiet?: boolean }) {
  const { s } = useLang();
  const label = kind === "message" && missing ? s.kinds.missing : kind === "message" && entered ? s.kinds.entered : s.kinds[kind].label;
  if (quiet) {
    const shown = kind === "suggestion" || kind === "not_covered";
    return (
      <span className={`kind kind--quiet kind--${kind}${shown ? " kind--plain" : ""}`} data-kind={kind}>
        {shown ? (kind === "suggestion" ? s.kinds.quiet.suggestion : s.kinds.quiet.not_covered) : <span className="visually-hidden">{label}</span>}
      </span>
    );
  }
  return (
    <span className={`kind kind--${kind}`} data-kind={kind}>
      {label}
    </span>
  );
}

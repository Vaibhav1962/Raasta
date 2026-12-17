import type { ReactNode } from "react";

/** A small green tick for "checked", an amber ring for "read, check it". Never a sparkle. */
export function TrustLine({ kind, children }: { kind: "checked" | "review"; children: ReactNode }) {
  return (
    <p className={`trust trust--${kind}`}>
      <svg className="trust__icon" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
        {kind === "checked" ? (
          <path d="M3.5 9.5 7.5 13.5 14.5 4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <circle cx="9" cy="9" r="6.2" fill="none" stroke="currentColor" strokeWidth="2.2" />
        )}
      </svg>
      <span>{children}</span>
    </p>
  );
}

import type { ReactNode } from "react";

/** A filled green tick for "checked", an amber ring for "read, check it". Never a sparkle. */
export function TrustLine({ kind, children }: { kind: "checked" | "review"; children: ReactNode }) {
  return (
    <p className={`trust trust--${kind}`}>
      <svg className="trust__icon" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
        {kind === "checked" ? (
          <>
            <circle cx="9" cy="9" r="9" fill="currentColor" />
            <path className="trust__tick" d="M5 9.4 7.9 12.2 13 6.4" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </>
        ) : (
          <>
            <circle cx="9" cy="9" r="7.8" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path className="trust__bang" d="M9 5.2v4.4" strokeWidth="1.8" strokeLinecap="round" />
            <circle className="trust__bang-dot" cx="9" cy="12.2" r="1" />
          </>
        )}
      </svg>
      <span>{children}</span>
    </p>
  );
}

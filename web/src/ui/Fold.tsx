import type { ReactNode } from "react";

/**
 * A section that starts closed behind a one-line header. A native <details>, so it opens from the keyboard
 * (Enter or Space on the header) and a screen reader announces open or closed. The header is the section's heading.
 */
export function Fold({ id, title, answer, children }: { id: string; title: string; /** The section's one-line answer, shown in the closed header. */ answer?: string; children: ReactNode }) {
  return (
    <details className="fold" id={id}>
      <summary className="fold__head">
        <span className="fold__text">
          <h2 className="fold__title">{title}</h2>
          {answer && <span className="fold__answer">{answer}</span>}
        </span>
        <svg className="fold__chev" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
          <path d="M4 7l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="fold__body">{children}</div>
    </details>
  );
}

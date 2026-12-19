import type { Strings } from "../strings/en";

/** The routes the router has; anything else is the 404 screen. Kept in step with App.tsx by tests/polish.test.ts. */
export const KNOWN_PATHS = ["/", "/paste", "/check", "/result", "/card", "/claim", "/reason", "/reply", "/follow-up", "/how", "/days", "/privacy"] as const;

/** The browser tab's title for a path, in the person's language. "Name · Praapya" except the landing page, whose title stands alone. */
export function pageTitle(pathname: string, s: Strings): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const t = s.pageTitle;
  if (path === "/") return t.start;
  const name =
    path === "/paste" ? t.paste
    : path === "/check" ? t.check
    : path === "/result" ? t.result
    : path === "/card" ? t.card
    : path === "/claim" ? t.claim
    : path === "/reason" ? t.reason
    : path === "/reply" ? t.reply
    : path === "/follow-up" ? t.follow
    : path === "/how" ? s.how.title
    : path === "/privacy" ? t.privacy
    : path === "/days" || path.startsWith("/days/") ? s.days.title
    : t.notFound;
  return `${name} · ${s.appName}`;
}

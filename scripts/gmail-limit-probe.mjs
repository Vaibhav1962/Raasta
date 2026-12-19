// Finds where Gmail's front end starts refusing a compose link, to set SAFE_GMAIL_URL_LENGTH in web/src/lib/gmail.ts.
// It sends ordinary GET requests to https://mail.google.com/mail/ with filler text ("aaaa...", or percent-encoded
// Devanagari) as the body and no sign-in: nothing about any person or letter. Run: node scripts/gmail-limit-probe.mjs
// Measured 19 Dec 2026: direct, accepted (302 to sign-in) up to about 8,190 characters and refused (400) above;
// followed through the sign-in page (which carries the link inside another), 200 up to about 7,000 and 400 above.
// Gmail can change this at any time; the app's limit (6,000) leaves a margin and is a guess about the future only there.

const HEAD = "https://mail.google.com/mail/?view=cm&fs=1&to=&su=x&body=";
const make = (len, unit) => HEAD + unit.repeat(Math.max(0, Math.floor((len - HEAD.length) / unit.length)));

async function accepted(url, follow) {
  const r = await fetch(url, { redirect: follow ? "follow" : "manual" });
  return follow ? r.status === 200 : r.status === 302;
}

async function largest(unit, follow, lo, hi) {
  if (!(await accepted(make(lo, unit), follow))) return `refused even at ${lo}`;
  while (hi - lo > 8) {
    const mid = (lo + hi) >> 1;
    if (await accepted(make(mid, unit), follow)) lo = mid;
    else hi = mid;
  }
  return lo;
}

console.log("direct, plain text          :", await largest("a", false, 2000, 12000));
console.log("via sign-in, plain text     :", await largest("a", true, 2000, 12000));
console.log("via sign-in, percent-encoded:", await largest("%E0%A4%85", true, 2000, 12000));

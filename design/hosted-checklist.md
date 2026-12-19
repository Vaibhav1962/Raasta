# Hosted site: checklist

For the person who runs the Amplify app. It has no addresses, keys or account details in it: the four function addresses
are the backend stack's outputs, and you paste them into the Amplify console yourself. They are public addresses by
design (anyone with one can call that function), but they are not kept in this repository.

## 1. One-time setup (about 10 minutes)

1. **Deploy the backend** from `infra/` (`npx cdk deploy`). If the Amplify app's address is not `https://praapya.amplify.app`, set
   `PRAAPYA_SITE_ORIGIN=https://<the address>` first: the same one value then goes into the backend's CORS list (so the browser
   may call it) and, at build time, into the page's share image and canonical link. A wrong address here is the usual reason
   the browser blocks the calls. It must be `https`, with no path and no port.
2. **Read the four outputs**: `ClaimCreateEndpoint`, `ClaimReadEndpoint`, `LadderStartEndpoint` and `LadderEventEndpoint`
   (CloudFormation console, stack `PraapyaBackend`, Outputs tab; or `aws cloudformation describe-stacks --stack-name PraapyaBackend`).
   Also note `LadderTiming`: it says `DEMO` (waits of seconds) or `real` (15 days).
3. **Set them in Amplify** (App settings, Environment variables), exactly these four names, all four needed:
   `VITE_CLAIM_CREATE_URL`, `VITE_CLAIM_READ_URL`, `VITE_LADDER_START_URL`, `VITE_LADDER_EVENT_URL`.
   Optionally `VITE_METAR_URL` (the `MetarEndpoint` output) to turn on the hosted weather block, and `PRAAPYA_SITE_ORIGIN` (same value as in step 1). If any of the four is missing, the page makes no server record and
   works as before; nothing breaks.
4. **Redeploy the Amplify app** (a build reads the variables, so changing one needs a new build).

## 2. Check the page itself

- [ ] Open the site. `/how`, `/privacy` and a replay day (Days) open when typed straight into the address bar (no "Not Found").
- [ ] View source, or paste the link into a link-preview tool: `og:image`, `twitter:image` and the canonical link are full
      `https://...` addresses on the site's own origin, and the image loads.
- [ ] Do the flow: Start, paste a fog-delay message (see "Try it yourself" in the README), Confirm, Result. Open "Evidence". For a fog message the weather block says
      **"The weather lookup is not available in the hosted version"** (or, with `VITE_METAR_URL` set and the backend deployed, the airport's raw report with its source). It never says "We couldn't get the weather report", and
      the browser's Network tab shows **no** request to `/api/metar` (with `VITE_METAR_URL` set it shows one GET to the function's address, with only an airport code, hours and a date in it).
- [ ] Privacy screen: "What can leave this device" does not list the weather lookup.

## 3. Check the ladder end to end (needs the four variables)

Use a **real** message you typed or pasted yourself (not a sample: a sample never creates a record). Keep the browser's
developer tools open on the Network tab.

1. [ ] Go to Result, the counter card, then the claim letter. Press "I have sent it: track my claim". **One** request goes to
       the ClaimCreate address (status 201; its body holds only an airline code, a step name, a date and five
       true/false flags, nothing you wrote), then one to LadderStart (status 202). Nothing is sent to the airline: "Open in Gmail"
       only opens your own mail window.
2. [ ] The follow-up screen shows a line like "Praapya's record: step 1 of 5, ... The next step is due ...". If `LadderTiming` is
       `DEMO`, it also shows "Demo timing: waits are 10 seconds".
3. [ ] Reload the page: a GET to ClaimRead (status 200) returns the claim at its first step, with a due time. The stage only
       moves when you press a button (the ladder waits for your word), not by itself.
4. [ ] On the follow-up screen press "I got a reply", then "They refused" (or "They paid or refunded me"): one POST to LadderEvent (status 202), and the
       record line changes to the next step. A word the claim is not waiting for answers 409, and the page shows nothing alarming.
5. [ ] In the AWS console, Step Functions, state machine `PraapyaLadder`: the execution for that claim is Running or Succeeded,
       and the DynamoDB `Claims` item has the same stage as the page.
6. [ ] Privacy screen, "Clear my data": the claim is gone from the device. The server record is **not** (the page cannot delete
       it); it expires by itself after 180 days.

## 4. If something fails

| What you see | Most likely cause |
|---|---|
| The browser console says a request was blocked by CORS | The site's address is not in the backend's CORS list: redeploy the backend with `PRAAPYA_SITE_ORIGIN` set to it |
| No requests to any function address at all | One of the four variables is missing or empty, or the app was not rebuilt after setting them |
| Status 503 from LadderStart | The cap of 200 running ladders is reached |
| Status 413 or 400 from ClaimCreate | A field the function does not accept: report it, the page sends only the five allowed ones |
| The record never moves past step 1 | `LadderTiming` is `real`: the gap is 15 days, not seconds |

## 5. What this checklist cannot tell you

It checks that the pieces connect. It does not check that the real timing (15 days) behaves, because nobody has waited 15 days;
the machine was run in demo timing. See `design/ladder.md`.

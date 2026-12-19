# Praapya

What you're owed when your flight doesn't fly, and a claim that goes out the moment you say so. Built for Winter Hacks 2026 (17 to 20 December).

**[Read the one-page write-up: WRITEUP.md](WRITEUP.md)** (the problem, what is built, each AWS service and why, what is not built, the limits). Feedback and problems: [GitHub Issues](https://github.com/Vaibhav1962/Praapya/issues).

Praapya checks Indian airline rules. It isn't legal advice.

## Architecture

The decision is made in the browser. The AWS services sit around it; each box is a thing in this repository (`infra/lib/backend-stack.ts`, `backend/`). The dashed lines are used only where the page is built with the function addresses (`VITE_*_URL`); without them the page works alone.

```mermaid
flowchart LR
  subgraph Browser["The passenger's browser (the engine runs here)"]
    P["Paste or screenshot"] --> C["Confirm facts"] --> E["Rules engine<br/>data/car-m-iv.json"] --> R["Result, counter card,<br/>claim letter"]
  end
  R -- "opens" --> M["Passenger's own<br/>email app"]
  E -. "confirmed facts" .-> D["Lambda: Decide"]
  R -. "Hindi card lines, on Play" .-> A["Lambda: Audio"] --> PO["Amazon Polly"]
  R -. "airline code and step,<br/>when she says she sent it" .-> CL["Lambda: ClaimCreate,<br/>ClaimRead"] --> DB[("DynamoDB<br/>Claims, 180 days")]
  R -. "start and replies" .-> LS["Lambda: LadderStart,<br/>LadderEvent"] --> SF["Step Functions<br/>PraapyaLadder"] --> DB
  EB["EventBridge Scheduler<br/>daily"] --> W["Lambda: rule watch"] --> WT[("DynamoDB<br/>rule check")]
  RS["Lambda: RuleStatus"] --> WT
  R -. "How it decides page" .-> RS
  D & A & CL & LS & SF & W --> CW["CloudWatch logs<br/>and dashboard"]
  AM["Amplify Hosting<br/>(amplify.yml)"] -. "serves the site" .-> Browser
```

## Open in Gmail

On the claim screen, the follow-up letters and the sample's letter preview, **Open in Gmail** is a link to `https://mail.google.com/mail/?view=cm&fs=1&to=…&su=…&body=…`, opened in a new tab (`rel="noopener noreferrer"`). Praapya sends nothing: the passenger reads the draft and presses Send in Gmail.

- **To** is the airline's address for the rung she is at (customer care, then nodal officer, then appellate authority) from `data/airlines.json`, and only if the file holds an address with a source. The address and its source link are shown beside the button. With no sourced address (Air India's customer care is a portal, and other airlines are not in the file) To is empty and the page says "No address on file, use the airline's website". An address is never guessed.
- **A sample** gets an empty To and a subject starting `[SAMPLE, do not send]`.
- **Length.** The whole letter goes in the link up to 6,000 characters. Measured (`node scripts/gmail-limit-probe.mjs`, signed out, filler text only): Gmail's front end answers up to about 8,190 characters and refuses longer links with HTTP 400; through the sign-in page it breaks from about 7,000. Above 6,000 the click also copies the letter, and Gmail opens with only To and the subject ("Letter copied, paste it into the message").
- **Trying it without a real airline address:** put `PRAAPYA_DEV_GMAIL_TO=you@example.com` in `web/.env.local` (see `web/.env.example`) and restart `npm run dev`. To becomes your inbox, and the page says so. It is read by the dev server only; a production build never contains it, and tests build with it set to check.
- **Check it in a real browser:** `node scripts/gmail-e2e.mjs` builds the app, pastes an IndiGo and an Air India message and opens a sample, clicks the button in headless Chrome and prints the exact URL each opens. Gmail itself is never reached (its address is blocked in that browser).

## Scope

Praapya applies India’s DGCA rules (CAR Section 3, Series M, Part IV) to a flight with **at least one end in India, on any airline**. That is Praapya’s reading of paragraphs 1.1 ("international routes to/from India"), 1.2 ("foreign carriers operating to/from India") and 1.7 ("all scheduled and non-scheduled operators"), all three in the rules file and checked against the PDF. It is a reading, not legal advice.

- **International flights to or from India** get the CAR amounts, on any airline. For a foreign carrier the result adds "Foreign airlines may pay under their own country’s rules instead (CAR 3.6.1)." Paragraph 3.4.2 (another flight or a refund after a delay of over 6 hours) is for domestic flights only, so it is never offered on an international flight: the engine is told a flight is not domestic whenever its route says so.
- **A flight with neither end in India** is out of scope: a notice (English and Hindi) and no amount, pass, letter or claim.
- **A flight leaving an EU or UK airport** also shows "You may also have rights under EU or UK rules" with a link to the Regulation 261/2004 text on EUR-Lex. Praapya says nothing about what that Regulation gives.
- **An airport Praapya does not know** is not guessed at: it neither puts a flight in scope nor out.
- **An airline with no sourced address** (`data/airlines.json` holds IndiGo, Air India and, in part, Akasa Air) gets the full answer and letter; the To line is empty and the page says "no address on file, use the airline’s website".
- Paragraph 3.4.5 (who must prove that, and when, the passenger was told of a delay) may be cited in a delay letter only about when the passenger was told, never about the cause.

`design/scope.md` has the audit that led here and the update of 19 Dec 2026.

## Rules file

**Verifying the clause texts: `npm run verify-clauses`.** It downloads the DGCA PDF (or reads `--pdf <file>`, or `PRAAPYA_CAR_PDF`), checks its SHA-256 against `source_pdf_sha256`, extracts the PDF's text itself with `pdftotext -raw` (poppler), normalises only whitespace, typographic quotes and page headers, and fails unless every clause in `data/car-m-iv.json` is found in it word for word (a line-end hyphen the typesetter added is the only allowed difference). `--write` marks the clauses verified only after a pass. All 34 clauses passed on 19 Dec 2026 (rules version `car-m-iv/rev4-2023-01-25/v1`). That checks the *text*; the `rules` and `cause_phrases` sections are Praapya's own reading of it, not legal advice.

`data/car-m-iv.json` holds the DGCA rules the engine uses: the exact clause text of CAR Section 3, Series M, Part IV (Rev. 4, 25 January 2023) with its source URL and the date checked, plus Praapya's structured reading of those clauses. Every clause carries `verified`, which is `false` until the owner has checked it against the PDF.

The clause text is generated, not typed. To rerun it, work in a scratch folder outside the repo (the PDF is untrusted input) and pass paths as arguments:

```sh
curl -L -o car.pdf "https://www.dgca.gov.in/digigov-portal/Upload?flag=iframeAttachView&attachId=we1PSlOuQhYdHcwKKrm7ew%3D%3D"
pdftotext -enc UTF-8 -layout car.pdf car-layout.txt
pdftotext -enc UTF-8 -raw car.pdf car-raw.txt
node scripts/build-car-json.mjs car-layout.txt car-raw.txt car.pdf data/car-m-iv.json
```

`pdftotext` comes from poppler. The script cross-checks the two extractions and marks any clause where they disagree `needs_manual_check`. A clause keeps `verified: true` on a rerun only if its text is unchanged. The structured `rules` and `cause_phrases` sections come from `scripts/car-extras.mjs`; edit them there, not in the JSON. Check the new file against the PDF again if the DGCA publishes a newer revision.

## Run the app

Dependencies are installed per folder (`node_modules` in the repo root and in `web/`), so there is nothing to activate. From the repo root:

```sh
npm run setup   # clean install of all three folders (root, web, infra) from the lockfiles
npm run dev     # starts the app at http://localhost:5173
```

`npm run build` and `npm run preview` build and serve the production version. Node 22.12 or newer is needed (tests, type check and the screen audit were run on 22.12.0, 24.0.0 and 26.13.1; 22.12 is the lowest version vitest and vite accept). The Docker image uses Node 24.

If the page does not load: read the address Vite prints (it is `http://127.0.0.1:5173/`, and `http://localhost:5173/` works too). If 5173 is busy Vite moves to the next port and prints that one instead. Only one dev server can run per project; a second one stops with "Found another Vite dev process". The Docker version is always at `http://localhost:5180/`.

The app reads the pasted message with a pattern parser (`MODEL_PROVIDER=none`) and runs the rules engine in the browser until the `/decide` endpoint exists. The airline directory in `data/airlines.json` has no customer care addresses yet: they are filled in from each airline's own page, never guessed.

## Screenshot reading

"Upload a screenshot instead" reads an airline message from a picture, in the browser, in English and Hindi. The picture is shrunk to 1,600 px wide in memory, read by Tesseract.js and dropped: it is never uploaded or stored. The passenger sees the text, with the words the reader was unsure of marked, and corrects it before anything is decided.

Nothing is fetched from a CDN. The worker script and WebAssembly core are served from `node_modules` by a small Vite plugin (`web/vite.config.ts`), and the language data is committed in `web/public/tessdata/`; see `web/public/tessdata/NOTICE.txt` for its source, checksums and licence.

## Credits and licences

- [Tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 and tesseract.js-core: Apache License 2.0. The OCR engine inside the core is [Tesseract OCR](https://github.com/tesseract-ocr/tesseract), Apache License 2.0.
- Language data `eng.traineddata` and `hin.traineddata`, unmodified, from [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast): Apache License 2.0.
- Fonts, self-hosted through Fontsource: [Martel](https://fonts.google.com/specimen/Martel) by Dan Reynolds and [Mukta](https://fonts.google.com/specimen/Mukta) by Ek Type, both SIL Open Font License 1.1.
- React, React Router and Vite: MIT.
- AI tool used to build this project: Claude Code (Anthropic).

## What is kept on the device

One entry in the browser's `localStorage`, key `praapya.claim.v3`, written by `web/src/lib/store.ts` (`tests/stored-data.test.ts` holds this list to what is really written). It is kept 7 days after the last change; **a claim being followed** (the customer-care letter was marked sent, and it is not a sample) is kept **60 days** after the last change, because its steps are 15 days apart. "Clear my data" removes it at any time.

| Field | What it holds |
|---|---|
| `form` | `event`, `airline`, `flightNumber`, `from`, `to`, `dep`, `arr`, `told`, `reason` (the words the airline gave), `contact`, `fare` (only if typed), `delayed`, `checkedIn`, `domestic`, `oversold`, `alt`, `altAt`: the confirm form |
| `sources` | for each form field, whether it came from the message or was typed |
| `ladder` | `sent`: the date each letter was marked sent. `caseId`: the Case ID, only if typed (the airline's complaint reference, not a booking reference). `reply`: the date and the outcome word (`paid`, `refused` or `more_info`), not the reply's text |
| `serverClaimId` | the random 22-character key of the follow-up record on AWS (empty if none) |
| `sample` | which sample was used, or null |
| `parsed` | only `looksLikeFlightMessage` (true or false): nothing read from the message is in it |
| `savedAt` | when it was last changed |

**There is no name, phone number, email address or PNR in it.** No field is for them; the name typed for a letter is held in memory while the page is open and is not written (it was, before 19 Dec 2026; entries written then are cleaned on load); and the free-text fields that are kept (`reason`, `flightNumber`, `fare`, `caseId`) are emptied when they hold something that looks like an email address or a phone number. A booking reference has no fixed shape, so it cannot be detected by pattern: nothing in the page asks for one, the message parser does not read one, and the pasted message itself is never stored. If a passenger types a PNR into the Case ID or the reason box, it would be kept.

Also kept: the language choice (`praapya.lang`, until cleared) and, for the visit only (`sessionStorage`), whether the opening animation has played.

## Hosted site

The hosted app is built by Amplify from `amplify.yml`. `design/hosted-checklist.md` is the checklist for setting the four ladder variables in the Amplify console and checking the whole ladder end to end, with no address or key in it.

- **Site address, one value:** `PRAAPYA_SITE_ORIGIN` (default `https://praapya.amplify.app`, `web/site-origin.ts`) becomes the absolute `og:image`, `twitter:image`, `og:url` and canonical link at build time, a separate canonical for each route's copy. The backend reads the same variable when it is deployed and adds that origin to its CORS list; the default CORS list is the dev origins plus `https://praapya.amplify.app` and nothing else (`tests/cors-origins.test.ts`).
- **Weather on the hosted build** (see Weather evidence below): off, with a plain "not available in the hosted version" line and no failure message, unless `VITE_METAR_URL` is set to the backend's `MetarEndpoint`. The function (`backend/metar.ts`) takes one airport from the closed list in `data/iata.json`, answers GET only with a 6-second timeout, passes on only an airport code, an hour count and a date, returns four fields a report, and has a role that can only write its own log. Its reserved-concurrency cap is off in this account (AWS keeps the account's last 10 unreserved; set `PRAAPYA_METAR_RESERVED` once the quota is raised). It is evidence only: `tests/metar-lambda.test.ts` shows nothing that decides an amount imports it.

## Weather evidence

When the reason the airline gave is weather or fog (the engine matched "weather", "fog" or "meteorological conditions", in English, Hindi or Hinglish), the result shows the departure airport's raw METAR nearest the scheduled departure, its issue time, the visibility in metres read from that raw string and the present-weather groups in words, each as a labelled fact, **credited to aviationweather.gov (NOAA/NWS)**. It is evidence only: the module that fetches it (`web/src/lib/weather.ts`) is not imported by the rules engine, the result view, the counter card or any letter, and tests keep it that way.

- Source: NOAA Aviation Weather Center (aviationweather.gov). It sends no CORS header, so the page asks this app's own `/api/metar`, which `web/metar-proxy.ts` forwards: only a four-letter airport code, an hour count and an optional date reach the service, and nothing about the passenger. It runs wherever the Vite dev server runs (dev and the Docker container). **The hosted build has no such route** (a static host cannot serve it), so there the weather block says "The weather lookup is not available in the hosted version" and makes no request, and the privacy screen leaves the lookup out as well, unless the small weather function in the backend stack (`backend/metar.ts`) is deployed and its address set as `VITE_METAR_URL`.
- Airport codes: the `icao` fields in `data/iata.json`. Each was checked against the station name the service returns for it. Pune and Jodhpur have no report there, so they have no code and show no weather.
- A flight that has not left shows the latest report and says so. A flight that has left shows the report nearest its scheduled departure, before or after (the earlier when two are equally near). The service keeps 30 days; older flights say so.

## Docker

An isolated environment with Node 24 and every dependency installed from the lockfiles, independent of what is on your machine:

```sh
docker compose up --build                              # the app at http://localhost:5180, with live reload
docker compose --profile test run --rm --build test    # the tests, on Linux
docker compose down                                    # stop the app
```

(`npm run docker:up` and `npm run docker:test` do the first two.) The app is on port 5180 because 5173 is often taken by other Vite projects; set `WEB_PORT` to change it. The container keeps its own `node_modules`, so the Windows ones are never used inside it. After changing a lockfile, run `docker compose up --build -V` so the container's dependencies are renewed.

## Field test

`fieldtest/` runs real airline messages through the same parser, engine, letter and checker and logs what it got wrong. See `fieldtest/README.md`. Run it with `npm run fieldtest`. Messages must have names, phone numbers, emails and PNRs removed first: this repository is public.

## Tests

```sh
npm install
npm test
```

The web app has its own `node_modules`, which a plain `npm install` at the root does not fill. The test run installs it first when it is missing (`scripts/ensure-web-deps.mjs`, run by Vitest’s `globalSetup`), because `tests/spa-routes.test.ts` builds the app.

On Windows, run the tests from a terminal whose path starts with an uppercase drive letter (`D:\...`). With a lowercase `d:\...` Vitest fails with "failed to find the current suite".

## Design audit

```sh
npm run audit             # builds the app and checks the rendered screens; exits 1 on any finding
npm run audit -- --screenshots docs/screens   # also saves pictures of the start, confirm, result, counter card and How it decides screens (docs/ is git-ignored)
npm run audit:self-test   # puts one violation of every rule into a page and checks the audit reports it
```

It opens the built app in a headless Chromium (Chrome, Edge, Brave or Chromium must be installed; set `CHROME_PATH` for another) at 360 and 1280 px, in English and Hindi. It checks touch targets, sideways scroll, text contrast, the palette rules, shadows, corner radii, and the board and tile rules. The full list, and what it does not check, is at the top of `scripts/design-audit.mjs`.

# Raasta

What you're owed when your flight doesn't fly, and a claim that goes out the moment you say so. Built for Winter Hacks 2026 (17 to 20 December).

Raasta checks Indian airline rules. It isn't legal advice.

## Rules file

`data/car-m-iv.json` holds the DGCA rules the engine uses: the exact clause text of CAR Section 3, Series M, Part IV (Rev. 4, 25 January 2023) with its source URL and the date checked, plus Raasta's structured reading of those clauses. Every clause carries `verified`, which is `false` until the owner has checked it against the PDF.

The clause text is generated, not typed. To rerun it, work in a scratch folder outside the repo (the PDF is untrusted input) and pass paths as arguments:

```sh
curl -L -o car.pdf "https://www.dgca.gov.in/digigov-portal/Upload?flag=iframeAttachView&attachId=we1PSlOuQhYdHcwKKrm7ew%3D%3D"
pdftotext -enc UTF-8 -layout car.pdf car-layout.txt
pdftotext -enc UTF-8 -raw car.pdf car-raw.txt
node scripts/build-car-json.mjs car-layout.txt car-raw.txt car.pdf data/car-m-iv.json
```

`pdftotext` comes from poppler. The script cross-checks the two extractions and marks any clause where they disagree `needs_manual_check`. A clause keeps `verified: true` on a rerun only if its text is unchanged. The structured `rules` and `cause_phrases` sections come from `scripts/car-extras.mjs`; edit them there, not in the JSON. Check the new file against the PDF again if the DGCA publishes a newer revision.

## Tests

```sh
npm install
npm test
```

On Windows, run the tests from a terminal whose path starts with an uppercase drive letter (`D:\...`). With a lowercase `d:\...` Vitest fails with "failed to find the current suite".

// Lists every CAR clause the app names in its code or its wording, with whether the owner has verified it.
// `npm run clauses` prints the table. It reads the source rather than a hand-kept list, so a clause the app
// starts to cite appears here without anyone remembering to add it.

import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const ID = String.raw`\d+\.\d+(?:\.\d+)?`;
// a clause id in quotes in code, or "CAR 3.4.2" / "para 3.4.2" / "paras 3.3.1, 3.3.2" in wording
const QUOTED = new RegExp(String.raw`["'\`](${ID})["'\`]`, "g");
const WORDED = new RegExp(String.raw`\b(?:CAR|paras?)\s+(${ID}(?:\s*(?:,|and|&)\s*${ID})*)`, "g");

const SOURCES = ["rules", "checker", "web/src/lib", "web/src/screens", "web/src/ui", "web/src/strings", "scripts/car-extras.mjs"];

function files(p) {
  const full = join(root, p);
  try {
    return readdirSync(full, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(join(p, d.name)) : /\.(ts|tsx|mjs)$/.test(d.name) ? [join(p, d.name)] : []));
  } catch {
    return [p];
  }
}

export function clausesInUse(rootDir = root) {
  const car = JSON.parse(readFileSync(join(rootDir, "data/car-m-iv.json"), "utf8"));
  const used = new Map();
  for (const f of SOURCES.flatMap(files)) {
    const text = readFileSync(join(rootDir, f), "utf8");
    const ids = new Set();
    for (const m of text.matchAll(QUOTED)) ids.add(m[1]);
    for (const m of text.matchAll(WORDED)) for (const id of m[1].match(new RegExp(ID, "g"))) ids.add(id);
    for (const id of ids) if (car.clauses[id]) used.set(id, [...(used.get(id) ?? []), f.replaceAll("\\", "/")]);
  }
  const num = (id) => id.split(".").map(Number);
  return [...used.entries()]
    .sort(([a], [b]) => {
      const x = num(a), y = num(b);
      for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1);
      return 0;
    })
    .map(([id, where]) => ({ id, verified: car.clauses[id].verified === true, needsManualCheck: car.clauses[id].needs_manual_check === true, usedIn: where }));
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === "") {
  const rows = clausesInUse();
  for (const r of rows) {
    const state = r.verified ? "verified  " : r.needsManualCheck ? "UNVERIFIED, extraction needs a manual check" : "unverified ";
    console.log(`${r.id.padEnd(7)} ${state}  ${r.usedIn.join(", ")}`);
  }
  const done = rows.filter((r) => r.verified).length;
  console.log(`\n${done} of ${rows.length} clauses the app uses are verified.`);
}

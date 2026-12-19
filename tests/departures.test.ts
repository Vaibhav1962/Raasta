// The departures board and the pass say only what the engine said. For every sample: the row's flight,
// route, time and status word, the pass amount, and "nothing owed" all equal what the engine and the rules
// file produce. The split-flap timing is pure, so it is tested here too.

import { describe, expect, it } from "vitest";
import { type Decision } from "../rules";
import { passTiles } from "../web/src/lib/boardLines";
import { cellsFromForm, departureRows, rowForSample, rowText, statusOf, summarize } from "../web/src/lib/departures";
import { FRAMES, FRAME_MS, STAGGER_MS, flapAt, flipDuration, graphemes, units } from "../web/src/lib/flap";
import { fill, fmtRupees, fmtTime } from "../web/src/lib/format";
import { runSample, sampleList } from "../web/src/lib/samples";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const today = { y: 2026, m: 12, d: 18 };
const langs = [
  { lang: "en", s: en },
  { lang: "hi", s: hi },
] as const;

describe("status words come from the engine's event", () => {
  it("maps each event, and gives nothing for a rejected decision", () => {
    const ok = (event: "cancellation" | "delay" | "denied_boarding") => ({ status: "ok", event }) as unknown as Decision;
    expect(statusOf(ok("cancellation"))).toBe("cancelled");
    expect(statusOf(ok("delay"))).toBe("delayed");
    expect(statusOf(ok("denied_boarding"))).toBe("denied_boarding");
    expect(statusOf({ status: "rejected" } as unknown as Decision)).toBeNull();
  });

  it("has the words for the row's note and the sample label, in both languages", () => {
    for (const { s } of langs) {
      expect(s.board.nothingOwed.length).toBeGreaterThan(0);
      expect(s.board.sampleNote.length).toBeGreaterThan(0);
      expect(s.result.nothing.title.length).toBeGreaterThan(0);
    }
  });

  it("every status has a word in both languages", () => {
    for (const { s } of langs) expect(Object.keys(s.board.status).sort()).toEqual(["cancelled", "delayed", "denied_boarding", "on_time"]);
  });
});

describe("the hero board", () => {
  const rows = departureRows(today);

  it("has five rows with the three statuses, sorted by time, and one row that flips by itself", () => {
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => r.time)).toEqual([...rows.map((r) => r.time)].sort());
    expect(new Set(rows.map((r) => r.status))).toEqual(new Set(["on_time", "delayed"]));
    const auto = rows.filter((r) => r.autoplay);
    expect(auto).toHaveLength(1);
    expect(auto[0]!.status).toBe("on_time"); // it starts ON TIME and the page flips it to CANCELLED
    expect(auto[0]!.sampleIds).toEqual([]); // an invented row, not a sample
    for (const r of rows) expect(r.flight).toMatch(/^(6E|AI) \d{3,4}$/);
  });

  it("gives every sample a row, and the invented rows no sample", () => {
    for (const smp of sampleList()) expect(rowForSample(rows, smp), smp.id).toBeDefined();
    expect(rows.filter((r) => r.sampleIds.length === 0)).toHaveLength(3);
  });
});

describe("for each sample, the row and the pass equal the engine's output", () => {
  for (const smp of sampleList()) {
    for (const { lang, s } of langs) {
      it(`${smp.id} (${lang})`, () => {
        const run = runSample(smp, today);
        expect(run.decision.status).toBe("ok");
        if (run.decision.status !== "ok") return;
        const decision = run.decision;
        const row = rowForSample(departureRows(today), smp)!;

        // The row's cells are the facts the engine was given.
        expect(row.flight).toBe(run.facts.flightNumber);
        expect(row.time).toBe(fmtTime(run.facts.scheduledDeparture ?? ""));
        const cells = cellsFromForm(run.form);
        expect(cells).toMatchObject({ flight: row.flight, from: row.from, to: row.to, time: row.time });

        // The status word is the engine's event, in words, nothing else.
        const status = statusOf(decision)!;
        const expected = { cancellation: "cancelled", delay: "delayed", denied_boarding: "denied_boarding" }[decision.event];
        expect(status).toBe(expected);
        expect(rowText(row, status, s)).toBe([row.flight, fill(s.result.pass.route, { from: row.from, to: row.to }), row.time, s.board.status[status]].join(", "));

        // The pass amount is the engine's amount, formatted, and a conditional one keeps its condition.
        const { view } = summarize(run.form, decision, lang, s);
        const cash = decision.entitlements.find((e) => e.kind === "cash_compensation" && e.amount && (e.status === "owed" || e.status === "conditional"));
        if (cash?.amount) {
          expect(view.passAmount).toBe(fill(cash.amount.upTo ? s.result.pass.upTo : s.result.pass.exact, { amount: fmtRupees(cash.amount.inr) }));
          if (cash.status === "conditional") expect(view.passCondition, "a conditional amount carries its condition").toBeTruthy();
        } else {
          expect(view.passAmount).toBeUndefined();
        }
        // A rupee figure on the pass can only be one the engine produced.
        const figures = (view.passAmount ?? "").match(/₹[\d,]+/g) ?? [];
        const allowed = decision.entitlements.flatMap((e) => (e.amount ? [fmtRupees(e.amount.inr), fmtRupees(e.amount.tableInr)] : []));
        for (const f of figures) expect(allowed).toContain(f);
      });
    }
  }

  it("the pass tiles carry the status word and the amount only; the condition is in full, in words, beneath", () => {
    for (const smp of sampleList()) {
      for (const { lang, s } of langs) {
        const run = runSample(smp, today);
        if (run.decision.status !== "ok") continue;
        const { view } = summarize(run.form, run.decision, lang, s);
        const tiles = passTiles(view, s);
        const cash = run.decision.entitlements.find((e) => e.kind === "cash_compensation");
        // The status word follows the engine's status for what the pass is about.
        if (cash?.amount && cash.status === "conditional") expect(view.passStatus).toBe("conditional");
        if (cash?.amount && cash.status === "owed") expect(view.passStatus).toBe("owed");
        // The word is never just CONDITIONAL: cash on top of a refund reads REFUND +, cash that depends on something reads POSSIBLE.
        const word = view.tone === "owed" && view.passNote && view.passAmount ? s.result.pass.refundPlus : view.passStatus === "conditional" ? s.result.pass.possible : s.result.pass.status[view.passStatus];
        expect(tiles[0]).toBe(word);
        expect(tiles[0]).not.toBe(s.result.pass.status.conditional);
        expect(tiles.slice(1)).toEqual(view.passAmount ? [view.passAmount] : []);
        expect(tiles.length).toBeLessThanOrEqual(2);
        // Nothing of the sentence is on a tile, and a conditional amount has its full condition as text.
        for (const t of tiles) expect(view.passCondition ?? "\u0000").not.toContain(t.length > 6 ? t : "\u0000");
        if (view.passStatus === "conditional") {
          expect(view.passCondition, `${smp.id} conditional pass has its condition`).toBeTruthy();
          expect(view.passCondition!.length).toBeGreaterThan(40);
        }
      }
    }
  });

  it("nothing owed means no amount, nothing open, and the grey state", () => {
    let nothing = 0;
    let owed = 0;
    for (const smp of sampleList()) {
      const run = runSample(smp, today);
      if (run.decision.status !== "ok") continue;
      const { view, steps, nothingOwed } = summarize(run.form, run.decision, "en", en);
      expect(steps.length).toBeLessThanOrEqual(3);
      expect(nothingOwed).toBe(view.tone === "none" && !run.decision.entitlements.some((e) => e.status === "owed" || e.status === "conditional"));
      if (nothingOwed) {
        nothing += 1;
        expect(view.passAmount).toBeUndefined();
        expect(view.tone).toBe("none");
      } else owed += 1;
    }
    expect(nothing).toBeGreaterThan(0);
    expect(owed).toBeGreaterThan(0);
  });
});

describe("split-flap timing", () => {
  const from = graphemes("ON TIME");
  const to = graphemes("CANCELLED");

  it("takes about 1.2 seconds from ON TIME to CANCELLED, staggered per character", () => {
    expect(flipDuration(from, to)).toBe((9 - 1) * STAGGER_MS + (FRAMES - 1) * FRAME_MS);
    expect(flipDuration(from, to)).toBeGreaterThanOrEqual(1100);
    expect(flipDuration(from, to)).toBeLessThanOrEqual(1250);
  });

  it("starts on the old text, ends on the new text, and never changes length", () => {
    const pad = (c: string[], n: number) => [...c, ...Array(n - c.length).fill(" ")].join("");
    expect(flapAt(from, to, 0).join("")).toBe(pad(from, 9));
    expect(flapAt(from, to, flipDuration(from, to)).join("")).toBe(to.join(""));
    for (let t = 0; t <= 1300; t += 40) expect(flapAt(from, to, t)).toHaveLength(9);
  });

  it("starts one position after another, and settles each on its own letter", () => {
    // Position 0 has started by the time position 8 has not.
    const early = flapAt(from, to, STAGGER_MS * 2);
    expect(early[8]).toBe(" ");
    // After a position's own run it shows its final letter, while a later one may still be turning.
    const t = (FRAMES - 1) * FRAME_MS;
    expect(flapAt(from, to, t)[0]).toBe("C");
    expect(flapAt(from, to, t)[8]).not.toBe("D");
  });

  it("a letter that does not change does not move", () => {
    const same = graphemes("SAME");
    for (let t = 0; t <= 800; t += 40) expect(flapAt(same, same, t).join("")).toBe("SAME");
  });

  it("works for Devanagari: each word is one tile and swaps whole, never spelling through letters", () => {
    const a = units("समय पर");
    const b = units("रद्द");
    const allowed = new Set([...a, ...b, " "]);
    for (let t = 0; t <= flipDuration(a, b); t += 20) for (const u of flapAt(a, b, t)) expect(allowed.has(u), u).toBe(true);
    expect(flapAt(a, b, flipDuration(a, b)).join("").trim()).toBe(b.join(""));
  });
});

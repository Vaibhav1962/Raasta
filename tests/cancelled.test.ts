import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import raw from "../data/indigo-cancelled.json";
import { checkSnapshot, listCheckApplies, normFlight, sectorText, snapshot } from "../web/src/lib/cancelled";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const asked = (o: Partial<Parameters<typeof checkSnapshot>[0]> = {}) => checkSnapshot({ flightNumber: "6E 176", dep: "2026-12-14T06:00", event: "cancellation", ...o });

describe("the IndiGo snapshot data", () => {
  it("has 299 rows, and the row_count field says so", () => {
    expect(snapshot.flights).toHaveLength(299);
    expect(raw.row_count).toBe(299);
  });

  it("every row has a unique flight number", () => {
    const numbers = snapshot.flights.map((f) => normFlight(f.flight));
    expect(new Set(numbers).size).toBe(numbers.length);
    const dupes = numbers.filter((n, i) => numbers.indexOf(n) !== i);
    expect(dupes).toEqual([]);
  });

  it("every row is a 6E flight, two three-letter airport codes that differ, on the list date", () => {
    for (const r of snapshot.flights) {
      expect(r.flight, r.flight).toMatch(/^6E \d{2,4}$/);
      expect(r.from, r.flight).toMatch(/^[A-Z]{3}$/);
      expect(r.to, r.flight).toMatch(/^[A-Z]{3}$/);
      expect(r.from, r.flight).not.toBe(r.to);
      expect(r.date, r.flight).toBe("2026-12-14");
    }
  });

  it("is in the order of the list as given, first and last rows included", () => {
    expect(snapshot.flights[0]).toEqual({ flight: "6E 110", from: "PAT", to: "MAA", date: "2026-12-14" });
    expect(snapshot.flights[8]).toEqual({ flight: "6E 207", from: "CCU", to: "IXA", date: "2026-12-14" });
    expect(snapshot.flights.at(-1)).toEqual({ flight: "6E 7925", from: "PXN", to: "CCU", date: "2026-12-14" });
    const nums = snapshot.flights.map((f) => Number(f.flight.slice(3)));
    expect([...nums].sort((a, b) => a - b)).toEqual(nums);
  });

  it("keeps the first ten rows that were given earlier, unchanged", () => {
    const earlier: [string, string][] = [["6E 110", "PAT - MAA"], ["6E 113", "BLR - CJB"], ["6E 119", "RPR - GOI"], ["6E 133", "PNQ - JDH"], ["6E 139", "CCU - RPR"], ["6E 162", "GOI - CCU"], ["6E 176", "DEL - BLR"], ["6E 194", "BLR - GOI"], ["6E 2011", "BOM - CNN"], ["6E 7925", "PXN - CCU"]];
    for (const [f, sector] of earlier) expect(sectorText(snapshot.flights.find((r) => r.flight === f)!), f).toBe(sector);
  });

  it("says what it is: a hand-copied snapshot of one date, complete as copied, fetch time unknown", () => {
    expect(raw._note).toMatch(/NOT live/);
    expect(raw._note).toMatch(/never scrapes/);
    expect(raw._note).toMatch(/14 Dec 2026 only/);
    expect(snapshot.list_date).toBe("2026-12-14");
    expect(snapshot.list_date_text).toBe("14th December 2026");
    expect(snapshot.fetched_at).toBeNull();
    expect(snapshot.copied_no_later_than).toBe("2026-12-17T18:02:00+05:30");
    expect(raw.copied_by_person).toBe(true);
    expect(snapshot.complete).toBe(true);
    expect(raw.columns_on_page).toEqual(["Flight Number", "Sector", "Date"]);
  });

  it("the link is confirmed by the owner, and nothing on the page still says it is not", () => {
    expect(snapshot.source.url_verified).toBe(true);
    expect(snapshot.source.url).toBe("https://www.goindigo.in/information/flight-cancellations.html");
    expect(JSON.stringify(raw)).not.toMatch(/not yet confirmed|has not confirmed/);
    for (const t of [en, hi]) expect(Object.keys(t.evidence.cancelled)).not.toContain("unconfirmed");
    expect(readFileSync("web/src/ui/Evidence.tsx", "utf8")).not.toMatch(/unconfirmed|url_verified/);
  });
});

describe("checking a flight against the snapshot", () => {
  it("finds a listed flight by number and date, however the number is typed", () => {
    for (const n of ["6E 176", "6E176", "6e-176", " 6E  176 "]) expect(asked({ flightNumber: n }).kind, n).toBe("listed");
    expect(normFlight("6e 2011")).toBe("6E2011");
    expect(asked({ flightNumber: "6E 2011" })).toMatchObject({ kind: "listed", row: { from: "BOM", to: "CNN" } });
  });
  it("finds every one of the 299 rows by its own number", () => {
    for (const r of snapshot.flights) expect(asked({ flightNumber: r.flight }).kind, r.flight).toBe("listed");
  });
  it("does not match a number that only starts the same", () => {
    expect(asked({ flightNumber: "6E 17" }).kind).toBe("not_in_snapshot");
    expect(asked({ flightNumber: "6E 1761" }).kind).toBe("not_in_snapshot");
  });
  it("says 'not in the snapshot' with the row count, on the snapshot's date", () => {
    expect(asked({ flightNumber: "6E 999" })).toEqual({ kind: "not_in_snapshot", rows: 299 });
  });
  it("does not check a flight on any other date: the snapshot is one day", () => {
    expect(asked({ dep: "2026-12-18T06:00" })).toEqual({ kind: "other_date", flightDate: "2026-12-18" });
    expect(asked({ dep: "2026-12-13T23:59" }).kind).toBe("other_date");
  });
  it("shows the check only on the list's own date: listed or not in it, never 'other date' or 'not applicable'", () => {
    expect(listCheckApplies(asked({}))).toBe(true); // 14 Dec, on the list
    expect(listCheckApplies(asked({ flightNumber: "6E 999" }))).toBe(true); // 14 Dec, not on the list
    expect(listCheckApplies(asked({ dep: "2026-12-18T06:00" }))).toBe(false); // another day: hidden
    expect(listCheckApplies(asked({ dep: "2026-12-13T23:59" }))).toBe(false);
    expect(listCheckApplies(asked({ flightNumber: "AI 101" }))).toBe(false);
    expect(listCheckApplies(asked({ event: "delay" }))).toBe(false);
  });
  it("the result screen asks listCheckApplies before it shows the check, and an empty Evidence section is not shown", () => {
    const result = readFileSync("web/src/screens/Result.tsx", "utf8");
    expect(result).toMatch(/const showList = listCheckApplies\(listed\)/);
    expect(result).toMatch(/\(fog \|\| showList\) && \(\s*<>\s*<h3 className="evidence__title">\{s\.evidence\.title\}/);
    expect(result).toMatch(/listCheckApplies\(listed\) && \(\s*<>\s*<h4 className="evidence__title">\{s\.evidence\.cancelled\.title\}/);
  });
  it("compares the route only when both airports are known, and says when the sector differs", () => {
    expect(asked({ from: "DEL", to: "BLR" })).toMatchObject({ kind: "listed", routeAgrees: true });
    expect(asked({ from: "DEL", to: "BOM" })).toMatchObject({ kind: "listed", routeAgrees: false });
    expect(asked({ from: "Delhi", to: "" })).toMatchObject({ kind: "listed", routeAgrees: null });
    expect(asked({ flightNumber: "6E 7925", from: "PNQ", to: "CCU" })).toMatchObject({ routeAgrees: false }); // PXN in the list, as given
  });
  it("is silent for other airlines, other events and nonsense", () => {
    expect(asked({ flightNumber: "AI 101" }).kind).toBe("not_applicable");
    expect(asked({ event: "delay" }).kind).toBe("not_applicable");
    expect(asked({ event: "denied_boarding" }).kind).toBe("not_applicable");
    expect(asked({ dep: "" }).kind).toBe("not_applicable");
    expect(asked({ flightNumber: "" }).kind).toBe("not_applicable");
  });
});

describe("snapshot strings", () => {
  it("exist in both languages with the same keys", () => {
    expect(Object.keys(hi.evidence.cancelled).sort()).toEqual(Object.keys(en.evidence.cancelled).sort());
  });
  it("a flight that is not on the list is said to be not on it for that date only, and not to show the flight ran", () => {
    for (const t of [en, hi]) expect(t.evidence.cancelled.notListed, "names the covered date").toContain("{listDate}");
    expect(en.evidence.cancelled.notListed).toMatch(/only covers/);
    expect(en.evidence.cancelled.notListed).toMatch(/does not show the flight ran/);
    expect(hi.evidence.cancelled.notListed).toMatch(/साबित नहीं होता कि उड़ान चली थी/);
    // The "other date" message is gone: that case is hidden, not explained.
    for (const t of [en, hi]) expect(Object.keys(t.evidence.cancelled)).not.toContain("otherDate");
  });
});

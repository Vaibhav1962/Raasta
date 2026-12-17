import { describe, expect, it } from "vitest";
import raw from "../data/indigo-cancelled.json";
import { checkSnapshot, normFlight, snapshot } from "../web/src/lib/cancelled";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const asked = (o: Partial<Parameters<typeof checkSnapshot>[0]> = {}) => checkSnapshot({ flightNumber: "6E 176", dep: "2026-12-14T06:00", event: "cancellation", ...o });

describe("the IndiGo snapshot data", () => {
  it("is exactly the ten rows the owner gave, in order", () => {
    expect(snapshot.flights.map((f) => `${f.flight} | ${f.sector} | ${f.date}`)).toEqual([
      "6E 110 | PAT - MAA | 2026-12-14",
      "6E 113 | BLR - CJB | 2026-12-14",
      "6E 119 | RPR - GOI | 2026-12-14",
      "6E 133 | PNQ - JDH | 2026-12-14",
      "6E 139 | CCU - RPR | 2026-12-14",
      "6E 162 | GOI - CCU | 2026-12-14",
      "6E 176 | DEL - BLR | 2026-12-14",
      "6E 194 | BLR - GOI | 2026-12-14",
      "6E 2011 | BOM - CNN | 2026-12-14",
      "6E 7925 | PXN - CCU | 2026-12-14",
    ]);
  });
  it("says what it is: a hand-copied snapshot with an unrecorded fetch time and an unknown length", () => {
    expect(raw._note).toMatch(/NOT live/);
    expect(raw._note).toMatch(/never scrapes/);
    expect(snapshot.list_date).toBe("2026-12-14");
    expect(snapshot.list_date_text).toBe("14th December 2026");
    expect(snapshot.fetched_at).toBeNull();
    expect(snapshot.complete).toBeNull();
    expect(snapshot.source.url_verified).toBe(false);
  });
});

describe("checking a flight against the snapshot", () => {
  it("finds a listed flight by number and date, however the number is typed", () => {
    for (const n of ["6E 176", "6E176", "6e-176", " 6E  176 "]) expect(asked({ flightNumber: n }).kind, n).toBe("listed");
    expect(normFlight("6e 2011")).toBe("6E2011");
    const r = asked({ flightNumber: "6E 2011" });
    expect(r).toMatchObject({ kind: "listed", row: { sector: "BOM - CNN" } });
  });
  it("does not match a number that only starts the same", () => {
    expect(asked({ flightNumber: "6E 17" }).kind).toBe("not_in_snapshot");
    expect(asked({ flightNumber: "6E 1761" }).kind).toBe("not_in_snapshot");
  });
  it("says 'not in the snapshot' with the row count, on the snapshot's date", () => {
    expect(asked({ flightNumber: "6E 999" })).toEqual({ kind: "not_in_snapshot", rows: 10 });
  });
  it("does not check a flight on any other date: the snapshot is one day", () => {
    expect(asked({ dep: "2026-12-18T06:00" })).toEqual({ kind: "other_date", flightDate: "2026-12-18" });
    expect(asked({ dep: "2026-12-13T23:59" }).kind).toBe("other_date");
  });
  it("compares the route only when both airports are known, and says when the sector differs", () => {
    expect(asked({ from: "DEL", to: "BLR" })).toMatchObject({ kind: "listed", routeAgrees: true });
    expect(asked({ from: "DEL", to: "BOM" })).toMatchObject({ kind: "listed", routeAgrees: false });
    expect(asked({ from: "Delhi", to: "" })).toMatchObject({ kind: "listed", routeAgrees: null });
    expect(asked({ flightNumber: "6E 7925", from: "PNQ", to: "CCU" })).toMatchObject({ routeAgrees: false }); // "PXN" in the list, as given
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
  it("exist in both languages", async () => {
    expect(Object.keys(hi.evidence.cancelled).sort()).toEqual(Object.keys(en.evidence.cancelled).sort());
  });
});

import { describe, expect, it } from "vitest";
import raw from "../data/airlines.json";
import { airlineEntry, airsewa, supportedAirlines } from "../web/src/lib/directory";

describe("airline directory: IndiGo and Air India as supplied by the owner on 2026-12-17, Akasa Air read from its own page on 2026-12-19", () => {
  it("covers IndiGo, Air India and Akasa Air only", () => {
    expect(supportedAirlines()).toEqual(["IndiGo", "Air India", "Akasa Air"]);
    // SpiceJet's site could not be loaded (expired certificate) and Air India Express's pages had no readable text: nothing of theirs was read, so nothing is stored.
    for (const other of ["SpiceJet", "Air India Express", "Vistara", ""]) expect(airlineEntry(other), other).toBeUndefined();
    expect(airlineEntry("  indigo ")?.name).toBe("IndiGo");
  });

  it("IndiGo: the three mailboxes, each with its source and the check date", () => {
    const e = airlineEntry("IndiGo")!;
    expect(e.customer_care).toMatchObject({ kind: "email", email: "customer.experience@goindigo.in", source_url: "https://www.goindigo.in/contact-us.html", checked_date: "2026-12-17" });
    expect(e.nodal_officer).toMatchObject({ email: "NodalOfficer@goindigo.in", checked_date: "2026-12-17" });
    expect(e.appellate_authority).toMatchObject({ email: "AppellateAuthority@goindigo.in", checked_date: "2026-12-17" });
    const notice = "https://app-static-s6web-prod-skyplus6e.goindigo.in/indigo-norse-airlines-notice-to-passengers.html";
    expect(e.nodal_officer.source_url).toBe(notice);
    expect(e.appellate_authority.source_url).toBe(notice);
  });

  it("Air India: step 1 is the portal, with no email address and no guessed portal link", () => {
    const e = airlineEntry("Air India")!;
    expect(e.customer_care.kind).toBe("portal");
    expect(e.customer_care.email).toBeUndefined();
    expect(e.customer_care.portal_url).toBe("https://www.airindia.com/in/en/contact-us/customer-support-portal.html");
    expect(e.customer_care.page_url).toBe("https://airindia.com/in/en/contact-us/grievance-resolution.html");
    expect(e.customer_care.case_id_needed_for).toBe("nodal_officer");
    expect(e.nodal_officer).toMatchObject({ email: "nodalofficer@airindia.com", source_url: "https://airindia.com/in/en/passenger-rights.html" });
    expect(e.appellate_authority).toMatchObject({ email: "appellateauthority@airindia.com", source_url: "https://airindia.com/in/en/passenger-rights.html" });
  });

  it("Akasa Air: the Nodal Officer and Appellate Authority mailboxes quoted from its contact page, and no customer-care address because the page has none", () => {
    const e = airlineEntry("Akasa Air")!;
    expect(e.website).toBe("akasaair.com");
    expect(e.customer_care.kind).toBe("email");
    expect(e.customer_care.email).toBeNull();
    expect(e.customer_care.source_url).toBe("https://www.akasaair.com/contact-us");
    expect(e.nodal_officer).toMatchObject({ email: "nodalofficer@akasaair.com", source_url: "https://www.akasaair.com/contact-us", checked_date: "2026-12-19" });
    expect(e.appellate_authority).toMatchObject({ email: "appellateauthority@akasaair.com", source_url: "https://www.akasaair.com/contact-us", checked_date: "2026-12-19" });
    expect(e.nodal_officer.quote).toContain("nodalofficer@akasaair.com");
    expect(e.appellate_authority.quote).toContain("appellateauthority@akasaair.com");
    // no officer's name from the page is stored
    expect(JSON.stringify(raw.airlines.find((a) => a.name === "Akasa Air"))).not.toMatch(/Deepika|Poojary|Ramita|Vyas|\+91|9606/);
  });

  it("stores no officer names: only role mailboxes and a source for every value", () => {
    const text = JSON.stringify(raw.airlines);
    for (const email of text.match(/[\w.]+@[\w.]+/g) ?? []) {
      expect(email.split("@")[0]!.toLowerCase(), email).toMatch(/^(customer\.experience|nodalofficer|appellateauthority)$/);
    }
    for (const a of raw.airlines) {
      for (const part of [a.customer_care, a.nodal_officer, a.appellate_authority]) {
        expect(part.source_url).toMatch(/^https:\/\//);
        expect(part.checked_date).toBe(a.name === "Akasa Air" ? "2026-12-19" : "2026-12-17");
      }
    }
  });

  it("records that the owner supplied the IndiGo and Air India values and Claude did not re-check them, and where Akasa Air's came from", () => {
    expect(raw.supplied_by).toMatch(/owner/i);
    expect(raw.supplied_by).toMatch(/not re-checked|has not re-checked/i);
    expect(raw.supplied_by).toMatch(/Akasa Air: read from akasaair\.com on 2026-12-19/);
    expect(raw._note).toMatch(/SpiceJet and Air India Express are not in it/);
  });

  it("AirSewa: the owner's address, with both sources and the check date", () => {
    expect(airsewa.url).toBe("https://airsewa.gov.in/#/home");
    expect(airsewa.verified).toBe(true);
    expect(airsewa.checked_date).toBe("2026-12-17");
    expect(airsewa.source_urls).toEqual(["https://airindia.com/in/en/contact-us/grievance-resolution.html", "http://www.civilaviation.gov.in/airsewa"]);
    expect(raw.airsewa.note).toMatch(/Supplied by the owner/);
  });
});

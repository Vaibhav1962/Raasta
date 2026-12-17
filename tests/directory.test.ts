import { describe, expect, it } from "vitest";
import raw from "../data/airlines.json";
import { airlineEntry, airsewa, supportedAirlines } from "../web/src/lib/directory";

describe("airline directory, as supplied by the owner on 2026-12-17", () => {
  it("supports IndiGo and Air India only", () => {
    expect(supportedAirlines()).toEqual(["IndiGo", "Air India"]);
    for (const other of ["SpiceJet", "Akasa Air", "Air India Express", "Vistara", ""]) expect(airlineEntry(other), other).toBeUndefined();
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

  it("stores no officer names: only role mailboxes and a source for every value", () => {
    const text = JSON.stringify(raw.airlines);
    for (const email of text.match(/[\w.]+@[\w.]+/g) ?? []) {
      expect(email.split("@")[0]!.toLowerCase(), email).toMatch(/^(customer\.experience|nodalofficer|appellateauthority)$/);
    }
    for (const a of raw.airlines) {
      for (const part of [a.customer_care, a.nodal_officer, a.appellate_authority]) {
        expect(part.source_url).toMatch(/^https:\/\//);
        expect(part.checked_date).toBe("2026-12-17");
      }
    }
  });

  it("records that the owner supplied the values and Claude did not re-check them", () => {
    expect(raw.supplied_by).toMatch(/owner/i);
    expect(raw.supplied_by).toMatch(/not re-checked/i);
  });

  it("AirSewa: the owner's address, with both sources and the check date", () => {
    expect(airsewa.url).toBe("https://airsewa.gov.in/#/home");
    expect(airsewa.verified).toBe(true);
    expect(airsewa.checked_date).toBe("2026-12-17");
    expect(airsewa.source_urls).toEqual(["https://airindia.com/in/en/contact-us/grievance-resolution.html", "http://www.civilaviation.gov.in/airsewa"]);
    expect(raw.airsewa.note).toMatch(/Supplied by the owner/);
  });
});

import data from "../../../data/airlines.json";

export interface Source {
  source_url: string;
  checked_date: string;
}
export interface Mailbox extends Source {
  email: string;
  /** The page's own words around the address, kept so the value can be checked against the source. */
  quote?: string;
}
export interface CustomerCare extends Source {
  kind: "email" | "portal";
  /** null when the airline's own page prints no customer-care email address (Akasa Air): the letter then says there is no address on file. */
  email?: string | null;
  portal_url?: string | null;
  page_url?: string;
  case_id_needed_for?: string;
}
export interface AirlineEntry {
  name: string;
  website: string | null;
  customer_care: CustomerCare;
  nodal_officer: Mailbox;
  appellate_authority: Mailbox;
}
export interface AirSewa {
  url: string;
  source_urls: string[];
  checked_date: string;
  verified: boolean;
}

const file = data as unknown as { airlines: AirlineEntry[]; airsewa: AirSewa };

/** The directory entry for an airline in data/airlines.json (IndiGo, Air India, Akasa Air), or undefined for any other airline. */
export function airlineEntry(name: string): AirlineEntry | undefined {
  const n = name.trim().toLowerCase();
  return file.airlines.find((a) => a.name.toLowerCase() === n);
}

export const airsewa: AirSewa = file.airsewa;
export const supportedAirlines = (): string[] => file.airlines.map((a) => a.name);

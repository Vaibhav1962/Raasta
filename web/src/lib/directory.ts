import data from "../../../data/airlines.json";

export interface Source {
  source_url: string;
  checked_date: string;
}
export interface Mailbox extends Source {
  email: string;
}
export interface CustomerCare extends Source {
  kind: "email" | "portal";
  email?: string;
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

/** The directory entry for a supported airline (IndiGo, Air India), or undefined for any other airline. */
export function airlineEntry(name: string): AirlineEntry | undefined {
  const n = name.trim().toLowerCase();
  return file.airlines.find((a) => a.name.toLowerCase() === n);
}

export const airsewa: AirSewa = file.airsewa;
export const supportedAirlines = (): string[] => file.airlines.map((a) => a.name);

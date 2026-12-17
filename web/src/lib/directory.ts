import data from "../../../data/airlines.json";

export interface AirlineEntry {
  name: string;
  website: string | null;
  customer_care_email: string | null;
  nodal_officer: string | null;
  appellate_authority: string | null;
  source_page: string | null;
  checked_date: string | null;
}

const airlines = (data as unknown as { airlines: AirlineEntry[] }).airlines;

/** The directory entry for an airline by name, or undefined when it is not listed. */
export function airlineEntry(name: string): AirlineEntry | undefined {
  const n = name.trim().toLowerCase();
  return airlines.find((a) => a.name.toLowerCase() === n);
}

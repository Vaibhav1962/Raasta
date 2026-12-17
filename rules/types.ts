// Types for the rules engine. No AWS or adapter imports in this folder.

export type EventType = "cancellation" | "delay" | "denied_boarding";

/** Facts confirmed by the passenger. Date-times are ISO 8601 with an explicit offset, e.g. 2026-12-18T06:00:00+05:30. */
export interface Facts {
  event: EventType;
  airline: string;
  flightNumber: string;
  scheduledDeparture?: string;
  scheduledArrival?: string;
  /** When the passenger was told (cancellation). */
  toldAt?: string;
  /** The reason as the airline wrote it. Optional: a missing reason is "unclear". */
  reason?: string | null;
  /** Gave the airline an email or phone number at booking (cancellation). */
  contactGiven?: boolean;
  /** Optional booked one-way basic fare plus airline fuel charge, in INR. */
  baseFarePlusFuelInr?: number | null;
  /** Delay: expected or actual departure. */
  delayedDeparture?: string;
  /** Delay: checked in on time (3.4.1). Left open as a condition when not given. */
  checkedInOnTime?: boolean;
  /** Delay: domestic flight (3.4.2). Needed when the delay is over 6 hours. */
  domestic?: boolean;
  /** Denied boarding: departure of the alternate flight; null when none was taken. */
  alternateDeparture?: string | null;
  /** Denied boarding: denied because the flight was oversold (3.2.1). Left open as a condition when not given. */
  deniedDueToOverbooking?: boolean;
}

export type CauseClass = "outside_control" | "airline_caused" | "unclear";

export interface ClauseRef {
  id: string;
  section: string | null;
  text: string;
  sourceUrl: string;
  checkedDate: string;
  verified: boolean;
  needsManualCheck: boolean;
}

export type EntitlementKind =
  | "refund_or_alternate"
  | "cash_compensation"
  | "meals"
  | "hotel"
  | "airport_facilities";

/**
 * owed: nothing left to establish.
 * conditional: owed unless an open condition fails (see `conditions`).
 * not_owed: the rules say no, see `reasons`.
 * not_yet: unlocks later, see `threshold`.
 * not_promised: the CAR does not say it is owed in this situation.
 */
export type EntitlementStatus = "owed" | "conditional" | "not_owed" | "not_yet" | "not_promised";

export interface Amount {
  inr: number;
  /** True when the figure is a ceiling because the fare is unknown. */
  upTo: boolean;
  tableInr: number;
  /** Fare cap applied, when the passenger gave a fare. */
  fareCapInr: number | null;
}

export interface Entitlement {
  kind: EntitlementKind;
  status: EntitlementStatus;
  /** Key of the rule in the rules file. */
  ruleId: string;
  /** Sub-paragraph, e.g. 3.3.2(c). */
  tierId?: string;
  clauses: ClauseRef[];
  /** The facts that triggered it. */
  facts: Record<string, string | number | boolean | null>;
  /** Open conditions, as codes. */
  conditions: string[];
  /** Why it is not owed, not yet owed or not promised, as codes. */
  reasons: string[];
  amount?: Amount;
  withFullRefund?: boolean;
  threshold?: { delayMinutes: number; inclusive: boolean };
}

export interface CauseResult {
  class: CauseClass;
  reasonGiven: boolean;
  /** Outside-control phrases found in the reason. */
  matched: { phrase: string; clauses: string[]; basis: string; mapping: "quoted" | "plain_language" }[];
  /** Known-unclear phrases found in the reason. */
  unclearPhrases: string[];
  /** Outside-control and airline-side phrases together. */
  mixed: boolean;
}

export interface Derived {
  noticeMinutes?: number;
  effectiveNoticeMinutes?: number;
  toldAfterDeparture?: boolean;
  informedPer331?: boolean;
  blockMinutes?: number;
  delayMinutes?: number;
  departureLocalMinutes?: number;
  departsInNightWindow?: boolean;
  alternateOffsetMinutes?: number | null;
  cause: CauseResult;
}

export interface Outcome {
  status: "ok";
  rulesVersion: string;
  event: EventType;
  derived: Derived;
  entitlements: Entitlement[];
}

export interface Rejection {
  status: "rejected";
  rulesVersion: string;
  /** Required fields that are missing, by name. */
  missing: string[];
  /** Fields that are present but unusable. */
  invalid: { field: string; reason: string }[];
}

export type Decision = Outcome | Rejection;

// ---- the rules file -------------------------------------------------------

export interface RulesClause {
  paragraph: string;
  section: string | null;
  text: string;
  source_url: string;
  checked_date: string;
  verified: boolean;
  needs_manual_check?: boolean;
  extraction_notes?: string[];
}

export interface CausePhraseEntry {
  phrase: string;
  clauses: string[];
  basis: string;
  mapping: "quoted" | "plain_language";
}

export interface RulesFile {
  _meta: { rules_version: string; verified: boolean; [k: string]: unknown };
  cause_phrases: {
    outside_control: CausePhraseEntry[];
    airline_caused: CausePhraseEntry[];
    known_unclear: { phrase: string; conflicts_with_outside_control: boolean; note: string }[];
  };
  rules: {
    "cancel.notice": { informed_at_least_minutes: number; informed_up_to_minutes: number };
    "cancel.cash": {
      tiers: {
        id: string;
        block_minutes_up_to_and_including?: number;
        block_minutes_over?: number;
        amount_inr: number;
      }[];
      paid_with_full_refund: boolean;
    };
    "delay.meals": {
      requires_checked_in_on_time: boolean;
      bands: {
        block_minutes_over?: number;
        block_minutes_up_to_and_including?: number;
        delay_minutes_at_least: number;
      }[];
    };
    "delay.alternate_or_refund": { domestic_only: boolean; delay_minutes_over: number };
    "delay.hotel": {
      delay_minutes_over: number;
      night_departure_window: { from: string; to: string; inclusive: boolean };
      night_delay_minutes_over: number;
    };
    "denied.no_liability": { alternate_departs_within_minutes: number };
    "denied.tiers": {
      tiers: {
        id: string;
        alternate_departs_within_minutes?: number;
        alternate_departs_after_minutes?: number;
        no_alternate?: boolean;
        percent_of_fare_plus_fuel: number;
        max_inr: number;
        with_full_refund: boolean;
      }[];
    };
    [ruleId: string]: { clauses?: string[]; [k: string]: unknown };
  };
  clauses: Record<string, RulesClause>;
}

import { classifyCause } from "./cause";
import { clockToMinutes, minutesBetween, parseDateTime, type Parsed } from "./time";
import type {
  Amount,
  CauseResult,
  ClauseRef,
  Decision,
  Derived,
  Entitlement,
  EventType,
  Facts,
  Rejection,
  RulesFile,
} from "./types";

const EVENTS: EventType[] = ["cancellation", "delay", "denied_boarding"];

function ref(rules: RulesFile, id: string): ClauseRef {
  const c = rules.clauses[id];
  if (!c) throw new Error(`rules file has no clause ${id}`);
  return {
    id,
    section: c.section,
    text: c.text,
    sourceUrl: c.source_url,
    checkedDate: c.checked_date,
    verified: c.verified,
    needsManualCheck: c.needs_manual_check === true,
  };
}

function refs(rules: RulesFile, ids: string[]): ClauseRef[] {
  return [...new Set(ids)].map((id) => ref(rules, id));
}

const present = (v: unknown) => v !== undefined && v !== null && !(typeof v === "string" && v.trim() === "");

function causeClauses(cause: CauseResult): string[] {
  return [...new Set(cause.matched.flatMap((m) => m.clauses))].sort();
}

/**
 * The only place an entitlement is decided. Confirmed facts in, entitlements out,
 * each with its rule id, the clause text and the facts that triggered it.
 * No model, adapter or network is involved.
 */
export function decide(facts: Facts, rules: RulesFile): Decision {
  const rulesVersion = rules._meta.rules_version;
  const missing: string[] = [];
  const invalid: Rejection["invalid"] = [];
  const reject = (): Rejection => ({ status: "rejected", rulesVersion, missing, invalid });

  // ---- 1. Reject if a required field is missing -----------------------------
  if (!present(facts.event)) {
    missing.push("event");
    return reject();
  }
  if (!EVENTS.includes(facts.event)) {
    invalid.push({ field: "event", reason: "must be cancellation, delay or denied_boarding" });
    return reject();
  }
  const event = facts.event;
  if (!present(facts.airline)) missing.push("airline");
  if (!present(facts.flightNumber)) missing.push("flightNumber");

  // Text must be text and yes/no facts must be true or false. Anything else is refused by name, never guessed at:
  // a number in the reason used to stop the engine with an exception instead of an answer.
  const wrongType = (name: keyof Facts, kind: "string" | "boolean") => {
    const v = facts[name];
    if (v === undefined || v === null) return;
    if (typeof v !== kind) invalid.push({ field: name, reason: kind === "string" ? "must be text" : "must be true or false" });
  };
  for (const name of ["airline", "flightNumber", "reason"] as const) wrongType(name, "string");
  for (const name of ["checkedInOnTime", "domestic", "deniedDueToOverbooking"] as const) wrongType(name, "boolean");

  const dateField = (name: keyof Facts, required: boolean): Parsed | null => {
    const v = facts[name];
    if (!present(v)) {
      if (required) missing.push(name);
      return null;
    }
    const p = parseDateTime(v);
    if (!p) invalid.push({ field: name, reason: "needs a date and time with an offset, like 2026-12-18T06:00:00+05:30" });
    return p;
  };

  const dep = dateField("scheduledDeparture", true);
  const arr = dateField("scheduledArrival", event !== "denied_boarding");
  const told = event === "cancellation" ? dateField("toldAt", true) : null;
  const delayed = event === "delay" ? dateField("delayedDeparture", true) : null;
  let alt: Parsed | null = null;
  if (event === "denied_boarding") {
    if (facts.alternateDeparture === undefined) missing.push("alternateDeparture");
    else if (facts.alternateDeparture !== null) alt = dateField("alternateDeparture", true);
  }
  if (event === "cancellation" && typeof facts.contactGiven !== "boolean") missing.push("contactGiven");

  let fare: number | null = null;
  if (present(facts.baseFarePlusFuelInr)) {
    const f = facts.baseFarePlusFuelInr as number;
    if (typeof f === "number" && Number.isFinite(f) && f > 0) fare = f;
    else invalid.push({ field: "baseFarePlusFuelInr", reason: "must be a positive number of rupees" });
  }

  let blockMinutes: number | undefined;
  if (dep && arr) {
    blockMinutes = minutesBetween(dep, arr);
    if (blockMinutes <= 0) invalid.push({ field: "scheduledArrival", reason: "must be after the scheduled departure" });
  }
  let delayMinutes: number | undefined;
  if (dep && delayed) {
    delayMinutes = minutesBetween(dep, delayed);
    if (delayMinutes <= 0) invalid.push({ field: "delayedDeparture", reason: "must be after the scheduled departure" });
  }
  if (event === "delay" && delayMinutes !== undefined && delayMinutes > rules.rules["delay.alternate_or_refund"].delay_minutes_over) {
    if (typeof facts.domestic !== "boolean") missing.push("domestic");
  }
  if (missing.length || invalid.length) return reject();
  const depP = dep!;

  // ---- 2. Classify the cause from the fixed list ----------------------------
  const cause = classifyCause(facts.reason, rules);
  const derived: Derived = { cause, departureLocalMinutes: depP.localMinutes };
  const base = { reason: present(facts.reason) ? (facts.reason as string) : null, causeClass: cause.class };
  const entitlements: Entitlement[] = [];

  // ---- 3. Apply the event's table -------------------------------------------
  if (event === "cancellation") {
    const nr = rules.rules["cancel.notice"];
    const notice = minutesBetween(told!, depP);
    const effective = Math.max(0, notice);
    const informed = effective >= nr.informed_up_to_minutes;
    derived.noticeMinutes = notice;
    derived.effectiveNoticeMinutes = effective;
    derived.toldAfterDeparture = notice < 0;
    derived.informedPer331 = informed;
    derived.blockMinutes = blockMinutes;
    const noContact = facts.contactGiven === false;
    const common = { ...base, noticeMinutes: effective, blockMinutes: blockMinutes! };

    // Refund or another flight: never removed by 3.3.4, which removes only compensation.
    entitlements.push({
      kind: "refund_or_alternate",
      status: "owed",
      ruleId: "cancel.refund_or_alternate",
      // 3.3.2 is the compensation clause; 3.3.4 removes its compensation when the cause is outside the airline's control.
      clauses: refs(rules, ["3.3.1", ...(informed || cause.class === "outside_control" ? [] : ["3.3.2"]), ...(noContact ? ["3.3.3"] : [])]),
      facts: common,
      conditions: [],
      reasons: [],
    });

    // Cash.
    if (informed) {
      entitlements.push({
        kind: "cash_compensation",
        status: "not_owed",
        ruleId: "cancel.no_cash.informed_in_time",
        clauses: refs(rules, ["3.3.1", "3.3.2"]),
        facts: common,
        conditions: [],
        reasons: ["informed_in_time"],
      });
    } else {
      const reasons: string[] = [];
      const clauseIds: string[] = [];
      let ruleId = "cancel.cash";
      if (cause.class === "outside_control") {
        reasons.push("cause_outside_airline_control");
        clauseIds.push("3.3.4", ...causeClauses(cause));
        ruleId = "cancel.no_cash.outside_control";
      }
      if (noContact) {
        reasons.push("no_contact_information");
        clauseIds.push("3.3.3");
        if (ruleId === "cancel.cash") ruleId = "cancel.no_cash.no_contact";
      }
      if (reasons.length) {
        entitlements.push({
          kind: "cash_compensation",
          status: "not_owed",
          ruleId,
          clauses: refs(rules, clauseIds),
          facts: common,
          conditions: [],
          reasons,
        });
      } else {
        const cash = rules.rules["cancel.cash"];
        const tier = cash.tiers.find((t) =>
          t.block_minutes_up_to_and_including !== undefined
            ? blockMinutes! <= t.block_minutes_up_to_and_including
            : blockMinutes! > (t.block_minutes_over ?? 0),
        )!;
        const amount: Amount = {
          inr: fare !== null ? Math.min(tier.amount_inr, fare) : tier.amount_inr,
          upTo: fare === null,
          tableInr: tier.amount_inr,
          fareCapInr: fare,
        };
        const open = cause.class === "unclear";
        entitlements.push({
          kind: "cash_compensation",
          status: open ? "conditional" : "owed",
          ruleId: "cancel.cash",
          tierId: tier.id,
          clauses: refs(rules, ["3.3.2", ...(open ? ["1.4", "1.5"] : [])]),
          facts: { ...common, ...(fare !== null ? { baseFarePlusFuelInr: fare } : {}) },
          conditions: open ? ["unless_extraordinary_circumstances"] : [],
          reasons: [],
          amount,
          withFullRefund: cash.paid_with_full_refund,
        });
      }
    }

    // Meals while waiting at the airport for the alternate flight.
    if (!informed || noContact) {
      if (cause.class === "outside_control") {
        entitlements.push({
          kind: "airport_facilities",
          status: "not_promised",
          ruleId: "cancel.airport_facilities",
          clauses: refs(rules, ["3.3.4", "3.8.1"]),
          facts: common,
          conditions: [],
          reasons: ["cause_outside_airline_control", "car_silent_on_cancellation_facilities"],
        });
      } else {
        entitlements.push({
          kind: "airport_facilities",
          status: "conditional",
          ruleId: "cancel.airport_facilities",
          clauses: refs(rules, [noContact ? "3.3.3" : "3.3.2", "3.8.1", ...(cause.class === "unclear" ? ["1.4", "1.5"] : [])]),
          facts: common,
          conditions: [
            noContact ? "elects_alternate_flight" : "reported_for_original_flight",
            "waiting_for_alternate_flight",
            ...(cause.class === "unclear" ? ["unless_extraordinary_circumstances"] : []),
          ],
          reasons: [],
        });
      }
    }
  } else if (event === "delay") {
    const delay = delayMinutes!;
    derived.blockMinutes = blockMinutes;
    derived.delayMinutes = delay;
    const common = { ...base, blockMinutes: blockMinutes!, delayMinutes: delay };

    // Meals and refreshments (3.4.1).
    const mealsRule = rules.rules["delay.meals"];
    const band = mealsRule.bands.find(
      (b) =>
        (b.block_minutes_over === undefined || blockMinutes! > b.block_minutes_over) &&
        (b.block_minutes_up_to_and_including === undefined || blockMinutes! <= b.block_minutes_up_to_and_including),
    )!;
    const mealsThreshold = { delayMinutes: band.delay_minutes_at_least, inclusive: true };
    const excused = cause.class === "outside_control";
    const unclear = cause.class === "unclear";
    const checkedIn = facts.checkedInOnTime;
    if (mealsRule.requires_checked_in_on_time && checkedIn === false) {
      entitlements.push({
        kind: "meals", status: "not_owed", ruleId: "delay.meals", clauses: refs(rules, ["3.4.1", "3.8.1"]),
        facts: { ...common, checkedInOnTime: false }, conditions: [], reasons: ["not_checked_in_on_time"], threshold: mealsThreshold,
      });
    } else if (delay < band.delay_minutes_at_least) {
      entitlements.push({
        kind: "meals", status: "not_yet", ruleId: "delay.meals", clauses: refs(rules, ["3.4.1", "3.8.1"]),
        facts: common, conditions: [], reasons: ["delay_below_threshold"], threshold: mealsThreshold,
      });
    } else if (excused) {
      entitlements.push({
        kind: "meals", status: "not_owed", ruleId: "delay.excused",
        clauses: refs(rules, ["3.4.4", ...causeClauses(cause)]), facts: common, conditions: [],
        reasons: ["cause_outside_airline_control"], threshold: mealsThreshold,
      });
    } else {
      const open = [
        ...(checkedIn === undefined ? ["checked_in_on_time"] : []),
        ...(unclear ? ["unless_extraordinary_circumstances"] : []),
      ];
      entitlements.push({
        kind: "meals", status: open.length ? "conditional" : "owed", ruleId: "delay.meals",
        clauses: refs(rules, ["3.4.1", "3.8.1", ...(unclear ? ["3.4.4", "1.4", "1.5"] : [])]),
        facts: common, conditions: open, reasons: [], threshold: mealsThreshold,
      });
    }

    // Another flight within 6 hours, or a full refund (3.4.2). 3.4.4 excuses only Para 3.8.
    const altRule = rules.rules["delay.alternate_or_refund"];
    const altThreshold = { delayMinutes: altRule.delay_minutes_over, inclusive: false };
    if (delay <= altRule.delay_minutes_over) {
      entitlements.push({
        kind: "refund_or_alternate", status: "not_yet", ruleId: "delay.alternate_or_refund", clauses: refs(rules, ["3.4.2"]),
        facts: common, conditions: [], reasons: ["delay_below_threshold"], threshold: altThreshold,
      });
    } else if (altRule.domestic_only && facts.domestic === false) {
      entitlements.push({
        kind: "refund_or_alternate", status: "not_owed", ruleId: "delay.alternate_or_refund", clauses: refs(rules, ["3.4.2"]),
        facts: { ...common, domestic: false }, conditions: [], reasons: ["not_a_domestic_flight"], threshold: altThreshold,
      });
    } else {
      entitlements.push({
        kind: "refund_or_alternate", status: "owed", ruleId: "delay.alternate_or_refund", clauses: refs(rules, ["3.4.2"]),
        facts: { ...common, domestic: true }, conditions: [], reasons: [], threshold: altThreshold,
      });
    }

    // Hotel and transfers (3.4.3 with 3.8.1(b), "when necessary").
    const hotelRule = rules.rules["delay.hotel"];
    const win = hotelRule.night_departure_window;
    const from = clockToMinutes(win.from);
    const to = clockToMinutes(win.to);
    const night = win.inclusive
      ? from <= to ? depP.localMinutes >= from && depP.localMinutes <= to : depP.localMinutes >= from || depP.localMinutes <= to
      : from <= to ? depP.localMinutes >= from && depP.localMinutes < to : depP.localMinutes >= from || depP.localMinutes < to;
    derived.departsInNightWindow = night;
    const hotelOver = night ? hotelRule.night_delay_minutes_over : hotelRule.delay_minutes_over;
    const hotelThreshold = { delayMinutes: hotelOver, inclusive: false };
    const hotelFacts = { ...common, departsBetween2000And0300: night };
    if (delay <= hotelOver) {
      entitlements.push({
        kind: "hotel", status: "not_yet", ruleId: "delay.hotel", clauses: refs(rules, ["3.4.3", "3.8.1"]),
        facts: hotelFacts, conditions: [], reasons: ["delay_below_threshold"], threshold: hotelThreshold,
      });
    } else if (excused) {
      entitlements.push({
        kind: "hotel", status: "not_owed", ruleId: "delay.excused",
        clauses: refs(rules, ["3.4.4", ...causeClauses(cause)]), facts: hotelFacts, conditions: [],
        reasons: ["cause_outside_airline_control"], threshold: hotelThreshold,
      });
    } else {
      entitlements.push({
        kind: "hotel", status: "conditional", ruleId: "delay.hotel",
        clauses: refs(rules, ["3.4.3", "3.8.1", ...(unclear ? ["3.4.4", "1.4", "1.5"] : [])]),
        facts: hotelFacts,
        conditions: ["hotel_when_necessary", ...(unclear ? ["unless_extraordinary_circumstances"] : [])],
        reasons: [], threshold: hotelThreshold,
      });
    }
  } else {
    // Denied boarding (3.2.2).
    const noLiab = rules.rules["denied.no_liability"].alternate_departs_within_minutes;
    const tiers = rules.rules["denied.tiers"].tiers;
    const offset = alt ? minutesBetween(depP, alt) : null;
    derived.alternateOffsetMinutes = offset;
    const common = { ...base, alternateOffsetMinutes: offset };
    const overbooked = facts.deniedDueToOverbooking;

    if (overbooked === false) {
      entitlements.push({
        kind: "cash_compensation", status: "not_owed", ruleId: "denied.tiers", clauses: refs(rules, ["3.2.1", "3.2.2"]),
        facts: { ...common, deniedDueToOverbooking: false }, conditions: [], reasons: ["not_denied_due_to_overbooking"],
      });
    } else if (offset !== null && offset <= noLiab) {
      entitlements.push({
        kind: "cash_compensation", status: "not_owed", ruleId: "denied.no_liability", clauses: refs(rules, ["3.2.2"]),
        facts: common, conditions: [], reasons: ["alternate_within_one_hour"],
      });
    } else {
      const tier = tiers.find((t) =>
        offset === null
          ? t.no_alternate === true
          : t.alternate_departs_within_minutes !== undefined
            ? offset <= t.alternate_departs_within_minutes
            : t.alternate_departs_after_minutes !== undefined && offset > t.alternate_departs_after_minutes,
      )!;
      const pct = (fare ?? 0) * (tier.percent_of_fare_plus_fuel / 100);
      const amount: Amount =
        fare === null
          ? { inr: tier.max_inr, upTo: true, tableInr: tier.max_inr, fareCapInr: null }
          : pct >= tier.max_inr
            ? { inr: tier.max_inr, upTo: false, tableInr: tier.max_inr, fareCapInr: fare }
            : { inr: Math.round(pct), upTo: false, tableInr: tier.max_inr, fareCapInr: fare };
      if (tier.with_full_refund) {
        entitlements.push({
          kind: "refund_or_alternate", status: overbooked === true ? "owed" : "conditional", ruleId: "denied.tiers", tierId: tier.id,
          clauses: refs(rules, ["3.2.2"]), facts: common,
          conditions: overbooked === true ? [] : ["denied_due_to_overbooking"], reasons: [],
        });
      }
      entitlements.push({
        kind: "cash_compensation", status: overbooked === true ? "owed" : "conditional", ruleId: "denied.tiers", tierId: tier.id,
        clauses: refs(rules, ["3.2.2", ...(overbooked === true ? [] : ["3.2.1"])]),
        facts: { ...common, ...(fare !== null ? { baseFarePlusFuelInr: fare } : {}) },
        conditions: overbooked === true ? [] : ["denied_due_to_overbooking"], reasons: [], amount,
        withFullRefund: tier.with_full_refund,
      });
    }
  }

  return { status: "ok", rulesVersion, event, derived, entitlements };
}

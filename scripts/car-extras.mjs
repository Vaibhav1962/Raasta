// Structured rules and cause phrases merged into data/car-m-iv.json.
// These are Praapya's reading of the clauses, not DGCA text. Every figure must also
// appear in the clause it cites (tests/rules-file.test.ts checks that).

const q = (phrase, clauses, basis) => ({ phrase, clauses, basis, mapping: "quoted" });
const plain = (phrase, clauses, basis) => ({ phrase, clauses, basis, mapping: "plain_language" });

export const cause_phrases = {
  _note:
    "Only reasons the CAR itself names (paragraphs 1.4 and 1.5) go in outside_control. 'quoted' means the phrase is the CAR's own wording; 'plain_language' means a common word for something the CAR names, and is for the owner to approve or remove. Anything not listed here is unclear, which shows cash as conditional and never as no compensation. Phrases are matched as whole words, case-insensitively, with an optional plural s.",
  outside_control: [
    q("air traffic control", ["1.5"], "Air Traffic Control"),
    q("air traffic management", ["1.5"], "air traffic management decision"),
    q("atc", ["1.5"], "(ATC)"),
    q("meteorological conditions", ["1.5"], "meteorological conditions"),
    q("security risk", ["1.5"], "security risks"),
    q("political instability", ["1.4"], "political instability"),
    q("natural disaster", ["1.4"], "natural disaster"),
    q("civil war", ["1.4"], "civil war"),
    q("insurrection", ["1.4"], "insurrection"),
    q("riot", ["1.4"], "riot"),
    q("flood", ["1.4"], "flood"),
    q("explosion", ["1.4"], "explosion"),
    q("government regulation", ["1.4"], "government regulation"),
    q("government order", ["1.4"], "government regulation or order"),
    q("labour dispute", ["1.4"], "labour disputes"),
    q("force majeure", ["1.4"], "force majeure"),
    q("extraordinary circumstance", ["1.4", "1.5"], "extraordinary circumstance"),
    plain("weather", ["1.5"], "meteorological conditions"),
    plain("fog", ["1.5"], "meteorological conditions"),
  ],
  airline_caused: [],
  airline_caused_note:
    "Deliberately empty. The CAR has no list of airline-caused reasons, so no phrase is classed as airline-caused from memory. Add one only on the owner's decision.",
  known_unclear: [
    { phrase: "operational reasons", conflicts_with_outside_control: true, note: "The CAR does not say whether this is within the airline's control." },
    { phrase: "operational", conflicts_with_outside_control: true, note: "As above." },
    { phrase: "technical reasons", conflicts_with_outside_control: true, note: "The CAR does not classify technical problems." },
    { phrase: "technical snag", conflicts_with_outside_control: true, note: "As above." },
    { phrase: "technical", conflicts_with_outside_control: true, note: "As above." },
    { phrase: "crew unavailability", conflicts_with_outside_control: true, note: "1.4 names strikes and labour disputes, not crew availability." },
    { phrase: "crew shortage", conflicts_with_outside_control: true, note: "As above." },
    { phrase: "crew", conflicts_with_outside_control: true, note: "As above." },
    { phrase: "aircraft not available", conflicts_with_outside_control: true, note: "The CAR does not classify this." },
    { phrase: "schedule change", conflicts_with_outside_control: true, note: "The CAR does not classify this." },
    { phrase: "commercial reasons", conflicts_with_outside_control: true, note: "The CAR does not classify this." },
    { phrase: "low visibility", conflicts_with_outside_control: false, note: "Visibility is a weather matter but the CAR does not use the words; unclear unless the message also says fog or weather." },
    { phrase: "unrest", conflicts_with_outside_control: false, note: "Near 'political instability' and 'riot' in 1.4 but not the CAR's words." },
    { phrase: "curfew", conflicts_with_outside_control: false, note: "Not in 1.4 or 1.5." },
    { phrase: "disaster", conflicts_with_outside_control: false, note: "1.4 says 'natural disaster'; a bare 'disaster' is not enough." },
    { phrase: "airport congestion", conflicts_with_outside_control: false, note: "Not in 1.4 or 1.5." },
  ],
};

export const rules = {
  _note:
    "Thresholds are in minutes and amounts in INR. Each rule lists the clauses it rests on; 'interpretation' says how Praapya reads them, for the owner to confirm.",
  "cancel.notice": {
    clauses: ["3.3.1", "3.3.2"],
    informed_at_least_minutes: 20160,
    informed_up_to_minutes: 1440,
    interpretation:
      "Told at least two weeks before: informed. Told less than two weeks before and up to 24 hours before (24 hours exactly counts): informed, and the airline must offer an alternate flight or refund. Told less than 24 hours before, or after departure: not informed as per 3.3.1, so 3.3.2 applies. A negative notice is treated as zero.",
  },
  "cancel.refund_or_alternate": {
    clauses: ["3.3.1", "3.3.2", "3.3.3"],
    interpretation:
      "An alternate flight or a refund of the ticket, as acceptable to the passenger. Never excused by 3.3.4, which removes only compensation. How the refund is paid out is governed by Part II, which is not in this file.",
  },
  "cancel.cash": {
    clauses: ["3.3.2"],
    tiers: [
      { id: "3.3.2(a)", block_minutes_up_to_and_including: 60, amount_inr: 5000 },
      { id: "3.3.2(b)", block_minutes_up_to_and_including: 120, amount_inr: 7500 },
      { id: "3.3.2(c)", block_minutes_over: 120, amount_inr: 10000 },
    ],
    cap: "lower_of_tier_amount_and_booked_one_way_basic_fare_plus_airline_fuel_charge",
    paid_with_full_refund: true,
    interpretation:
      "3.3.2 says the airline provides an alternate flight as acceptable to the passenger, or compensation in addition to the full refund. Praapya reports the cash as owed with the full refund, and does not say it is owed on top of an alternate flight.",
  },
  "cancel.no_cash.outside_control": {
    clauses: ["3.3.4", "1.4", "1.5"],
    interpretation: "No compensation when the cancellation is due to extraordinary circumstances (1.4, 1.5).",
  },
  "cancel.no_cash.no_contact": {
    clauses: ["3.3.3"],
    interpretation: "No financial compensation without adequate contact information given at booking or ticketing.",
  },
  "cancel.no_cash.informed_in_time": {
    clauses: ["3.3.1", "3.3.2"],
    interpretation: "3.3.2 compensation applies only to passengers not informed as per 3.3.1.",
  },
  "cancel.airport_facilities": {
    clauses: ["3.3.2", "3.3.3", "3.8.1"],
    interpretation:
      "Meals and refreshments at the airport while waiting for the alternate flight, if the passenger had already reported for the original flight (3.3.2) or elects an alternate flight (3.3.3). Not promised when the cause is outside the airline's control: 3.4.4 excuses facilities for delays, and the CAR does not say the same for cancellations.",
  },
  "delay.meals": {
    clauses: ["3.4.1", "3.8.1"],
    requires_checked_in_on_time: true,
    bands: [
      { block_minutes_up_to_and_including: 150, delay_minutes_at_least: 120 },
      { block_minutes_over: 150, block_minutes_up_to_and_including: 300, delay_minutes_at_least: 180 },
      { block_minutes_over: 300, delay_minutes_at_least: 240 },
    ],
    interpretation:
      "Block times of 2 ½ hours and 5 hours are in the lower band, as the text says 'up to 2 ½ hrs' and 'up to 5 hours'. Band (c) is 'not falling under (a) and (b)'.",
  },
  "delay.alternate_or_refund": {
    clauses: ["3.4.2"],
    domestic_only: true,
    delay_minutes_over: 360,
    alternate_within_minutes: 360,
    interpretation:
      "A domestic delay of more than 6 hours. 3.4.4 excuses only Para 3.8, so this option is not removed by weather or ATC.",
  },
  "delay.hotel": {
    clauses: ["3.4.3", "3.8.1"],
    delay_minutes_over: 1440,
    night_departure_window: { from: "20:00", to: "03:00", inclusive: true },
    night_delay_minutes_over: 360,
    interpretation:
      "3.8.1(b) says hotel accommodation 'when necessary'. The window 'between 2000 and 0300 hrs' is read as including both ends; the CAR does not say.",
  },
  "delay.excused": {
    clauses: ["3.4.4", "1.4", "1.5"],
    excuses: ["delay.meals", "delay.hotel"],
    interpretation: "Para 3.8 facilities are excused for extraordinary circumstances. Written for delays only.",
  },
  "denied.no_liability": {
    clauses: ["3.2.2"],
    alternate_departs_within_minutes: 60,
    interpretation: "No compensation if an alternate flight departs within one hour of the original scheduled departure (exactly one hour counts).",
  },
  "denied.tiers": {
    clauses: ["3.2.2"],
    tiers: [
      { id: "3.2.2(a)", alternate_departs_within_minutes: 1440, percent_of_fare_plus_fuel: 200, max_inr: 10000, with_full_refund: false },
      { id: "3.2.2(b)", alternate_departs_after_minutes: 1440, percent_of_fare_plus_fuel: 400, max_inr: 20000, with_full_refund: false },
      { id: "3.2.2(c)", no_alternate: true, percent_of_fare_plus_fuel: 400, max_inr: 20000, with_full_refund: true },
    ],
    interpretation:
      "Compensation is a percentage of the booked one-way basic fare plus airline fuel charge, up to the maximum. With the fare unknown, Praapya reports 'up to' the maximum. 3.2.2 applies when boarding is denied due to the oversold condition in 3.2.1.",
  },
  "compensation.mode": {
    clauses: ["3.7.1"],
    interpretation: "Compensation under 3.2.2 and 3.3.2 is paid in cash, by bank transfer or, if the passenger signs agreement, as travel vouchers.",
  },
  "redress.ladder": {
    clauses: ["3.9.1", "3.9.2", "3.9.3", "3.10.4", "3.10.5"],
    interpretation:
      "Complain to the airline first (3.9.1), with its nodal officer and appellate authority (3.10.4); the Air Sewa app or portal (3.9.2); then any statutory body or court (3.9.3). The 15-day gaps in the app are Praapya's reminders, not CAR deadlines.",
  },
};

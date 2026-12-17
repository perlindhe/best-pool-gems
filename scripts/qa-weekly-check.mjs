#!/usr/bin/env bun
/** Rules of the weekly data check. Run: bun scripts/qa-weekly-check.mjs */
import { findDuplicates, hotelsToRecalculate, hotelFlags, cardPageFlags, totalsFlags, WEEKLY_MAX_RECALC } from "../src/lib/weekly-check.ts";
import { canDisplayHotel } from "../src/lib/hotel-status.ts";

let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); };
const rev = (o) => ({ id: "a", hotel_id: "h1", source: "google", author: "Ann", external_review_id: null, normalized_text: "the pool was warm and quiet", created_at: "2026-01-01T00:00:00Z", is_duplicate_of: null, ...o });

// Duplicates: same hotel + source + reviewer/ID + text/external ID
check("D1 same author and text is a duplicate of the earliest",
  JSON.stringify(findDuplicates([rev({ id: "b", created_at: "2026-02-01T00:00:00Z", normalized_text: "The pool was warm, and quiet!" }), rev({})])) === JSON.stringify([{ id: "b", originalId: "a" }]));
check("D2 same external review ID is a duplicate", findDuplicates([rev({ external_review_id: "x1" }), rev({ id: "b", author: "Other", normalized_text: "different", external_review_id: "x1", created_at: "2026-03-01T00:00:00Z" })]).length === 1);
check("D3 other hotel is not a duplicate", findDuplicates([rev({}), rev({ id: "b", hotel_id: "h2" })]).length === 0);
check("D4 other source is not a duplicate", findDuplicates([rev({}), rev({ id: "b", source: "tripadvisor" })]).length === 0);
check("D5 other reviewer with same text is not a duplicate", findDuplicates([rev({}), rev({ id: "b", author: "Bo" })]).length === 0);
check("D6 same reviewer with other text is not a duplicate", findDuplicates([rev({}), rev({ id: "b", normalized_text: "pool too cold in may" })]).length === 0);
check("D7 already marked rows are not reported again", findDuplicates([rev({}), rev({ id: "b", created_at: "2026-02-01T00:00:00Z", is_duplicate_of: "a" })]).length === 0);

// What is recalculated
const stamps = [{ hotel_id: "h1", calculated_at: "2026-12-10T00:00:00Z", score_version: "v" }, { hotel_id: "h2", calculated_at: "2026-12-10T00:00:00Z", score_version: "v" }];
const pick = (o) => hotelsToRecalculate({ hotelIds: ["h1", "h2"], stamps, changes: [], version: "v", ...o });
check("R1 nothing changed, nothing recalculated", pick({}).ids.length === 0);
check("R2 newer evidence recalculates only that hotel", pick({ changes: [{ hotel_id: "h2", at: "2026-12-11T00:00:00Z" }] }).ids.join() === "h2");
check("R3 older evidence does not recalculate", pick({ changes: [{ hotel_id: "h2", at: "2026-12-01T00:00:00Z" }] }).ids.length === 0);
check("R4 hotel without a stored score is recalculated", pick({ hotelIds: ["h1", "h3"] }).ids.join() === "h3");
check("R5 other model version is recalculated", pick({ version: "v2" }).ids.length === 2);
const many = Array.from({ length: WEEKLY_MAX_RECALC + 5 }, (_, i) => `x${i}`);
const capped = hotelsToRecalculate({ hotelIds: many, stamps: [], changes: [], version: "v" });
check("R6 at most the cap per run, the rest deferred", capped.ids.length === WEEKLY_MAX_RECALC && capped.deferred === 5);

// Flags
const hotel = (o = {}) => ({ slug: "hotel-a", name: "Hotel A", pool_score_0_10: 7.5, pool_score_approved: true, pool_score_confidence: "early", shared_pool_count: 1, pool_count: 1, pool_review_count: 2,
  ps_sentiment_points: 30, ps_heating_points: 10, ps_pool_count_points: 5, ps_pool_size_points: null, ps_recognition_points: null, heated_state: "heated", hero_photo_url: "https://x.example/a.jpg", ...o });
const sourced = [{ hotel_id: "h1", pool_name: "Main", fact_status: "verified", source_urls: ["https://hotel-a.example/pool"] }];
const names = (f) => f.map((x) => x.check).join();
check("F1 clean hotel has no flags", hotelFlags(hotel(), sourced).length === 0);
check("F2 pool fact without source is flagged as unverified", (() => { const f = hotelFlags(hotel(), [{ ...sourced[0], source_urls: [] }]); return names(f) === "pool_fact_without_source" && f[0].unverified === true && f[0].severity === "warning"; })());
check("F3 research-pending pool is not flagged for a missing source", hotelFlags(hotel(), [{ ...sourced[0], fact_status: "research_pending", source_urls: [] }]).length === 0);
check("F4 unreasonable pool count is flagged", names(hotelFlags(hotel({ shared_pool_count: 30, pool_count: 30 }), sourced)).includes("unreasonable_pool_count"));
check("F5 conflicting facts are flagged", names(hotelFlags(hotel({ adults_only: true, family_friendly: true }), sourced)).includes("conflicting_labels"));
check("F6 card equal to page gives no flag", cardPageFlags(hotel(), hotel()).length === 0);
check("F7 card and page with different image are flagged", names(cardPageFlags(hotel(), hotel({ hero_photo_url: "https://x.example/b.jpg" }))) === "card_page_mismatch");
check("F8 listed hotel without a page is a broken link", names(cardPageFlags(hotel(), undefined)) === "broken_hotel_link");
check("F9 equal totals give no flag", totalsFlags({ home: 48, rankings: 48, listed: 48, byLevel: 48, byDestination: 48 }).length === 0);
check("F10 start page total differing from ranking is flagged", names(totalsFlags({ home: 47, rankings: 48, listed: 48, byLevel: 48, byDestination: 48 })) === "totals_mismatch");

// Required fields for a public card
const card = (o = {}) => ({ name: "Hotel A", city: "Barcelona", city_slug: "barcelona", country: "Spain", official_url: "https://hotel-a.example", hero_photo_url: "https://x.example/a.jpg",
  why_included: "A long rooftop pool with sea views and plenty of loungers.", shared_pool_count: 1, heated_state: "heated", ...o });
check("G1 complete hotel is shown", canDisplayHotel(card()).canDisplay);
for (const [n, o, field] of [["name", { name: "" }, "name"], ["destination", { city: null, city_slug: null }, "destination"], ["country", { country: " " }, "country"],
  ["image", { hero_photo_url: null }, "heroImage"], ["pool description", { why_included: null }, "poolSummary"], ["shared pool", { shared_pool_count: 0 }, "sharedPool"],
  ["official source", { official_url: null }, "officialSource"]])
  check(`G2 missing ${n} hides the hotel`, canDisplayHotel(card(o)).missingFields.includes(field));
check("G3 placeholder text counts as missing", canDisplayHotel(card({ country: "undefined" })).missingFields.includes("country"));

console.log(`\n${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);

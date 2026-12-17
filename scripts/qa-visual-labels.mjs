#!/usr/bin/env bun
/** Status labels, conflict hiding and card text rules. Run: bun scripts/qa-visual-labels.mjs */
import { isPoolSpecific, summarizeComments } from "/dev-server/src/lib/evidence-score.ts";
import { primaryStatusLabel, conflictingFactKeys, cardFacts, keyFacts, cardPoolSummary, cleanPublicText, CONFIDENCE_LABEL, getHotelDisplayWarnings, poolQualityNextAction, qualityStatus } from "/dev-server/src/lib/hotel-status.ts";

let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}`); };
const base = {
  slug: "x", pool_score_approved: true, shared_pool_count: 1, pool_count: 1, pool_review_count: 12,
  official_url: "https://h.example", secondary_source_url: "https://s.example", last_verified_date: "2026-09-16", indoor: false, outdoor: true,
  ps_sentiment_points: 30, ps_heating_points: 15, ps_pool_count_points: 6, ps_pool_size_points: null, ps_recognition_points: null,
};
const h = (o = {}) => ({ ...base, ...o });

check("limited → Preliminary score", primaryStatusLabel(h({ pool_review_count: 3, ps_heating_points: null, ps_recognition_points: 5 })) === "Preliminary score");
check("pending → Not yet scored", primaryStatusLabel(h({ pool_score_approved: false })) === "Not yet scored");
check("medium → Medium confidence", primaryStatusLabel(h({ ps_pool_size_points: 10 })) === "Medium confidence");
check("1–2 reviews → Early score", primaryStatusLabel(h({ pool_review_count: 2 })) === "Early score" && CONFIDENCE_LABEL.early === "Early score");
check("card and profile label agree", ["high","medium","limited","early"].length === 4 && primaryStatusLabel(h({ pool_review_count: 1 })) === CONFIDENCE_LABEL.early);
check("limited never Fully verified", primaryStatusLabel(h({ pool_review_count: 3 })) !== "Fully verified");
check("public limited label renamed", CONFIDENCE_LABEL.limited === "Preliminary score");
check("heated + not heated → conflict", conflictingFactKeys(h({ heated_state: "not_heated", heated_pool: true })).has("heated"));
check("conflicting heating hidden from facts", !cardFacts(h({ heated_state: "not_heated", heated_pool: true })).some((f) => /heated/i.test(f)));
check("adults-only + family → hidden", !cardFacts(h({ adults_only: true, family_friendly: true })).some((f) => /adults|family/i.test(f)));
check("card facts max 4 in priority order", JSON.stringify(cardFacts(h({ heated_state: "heated", indoor: true, pool_type: "Rooftop infinity", year_round: true, adults_only: true }))) === JSON.stringify(["Heated", "Indoor + outdoor", "1 shared pool", "Rooftop"]));
check("key facts max 6, only known", keyFacts(h()).every((f) => f.value && f.value !== "Not verified"));
check("repeated words removed", cleanPublicText("Sea view view and pool pool,, here") === "Sea view and pool, here");
check("all caps becomes sentence case", !/[A-Z]{4}/.test(cleanPublicText("PRIVATE PLUNGE POOLS AND INDOOR HEATED SPA POOL")));
const long = cardPoolSummary({ why_included: "A calm rooftop pool with sweeping sea views over the old town. ".repeat(4) });
check("card summary ≤140 chars and ends a sentence", long != null && long.length <= 140 && /[.!?]$/.test(long));
const w = (o) => getHotelDisplayWarnings(h(o)).warnings;
check("warn: no images → missing_hero_image", w({}).includes("missing_hero_image"));
check("warn: no summary → missing_pool_summary", w({ hero_photo_url: "https://i.example/a.jpg" }).includes("missing_pool_summary"));
check("warn: pool_count ≠ shared → conflicting_pool_count", w({ pool_count: 3 }).includes("conflicting_pool_count"));
check("warn: heated contradiction → conflicting_heating", w({ heated_state: "not_heated", heated_pool: true }).includes("conflicting_heating"));
check("warn: unapproved → missing_pool_score", w({ pool_score_approved: false }).includes("missing_pool_score"));
const cm = (text, sentiment = "positive", i = 0) => ({ id: String(i), source: "web", sourceUrl: null, author: `a${i}`, publishedAt: null, text, sentiment, isOwnerContent: false, stayGroupKey: null });
check("comment mentioning pool counts", isPoolSpecific("The pool was warm and quiet"));
check("comment without pool terms excluded", !isPoolSpecific("Great service and a lovely breakfast"));
const sc = summarizeComments([cm("The pool was lovely", "positive", 1), cm("Wonderful staff, great rooms", "positive", 2), cm("Rooftop pool too busy", "negative", 3)]);
check("excluded comment affects neither count nor sentiment", sc.relevant === 2 && sc.positive === 1 && sc.negative === 1);
check("Bvlgari-style review without pool terms excluded", !isPoolSpecific("Our stay at Bvlgari Hotel London was truly exceptional — the service was flawless."));
check("zero relevant comments → Not yet scored", primaryStatusLabel(h({ pool_review_count: 0 })) === "Not yet scored");
check("quality: <3 relevant reviews → Add pool-specific reviews", poolQualityNextAction(h({ pool_review_count: 2 }), true) === "Add pool-specific reviews");
check("quality: broken hero → Fix hero image", poolQualityNextAction(h({ pool_review_count: 12 }), false) === "Fix hero image");
check("quality: 3–7 reviews → reach Medium", poolQualityNextAction(h({ pool_review_count: 5 }), true) === "Add reviews to reach Medium confidence");
check("quality: status matches public score", qualityStatus(h({ pool_score_approved: false })) === "Pending");
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

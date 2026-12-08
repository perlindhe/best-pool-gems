#!/usr/bin/env bun
/** Pool Score v3 rules (simplify & stabilise). Run: bun scripts/qa-pool-score-v3.mjs */
import { calculateTotal, summarizeComments, scoreGuestSentiment } from "/dev-server/src/lib/evidence-score.ts";
import {
  calculatePoolScore, isMainRankingHotel, isPreliminaryHotel, canDisplayHotel,
  isMissingValue, cardPoolSummary, poolSummaryIssues,
} from "/dev-server/src/lib/hotel-status.ts";

let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}`); };
const comments = (pos, mixed = 0, neg = 0, neutral = 0) => {
  const out = []; let i = 0;
  for (const [s, n] of [["positive", pos], ["mixed", mixed], ["negative", neg], ["neutral", neutral]])
    for (let k = 0; k < n; k++) { i++; out.push({ text: `${s} pool ${i}`, sentiment: s, author: `a${i}` }); }
  return summarizeComments(out);
};
const hotel = (o = {}) => ({
  pool_score_approved: true, shared_pool_count: 1, pool_review_count: 12,
  ps_sentiment_points: 30, ps_heating_points: 15, ps_pool_count_points: 6, ps_pool_size_points: null, ps_recognition_points: null,
  ...o,
});
const display = (o = {}) => ({
  name: "Hotel A", city: "Barcelona", city_slug: "barcelona", hero_photo_url: "https://x.example/a.jpg",
  why_included: "A long rooftop pool with sea views and plenty of loungers.", shared_pool_count: 1,
  heated_state: "heated", ...o,
});

// 1. Missing factor is not zero
const t1 = calculateTotal({ guestSentimentPoints: 30, heatingPoints: null, poolCountPoints: 10, poolSizePoints: 18, externalRecognitionPoints: null }, { confirmedSharedPools: 1 });
check("1 missing factor excluded from maximum (75 available)", t1.maxAvailable === 75 && t1.scoreOutOfTen === 7.7);
// 2. Confirmed zero counts as zero
const t2 = calculateTotal({ guestSentimentPoints: 30, heatingPoints: 0, poolCountPoints: 10, poolSizePoints: 18, externalRecognitionPoints: null }, { confirmedSharedPools: 1 });
check("2 confirmed 0 heating counts (90 available, 6.4)", t2.maxAvailable === 90 && t2.scoreOutOfTen === 6.4);
// 3. Fewer than 3 factors -> pending
check("3 two factors -> pending", calculatePoolScore(hotel({ ps_heating_points: null })).status === "pending");
// 4. Fewer than 3 comments -> pending
check("4 two comments -> pending", calculatePoolScore(hotel({ pool_review_count: 2 })).score === null);
// 5. Mixed counts 0.5
const b5 = comments(2, 2, 0);
check("5 mixed = 0.5: (2+1+7)/(4+10)*40", Math.abs(scoreGuestSentiment(b5) - (10 / 14) * 40) < 1e-9);
// 6. Neutral ignored
check("6 neutral comments do not change sentiment", scoreGuestSentiment(comments(3, 0, 1, 5)) === scoreGuestSentiment(comments(3, 0, 1, 0)));
// 7. One positive comment creates no score
check("7 single positive comment -> no sentiment", scoreGuestSentiment(comments(1)) === null);
// 8. Same score on every page: same input -> same output
check("8 same hotel, same score", JSON.stringify(calculatePoolScore(hotel())) === JSON.stringify(calculatePoolScore({ ...hotel() })));
// 9. Limited not in main ranking
const limited = hotel({ pool_review_count: 5 });
check("9 limited is preliminary, not main ranking", calculatePoolScore(limited).confidence === "limited" && !isMainRankingHotel(limited) && isPreliminaryHotel(limited));
// 10. Pending gets no ranking place
const pending = hotel({ pool_review_count: 0 });
check("10 pending: no score, no ranking place", calculatePoolScore(pending).score === null && !isMainRankingHotel(pending) && !isPreliminaryHotel(pending));
// 11. No image -> hidden
check("11 hotel without image hidden", canDisplayHotel(display({ hero_photo_url: null })).missingFields.includes("heroImage"));
// 12. Invalid pool summary -> hidden
check("12 'sea view view' is cleaned before display", cardPoolSummary({ why_included: "A pool with a sea view view over the bay." }) === "A pool with a sea view over the bay.");
check("12b short summary hidden", !canDisplayHotel(display({ why_included: "Nice pool." })).canDisplay);
// 13–15. Missing values never shown
check("13 empty / unknown / not verified are missing", ["", "  ", "unknown", "Not verified"].every(isMissingValue));
check("14 empty list is missing (no section heading)", isMissingValue([]));
check("15 null, undefined, N/A are missing", [null, undefined, "N/A"].every(isMissingValue));
// Extra: confidence order and summary trimming
check("5 factors + 5 comments -> limited", calculatePoolScore(hotel({ ps_pool_size_points: 10, ps_recognition_points: 0, pool_review_count: 5 })).confidence === "limited");
check("4 factors + 12 comments -> medium", calculatePoolScore(hotel({ ps_pool_size_points: 10 })).confidence === "medium");
const long = "First sentence about the pool deck and loungers. " + "x".repeat(200) + ".";
check("card summary trims to whole sentences under 180", cardPoolSummary({ why_included: long }) === "First sentence about the pool deck and loungers." && poolSummaryIssues("First sentence about the pool deck and loungers.").length === 0);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

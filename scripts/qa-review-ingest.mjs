#!/usr/bin/env bun
/** Tests for the review-ingest call guards. Run: bun scripts/qa-review-ingest.mjs */
import { budgetCheck, recentlyChecked, isQuotaStatus, MAX_SOURCE_CALLS_PER_MONTH } from "../src/lib/review-ingest.ts";
import { processHotel, newBudget, SourceError } from "../src/server/review-ingest.server.ts";

let fail = 0;
const t = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`); if (!ok) fail++; };
const now = new Date("2026-12-14T03:00:00Z");
const run = (iso, src = 50, ai = 25, status = "completed") => ({ started_at: iso, status, source_calls: src, ai_calls: ai });

t("first run allowed with 25 hotels", JSON.stringify(budgetCheck([], now)) === JSON.stringify({ ok: true, maxHotels: 25 }));
t("run within 6 days is blocked", budgetCheck([run("2026-12-10T03:00:00Z")], now).reason === "too_soon");
t("run after 7 days allowed", budgetCheck([run("2026-12-07T03:00:00Z")], now).ok === true);
t("monthly source cap blocks", budgetCheck([run("2026-12-01T03:00:00Z", MAX_SOURCE_CALLS_PER_MONTH, 10)], now).reason === "monthly_source_cap");
t("monthly AI cap blocks", budgetCheck([run("2026-12-01T03:00:00Z", 10, 100)], now).reason === "monthly_ai_cap");
const near = budgetCheck([run("2026-12-01T03:00:00Z", 230, 10)], now);
t("near cap shrinks hotel count to 10", near.ok && near.maxHotels === 10);
t("last month's calls don't count", budgetCheck([run("2026-11-20T03:00:00Z", 250, 100)], now).ok === true);
t("hotel checked 10 days ago skipped", recentlyChecked("2026-12-04T00:00:00Z", now) === true);
t("hotel checked 30 days ago allowed", recentlyChecked("2026-11-14T00:00:00Z", now) === false);
t("429 and 403 are quota errors", isQuotaStatus(429) && isQuotaStatus(403) && !isQuotaStatus(500));

// 429 from Google blocks Google for the rest of the run; no retry.
let googleCalls = 0;
const deps = {
  fetchReviews: async (s) => { if (s === "google") { googleCalls++; throw new SourceError("google", 429); } return []; },
  classify: async () => [],
  rescore: async () => {},
  now: () => now,
};
const budget = newBudget();
const ids = [{ source: "google", id: "g" }, { source: "tripadvisor", id: "t" }];
await processHotel({ id: "h1", name: "A" }, ids, new Set(), deps, budget);
await processHotel({ id: "h2", name: "B" }, ids, new Set(), deps, budget);
t("google called once then blocked after 429", googleCalls === 1 && budget.blocked.has("google"));
t("source calls counted (1 google + 2 tripadvisor)", budget.sourceCalls === 3);
t("no AI call without pool reviews", budget.aiCalls === 0);

// --- Pool specificity (step 1): one central rule, review text only ---
{
  const { classifyPoolSpecificity, summarizeComments } = await import("../src/lib/evidence-score.ts");
  const { poolContentReason } = await import("../src/lib/review-ingest.ts");
  const capVermell = "Surprised by the negative reviews as we had a wonderful stay. The staff were friendly and attentive. Our room was beautiful, spacious and had a lovely view over the valley.";
  const bvlgariGeneral = "Our stay at Bvlgari Hotel London was truly exceptional. The service was warm, attentive and thoughtful throughout.";
  const bvlgariPool = "The pool is proper length, not a token one, and it was rarely busy.";
  const bvlgariList = "The amenities such as the gym, pool and sauna exceed any hotel offering.";
  t("Cap Vermell general review is not_pool_specific", classifyPoolSpecificity(capVermell) === "not_pool_specific");
  t("Bvlgari general review is not_pool_specific", classifyPoolSpecificity(bvlgariGeneral) === "not_pool_specific");
  t("Bvlgari pool length review is pool_specific", classifyPoolSpecificity(bvlgariPool) === "pool_specific");
  t("Bvlgari amenities list is too_generic", classifyPoolSpecificity(bvlgariList) === "too_generic");
  t("'gym, spa and pool' list is too_generic", classifyPoolSpecificity("The hotel has a gym, spa and pool.") === "too_generic");
  t("'facilities, including the pool and gym, were good' is too_generic", classifyPoolSpecificity("The facilities, including the pool and gym, were good.") === "too_generic");
  t("staff/room/value review is not_pool_specific", classifyPoolSpecificity("The staff were friendly, our room was beautiful and the hotel offered excellent value.") === "not_pool_specific");
  t("description next to the pool word inside a list counts", classifyPoolSpecificity("There is a gym and a huge heated pool.") === "pool_specific");
  t("pool described later in a long review counts", classifyPoolSpecificity(capVermell + " The pool area is beautiful, although it is on the smaller side, with plenty of loungers available.") === "pool_specific");
  t("empty or missing text is not_pool_specific", classifyPoolSpecificity("") === "not_pool_specific" && classifyPoolSpecificity(null) === "not_pool_specific");
  // Only the text argument exists: a hotel name with "pool" in it cannot influence the result.
  t("function takes the review text only", classifyPoolSpecificity.length === 1);
  t("weekly ingest uses the same rule", poolContentReason(bvlgariList) === "too_generic" && poolContentReason(capVermell) === "not_pool_specific" && poolContentReason(bvlgariPool) === null);
  const mk = (text, i) => ({ text, sentiment: "positive", sourceUrl: `https://x.test/${i}`, author: `a${i}`, publishedAt: "2026-06-01" });
  const sum = summarizeComments([capVermell, bvlgariGeneral, bvlgariPool, bvlgariList].map(mk), now);
  t("score counts only the pool_specific review", sum.relevant === 1 && sum.positive === 1);
  // Updated step 1: mandatory regression texts, uncertain and normalisation.
  const C = classifyPoolSpecificity;
  t("Bvlgari 'a proper length' review is pool_specific", C("The pool is a proper length, not a token one, and it was rarely busy.") === "pool_specific");
  t("negative pool experience is pool_specific", C("The pool was overcrowded, the water was cold and there were not enough sunbeds.") === "pool_specific");
  t("mixed pool experience is pool_specific", C("The infinity pool has a beautiful sea view, but the water was too cold.") === "pool_specific");
  t("rooftop views / cold water is pool_specific", C("The rooftop pool has excellent views, but the water was too cold.") === "pool_specific");
  t("crowded pool area is pool_specific", C("The pool area was crowded and it was difficult to find a sunbed.") === "pool_specific");
  t("'facilities, including the pool and gym, were excellent' is too_generic", C("The facilities, including the pool and gym, were excellent.") === "too_generic");
  t("staff/room/value (spec text) is not_pool_specific", C("The staff were friendly and attentive. Our room was beautiful, spacious and offered excellent value.") === "not_pool_specific");
  t("indoor/outdoor pool is pool_specific", C("There is an indoor pool on the lower floor.") === "pool_specific");
  t("pool opening hours are pool_specific", C("The pool is open until 10pm.") === "pool_specific");
  t("children's rules are pool_specific", C("Children are not allowed in the pool after 6pm.") === "pool_specific");
  t("pool mentioned without detail is uncertain", C("The pool!") === "uncertain" && C("We walked past the pool on the way to dinner.") === "uncertain");
  t("uncertain is excluded before any sentiment (no AI call)", poolContentReason("The pool!") === "uncertain");
  t("uncertain review does not count toward the score", summarizeComments([mk("The pool!", 9)], now).relevant === 0);
  t("case, extra spaces and curly quotes give the same result", C("THE   POOL  was “HUGE” and  ‘warm’") === C('the pool was "huge" and \'warm\'') && C("THE   POOL  was “HUGE”") === "pool_specific");
  const original = bvlgariPool.slice();
  classifyPoolSpecificity(bvlgariPool);
  t("review text is left unchanged", bvlgariPool === original);
}

if (fail) { console.error(`${fail} failed`); process.exit(1); }
console.log("All review-ingest guard tests passed");

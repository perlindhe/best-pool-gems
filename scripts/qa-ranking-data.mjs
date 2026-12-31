#!/usr/bin/env bun
import assert from "node:assert/strict";
import { homeRankingData, rankingPageData } from "../src/lib/ranking-data.ts";
import { formatVerifiedDate } from "../src/lib/reviewer.ts";
import { formatScoreDate } from "../src/lib/pool-score-config.ts";

// Canonical input is already scored, gated and tier-ordered. Do not reorder it.
const hotels = Array.from({ length: 9 }, (_, i) => ({
  id: `h${i}`, slug: `hotel-${i}`, name: `Hotel ${i}`, city: i < 5 ? "Crete" : "London",
  city_slug: i < 5 ? "crete" : "london", country: i < 5 ? "Greece" : "UK",
  pool_score_0_10: i === 0 ? 7 : 9, editorial_status: i === 0 ? "draft" : "published",
  heated_state: i === 2 ? "heated" : "unknown", rooftop: false, infinity: i === 3,
  indoor: false, family_friendly: i === 4,
}));
const before = JSON.stringify(hotels);
const home = homeRankingData(hotels);
assert.deepEqual(home.top.map(h => h.id), ["h1", "h2", "h3", "h4", "h5", "h6"]);
assert.equal(home.total, 8);
assert.deepEqual(home.filters, ["Heated pools", "Infinity pools", "Family-friendly"]);
assert.deepEqual(home.cities.map(c => c.count), [5, 4]);
const ranking = rankingPageData(hotels, { city: "crete", limit: 2, offset: 2 });
assert.deepEqual(ranking.hotels.map(h => h.id), ["h2", "h3"]);
assert.equal(ranking.total, 5);
assert.deepEqual(ranking.cities.map(c => c.city_slug), ["crete", "london"]);
assert.equal(ranking.maxScore, 9);
assert.equal(rankingPageData(hotels, { city: "missing" }).total, 0);
assert.equal(rankingPageData(hotels, { offset: 99, limit: 24 }).hotels.length, 0);
assert.deepEqual(homeRankingData([]), { top: [], total: 0, cities: [], filters: [] });
assert.equal(JSON.stringify(hotels), before);
for (const zone of ["UTC", "America/Los_Angeles", "Asia/Bangkok"]) {
  process.env.TZ = zone;
  assert.equal(formatVerifiedDate("2026-09-16T00:00:00Z"), "16 September 2026");
  assert.equal(formatScoreDate("2026-09-16T00:00:00Z"), "16 September 2026");
  assert.equal(formatVerifiedDate("not a date"), null);
}
console.log("PASS: homepage selection, discovery filters, city facets, pagination, order and unchanged scores; dates match in three time zones.");
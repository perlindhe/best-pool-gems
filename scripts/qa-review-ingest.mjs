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

if (fail) { console.error(`${fail} failed`); process.exit(1); }
console.log("All review-ingest guard tests passed");

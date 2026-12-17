#!/usr/bin/env bun
/**
 * One-off: recalculates every hotel's stored Pool Score from the stored evidence
 * with the existing model (saveEvidenceReport). No AI calls, no new reviews fetched.
 * Run: bun scripts/recompute-pool-scores.mjs [--dry-run]
 */
import fs from "fs";
import { createClient } from "@supabase/supabase-js";
import { buildEvidenceReport, saveEvidenceReport } from "../src/server/evidence-score.server.ts";

const dry = process.argv.includes("--dry-run");
const db = createClient(process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const snapshot = async () => {
  const { data, error } = await db.from("pool_scores_evidence")
    .select("hotel_id, score_out_of_ten, confidence_level, approved_by, inputs, hotels(name, slug)").order("hotel_id").limit(1000);
  if (error) throw new Error(error.message);
  return new Map(data.map((e) => [e.hotel_id, { name: e.hotels.name, slug: e.hotels.slug,
    score: e.approved_by ? e.score_out_of_ten : null, level: e.confidence_level, reviews: e.inputs?.comments?.relevant ?? 0 }]));
};
const before = await snapshot();
const errors = [];
const after = new Map();
for (const [id, b] of before) {
  try {
    const r = dry ? await buildEvidenceReport(id) : await saveEvidenceReport(id);
    if (dry) after.set(id, { ...b, score: r.autoEligible || (r.approvedBy && !String(r.approvedBy).startsWith("auto:")) ? r.scoreOutOfTen : null, level: r.confidenceLevel, reviews: r.comments.relevant });
  } catch (e) { errors.push({ hotel: b.name, error: e.message }); }
}
const final = dry ? after : await snapshot();
const rows = [...before].map(([id, b]) => ({ ...b, after: final.get(id) ?? b }));
const scored = (x) => x.score != null;
const report = {
  dryRun: dry, recalculated: rows.length - errors.length, errors,
  scoredBefore: rows.filter(scored).length, scoredAfter: rows.filter((r) => scored(r.after)).length,
  lostScore: rows.filter((r) => scored(r) && !scored(r.after)).map((r) => `${r.name} (${r.score})`),
  gainedScore: rows.filter((r) => !scored(r) && scored(r.after)).map((r) => `${r.name} (${r.after.score})`),
  changedHalfPoint: rows.filter((r) => scored(r) && scored(r.after) && Math.abs(r.score - r.after.score) >= 0.5).map((r) => `${r.name} ${r.score} → ${r.after.score}`),
  scoreChanged: rows.filter((r) => scored(r) && scored(r.after) && r.score !== r.after.score).length,
  reviewCountChanged: rows.filter((r) => r.reviews !== r.after.reviews).length,
  levels: rows.reduce((a, r) => ((a[r.after.level] = (a[r.after.level] ?? 0) + 1), a), {}),
  watch: rows.filter((r) => /vermell|bvlgari/i.test(r.name)).map((r) => ({ name: r.name, before: { score: r.score, reviews: r.reviews }, after: r.after })),
};
fs.writeFileSync(`/tmp/recompute-report${dry ? "-dry" : ""}.json`, JSON.stringify({ report, rows }, null, 1));
console.log(JSON.stringify(report, null, 1));

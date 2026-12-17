#!/usr/bin/env bun
/**
 * One-off, idempotent: labels every stored review with classifyPoolSpecificity and
 * removes non-pool-specific reviews from the scoring base (excluded_reason).
 * Never changes review text, never deletes, never recalculates scores, no AI calls.
 * Run: bun scripts/classify-stored-reviews.mjs [--dry-run]
 */
import { createClient } from "@supabase/supabase-js";
import { classifyPoolSpecificity } from "../src/lib/evidence-score.ts";

const dry = process.argv.includes("--dry-run");
const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("Missing database credentials"); process.exit(1); }
const db = createClient(url, key, { auth: { persistSession: false } });

const rows = [];
for (let from = 0; ; from += 1000) {
  const { data, error } = await db.from("pool_comments")
    .select("id, raw_text, relevance, sentiment, excluded_reason, editor_relevance, editor_sentiment, pool_specificity")
    .order("id").range(from, from + 999);
  if (error) throw new Error(error.message);
  rows.push(...data);
  if (data.length < 1000) break;
}

const counted = (r) => r.relevance === "pool" && ["positive", "mixed", "negative"].includes(r.sentiment) && !r.excluded_reason;
const labels = {}, toLabel = {}, toExclude = {};
let countedBefore = 0, countedAfter = 0;
for (const r of rows) {
  const c = classifyPoolSpecificity(r.raw_text);
  labels[c] = (labels[c] ?? 0) + 1;
  if (r.pool_specificity !== c) (toLabel[c] ??= []).push(r.id);
  if (counted(r)) {
    countedBefore++;
    const editorJudged = r.editor_relevance != null || r.editor_sentiment != null;
    if (c !== "pool_specific" && !editorJudged) (toExclude[c] ??= []).push(r.id);
    else countedAfter++;
  }
}
const n = (o) => Object.values(o).reduce((a, x) => a + x.length, 0);
console.log(JSON.stringify({ dryRun: dry, stored: rows.length, labels, countedBefore, countedAfter, labelChanges: n(toLabel), newlyExcluded: n(toExclude),
  excludedByReason: Object.fromEntries(Object.entries(toExclude).map(([k, v]) => [k, v.length])) }, null, 2));
if (dry) process.exit(0);

async function apply(groups, patch) {
  for (const [value, ids] of Object.entries(groups))
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await db.from("pool_comments").update(patch(value)).in("id", ids.slice(i, i + 100));
      if (error) throw new Error(error.message);
    }
}
await apply(toLabel, (v) => ({ pool_specificity: v }));
await apply(toExclude, (v) => ({ excluded_reason: v }));
console.log("Done");

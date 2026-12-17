/**
 * Weekly data check: new reviews, duplicates, required hotel fields, scores,
 * ranking totals and simple error flags, with one saved report per run.
 *
 * Order matters for safety: everything is computed first; stored Pool Scores
 * are only written after every recalculation has succeeded. Nothing is deleted
 * except run reports older than the latest ten.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { classifyPoolSpecificity, SCORE_VERSION } from "@/lib/evidence-score";
import { calculatePoolScore, canDisplayHotel } from "@/lib/hotel-status";
import {
  cardPageFlags,
  findDuplicates,
  hotelFlags,
  hotelsToRecalculate,
  totalsFlags,
  WEEKLY_KEEP_REPORTS,
  WEEKLY_MAX_LOGGED_FLAGS,
  type Flag,
  type FlagHotel,
  type FlagPool,
  type StoredReview,
} from "@/lib/weekly-check";
import {
  attachHeroPhotos,
  CANONICAL_SELECT,
  listCanonicalHotels,
  listPendingScoreHotels,
  type CanonicalHotel,
} from "@/server/canonical-hotels.server";
import { buildEvidenceReport, persistEvidenceReport, type EvidenceReport } from "@/server/evidence-score.server";
import { defaultDeps, runReviewIngest, type IngestDeps } from "@/server/review-ingest.server";

const STALE_RUN_HOURS = 3;
const COUNTED = new Set(["positive", "mixed", "negative"]);

type Row = Record<string, unknown>;
type Page = { data: unknown[] | null; error: { message: string } | null };

/** Reads every matching row, 1,000 at a time. */
async function readAll<T = Row>(page: (from: number, to: number) => PromiseLike<Page>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if ((data ?? []).length < 1000) return out;
  }
}

const chunks = <T,>(list: T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

const counts = (r: Row) =>
  r["relevance"] === "pool" && COUNTED.has(String(r["sentiment"])) && !r["excluded_reason"] && !r["is_duplicate_of"];
const editorJudged = (r: Row) => r["editor_relevance"] != null || r["editor_sentiment"] != null;

export type WeeklyReport = {
  status: "completed" | "failed" | "test";
  startedAt: string;
  finishedAt: string | null;
  newReviews: number;
  reviewsAccepted: number;
  reviewsRejected: number;
  duplicates: number;
  hotelsRecalculated: number;
  hotelsHidden: number;
  errors: string[];
  warnings: string[];
  details: {
    reviewFetch: Row | null;
    storedUnprocessed: number;
    labels: Record<string, number>;
    hiddenByField: Record<string, number>;
    scoreChanges: Array<{ hotel: string; before: number | null; after: number | null; levelBefore: string | null; levelAfter: string }>;
    deferredHotels: number;
    totals: { rankings: number; home: number; awaitingScore: number; destinations: number; byLevel: Record<string, number>; countedPoolReviews: number } | null;
    flagCounts: Record<string, number>;
    flags: Flag[];
    cache: string;
  };
};

export async function runWeeklyCheck(opts: { dryRun?: boolean; skipReviewFetch?: boolean; ingestDeps?: IngestDeps } = {}) {
  const dry = opts.dryRun === true;
  const started = new Date();
  const report: WeeklyReport = {
    status: dry ? "test" : "completed",
    startedAt: started.toISOString(),
    finishedAt: null,
    newReviews: 0,
    reviewsAccepted: 0,
    reviewsRejected: 0,
    duplicates: 0,
    hotelsRecalculated: 0,
    hotelsHidden: 0,
    errors: [],
    warnings: [],
    details: {
      reviewFetch: null,
      storedUnprocessed: 0,
      labels: {},
      hiddenByField: {},
      scoreChanges: [],
      deferredHotels: 0,
      totals: null,
      flagCounts: {},
      flags: [],
      cache: "Public pages read the stored results on every visit; the data feed refreshes within 5 minutes and the sitemap within 1 hour.",
    },
  };

  // One run at a time: a crashed run is closed after a few hours so the lock cannot stick.
  let runId: string | null = null;
  if (!dry) {
    await supabaseAdmin
      .from("weekly_check_runs")
      .update({ status: "abandoned", finished_at: new Date().toISOString() })
      .eq("status", "running")
      .lt("started_at", new Date(Date.now() - STALE_RUN_HOURS * 3600 * 1000).toISOString());
    const { data: run, error } = await supabaseAdmin.from("weekly_check_runs").insert({ status: "running" }).select("id").single();
    if (error || !run) return { skipped: "already_running" as const };
    runId = run.id;
  }

  try {
    const { data: last } = await supabaseAdmin
      .from("weekly_check_runs")
      .select("started_at")
      .eq("status", "completed")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const since = last?.started_at ?? null;

    /* 1. New reviews: fetch (inside the existing call caps), then label anything not yet processed. */
    if (!dry && !opts.skipReviewFetch) {
      const deps = opts.ingestDeps ?? (await defaultDeps());
      // Scores are written at the end of this run, never per hotel during the fetch.
      const res = (await runReviewIngest({ ...deps, rescore: async () => undefined })) as Row;
      report.details.reviewFetch = res;
      if (res["status"] === "failed") throw new Error("Fetching new reviews failed");
      if (res["skipped"]) report.warnings.push(`Review fetch skipped: ${String(res["skipped"])}`);
      else if (res["status"] !== "completed") report.warnings.push(`Review fetch stopped early: ${String(res["status"])}`);
      report.duplicates += Number(res["duplicates"] ?? 0);
      const fresh = await readAll((a, b) =>
        supabaseAdmin
          .from("pool_comments")
          .select("id, relevance, sentiment, excluded_reason, is_duplicate_of")
          .gte("created_at", started.toISOString())
          .order("id")
          .range(a, b),
      );
      report.newReviews += fresh.length;
      report.reviewsAccepted += fresh.filter(counts).length;
      report.reviewsRejected += fresh.filter((r) => !counts(r)).length;
    } else if (dry) report.warnings.push("Test run: no reviews fetched from the sources");

    const unprocessed = await readAll((a, b) =>
      supabaseAdmin
        .from("pool_comments")
        .select("id, hotel_id, raw_text, relevance, sentiment, excluded_reason, editor_relevance, editor_sentiment, is_duplicate_of")
        .is("pool_specificity", null)
        .order("id")
        .range(a, b),
    );
    report.details.storedUnprocessed = unprocessed.length;
    const touchedHotels = new Set<string>();
    const labelIds: Record<string, string[]> = {};
    const excludeIds: Record<string, string[]> = {};
    for (const r of unprocessed) {
      const label = classifyPoolSpecificity(String(r["raw_text"] ?? ""));
      report.details.labels[label] = (report.details.labels[label] ?? 0) + 1;
      (labelIds[label] ??= []).push(String(r["id"]));
      touchedHotels.add(String(r["hotel_id"]));
      // Only pool_specific reviews may count; uncertain ones are kept but left out of the score.
      if (counts(r) && label !== "pool_specific" && !editorJudged(r)) {
        (excludeIds[label] ??= []).push(String(r["id"]));
        report.reviewsRejected++;
      } else if (counts(r)) report.reviewsAccepted++;
      else report.reviewsRejected++;
    }
    report.newReviews += unprocessed.length;
    if (!dry) {
      for (const [label, ids] of Object.entries(labelIds))
        for (const part of chunks(ids, 100)) {
          const { error } = await supabaseAdmin.from("pool_comments").update({ pool_specificity: label }).in("id", part);
          if (error) throw new Error(error.message);
        }
      for (const [label, ids] of Object.entries(excludeIds))
        for (const part of chunks(ids, 100)) {
          const { error } = await supabaseAdmin.from("pool_comments").update({ excluded_reason: label }).in("id", part);
          if (error) throw new Error(error.message);
        }
    }

    /* 2. Duplicates: originals stay stored, only one version may count. */
    const reviewCols = "id, hotel_id, source, author, external_review_id, normalized_text, created_at, is_duplicate_of, relevance, sentiment, excluded_reason, editor_relevance, editor_sentiment";
    let reviews: Row[];
    if (since) {
      const recent = await readAll((a, b) =>
        supabaseAdmin.from("pool_comments").select("hotel_id").gt("created_at", since).order("id").range(a, b),
      );
      const ids = [...new Set(recent.map((r) => String(r["hotel_id"])))];
      reviews = [];
      for (const part of chunks(ids, 40))
        reviews.push(
          ...(await readAll((a, b) => supabaseAdmin.from("pool_comments").select(reviewCols).in("hotel_id", part).order("id").range(a, b))),
        );
    } else reviews = await readAll((a, b) => supabaseAdmin.from("pool_comments").select(reviewCols).order("id").range(a, b));
    const byId = new Map(reviews.map((r) => [String(r["id"]), r]));
    const dups = findDuplicates(reviews as unknown as StoredReview[]);
    report.duplicates += dups.length;
    for (const d of dups) {
      const row = byId.get(d.id);
      if (!row) continue;
      touchedHotels.add(String(row["hotel_id"]));
      if (dry) continue;
      const patch: Row = { is_duplicate_of: d.originalId };
      if (counts(row) && !editorJudged(row)) patch["excluded_reason"] = "duplicate";
      const { error } = await supabaseAdmin.from("pool_comments").update(patch as never).eq("id", d.id);
      if (error) throw new Error(error.message);
    }

    /* 3. Which hotels have evidence newer than their stored score. */
    const [hotelRows, stamps] = await Promise.all([
      readAll((a, b) => supabaseAdmin.from("hotels").select("id, slug, updated_at").order("id").range(a, b)),
      readAll((a, b) =>
        supabaseAdmin
          .from("pool_scores_evidence")
          .select("hotel_id, calculated_at, score_version, score_out_of_ten, confidence_level, approved_by")
          .order("hotel_id")
          .range(a, b),
      ),
    ]);
    const stampById = new Map(stamps.map((s) => [String(s["hotel_id"]), s]));
    const oldest = hotelRows.every((h) => stampById.get(String(h["id"]))?.["calculated_at"])
      ? stamps.map((s) => String(s["calculated_at"])).sort()[0] ?? "1970-01-01"
      : "1970-01-01";
    const [poolRows, mentionRows, commentRows] = await Promise.all([
      readAll((a, b) => supabaseAdmin.from("hotel_pools").select("hotel_id, pool_name, fact_status, source_urls, updated_at").order("id").range(a, b)),
      readAll((a, b) => supabaseAdmin.from("external_mentions").select("hotel_id, updated_at").gt("updated_at", oldest).order("id").range(a, b)),
      readAll((a, b) => supabaseAdmin.from("pool_comments").select("hotel_id, updated_at").gt("updated_at", oldest).order("id").range(a, b)),
    ]);
    const nowIso = new Date().toISOString();
    const changes = [
      ...hotelRows.map((h) => ({ hotel_id: String(h["id"]), at: String(h["updated_at"]) })),
      ...[...poolRows, ...mentionRows, ...commentRows].map((r) => ({ hotel_id: String(r["hotel_id"]), at: String(r["updated_at"]) })),
      ...[...touchedHotels].map((id) => ({ hotel_id: id, at: nowIso })),
    ];
    const { ids: due, deferred } = hotelsToRecalculate({
      hotelIds: hotelRows.map((h) => String(h["id"])),
      stamps: stamps.map((s) => ({ hotel_id: String(s["hotel_id"]), calculated_at: (s["calculated_at"] as string) ?? null, score_version: (s["score_version"] as string) ?? null })),
      changes,
      version: SCORE_VERSION,
    });
    report.details.deferredHotels = deferred;
    if (deferred > 0) report.warnings.push(`${deferred} hotel(s) wait for the next run to be recalculated`);

    /* 4. Compute every score first; a single failure stops the run before anything is stored. */
    const built: EvidenceReport[] = [];
    for (const id of due) built.push(await buildEvidenceReport(id));
    for (const r of built) {
      const before = stampById.get(r.hotelId);
      const shownBefore = before?.["approved_by"] ? ((before["score_out_of_ten"] as number | null) ?? null) : null;
      const shownAfter = r.autoEligible || (r.approvedBy != null && !r.autoApproved) ? r.scoreOutOfTen : null;
      const levelBefore = (before?.["confidence_level"] as string | undefined) ?? null;
      if (shownBefore !== shownAfter || levelBefore !== r.confidenceLevel)
        report.details.scoreChanges.push({ hotel: r.name, before: shownBefore, after: shownAfter, levelBefore, levelAfter: r.confidenceLevel });
    }
    report.hotelsRecalculated = built.length;

    /* 5. Store the results (skipped in a test run). */
    if (!dry) for (const r of built) await persistEvidenceReport(r);

    /* 6. Required fields, totals and simple error flags, read the same way the public pages do. */
    const { data: publishedRows, error: pubErr } = await supabaseAdmin
      .from("public_hotels_view")
      .select(CANONICAL_SELECT)
      .eq("editorial_status", "published")
      .order("name");
    if (pubErr) throw new Error(pubErr.message);
    const published = (await attachHeroPhotos((publishedRows ?? []) as unknown as CanonicalHotel[])) as CanonicalHotel[];
    for (const h of published) {
      const { canDisplay, missingFields } = canDisplayHotel(h);
      if (canDisplay) continue;
      report.hotelsHidden++;
      for (const f of missingFields) report.details.hiddenByField[f] = (report.details.hiddenByField[f] ?? 0) + 1;
    }
    const pageBySlug = new Map(published.map((h) => [h.slug, h as unknown as FlagHotel]));
    const [rankings, home, pending] = await Promise.all([
      listCanonicalHotels(),
      listCanonicalHotels({ limit: 6, verifiedOnly: true }),
      listPendingScoreHotels(),
    ]);
    const poolsByHotel = new Map<string, FlagPool[]>();
    for (const p of poolRows as unknown as FlagPool[]) poolsByHotel.set(p.hotel_id, [...(poolsByHotel.get(p.hotel_id) ?? []), p]);
    const byLevel: Record<string, number> = {};
    const destinations = new Map<string, number>();
    for (const h of rankings.hotels) {
      const level = calculatePoolScore(h).confidence;
      byLevel[level] = (byLevel[level] ?? 0) + 1;
      destinations.set(h.city_slug, (destinations.get(h.city_slug) ?? 0) + 1);
    }
    const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
    const flags: Flag[] = totalsFlags({
      home: home.total,
      rankings: rankings.total,
      listed: rankings.hotels.length,
      byLevel: sum(Object.values(byLevel)),
      byDestination: sum([...destinations.values()]),
    });
    for (const h of [...rankings.hotels, ...pending] as unknown as Array<FlagHotel & { id: string }>)
      flags.push(...hotelFlags(h, poolsByHotel.get(h.id) ?? []), ...cardPageFlags(h, pageBySlug.get(h.slug)));
    for (const f of flags) report.details.flagCounts[f.check] = (report.details.flagCounts[f.check] ?? 0) + 1;
    report.details.flags = [...flags.filter((f) => f.severity === "error"), ...flags.filter((f) => f.severity === "warning")].slice(0, WEEKLY_MAX_LOGGED_FLAGS);
    report.errors.push(...flags.filter((f) => f.severity === "error").map((f) => `${f.slug ?? "site"}: ${f.detail}`));
    for (const check of Object.keys(report.details.flagCounts)) {
      const warned = flags.filter((f) => f.check === check && f.severity === "warning").length;
      if (warned) report.warnings.push(`${check}: ${warned}`);
    }
    report.details.totals = {
      rankings: rankings.total,
      home: home.total,
      awaitingScore: pending.length,
      destinations: destinations.size,
      byLevel,
      countedPoolReviews: sum(published.map((h) => Number(h.pool_review_count ?? 0))),
    };
  } catch (e) {
    // Nothing is stored after a failure; the next scheduled run starts from the same data.
    report.status = dry ? "test" : "failed";
    report.errors.unshift(`Run stopped: ${e instanceof Error ? e.message : String(e)}`);
    console.error("[weekly-check]", report.errors[0]);
  }

  report.finishedAt = new Date().toISOString();
  if (runId) {
    await supabaseAdmin
      .from("weekly_check_runs")
      .update({
        status: report.status,
        finished_at: report.finishedAt,
        new_reviews: report.newReviews,
        reviews_accepted: report.reviewsAccepted,
        reviews_rejected: report.reviewsRejected,
        duplicates: report.duplicates,
        hotels_recalculated: report.hotelsRecalculated,
        hotels_hidden: report.hotelsHidden,
        errors_count: report.errors.length,
        warnings_count: report.warnings.length,
        details: { ...report.details, errors: report.errors.slice(0, 50), warnings: report.warnings.slice(0, 50) } as never,
      })
      .eq("id", runId);
    // Keep the latest ten reports.
    const { data: old } = await supabaseAdmin
      .from("weekly_check_runs")
      .select("id")
      .order("started_at", { ascending: false })
      .range(WEEKLY_KEEP_REPORTS, WEEKLY_KEEP_REPORTS + 200);
    const oldIds = (old ?? []).map((r) => r.id);
    if (oldIds.length) await supabaseAdmin.from("weekly_check_runs").delete().in("id", oldIds);
  }
  return report;
}

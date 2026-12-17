/**
 * Weekly pool-review process. Fetches reviews through official APIs only
 * (Google Places, Tripadvisor Content API) for published hotels with a stored
 * external ID, classifies the pool part with AI, stores accepted comments and
 * re-scores with the existing saveEvidenceReport. Never deletes, never zeroes,
 * never touches hotel facts or publication.
 */
import { streamChatCompletion, PaymentRequiredError, PermissionDeniedError } from "@lovable.dev/ai-gateway";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { classifyPoolSpecificity, commentHash, normalizeCommentText } from "@/lib/evidence-score";
import {
  dedupe,
  decideVerdict,
  duplicateKeys,
  poolContentReason,
  selectHotels,
  validateReview,
  INGEST_MAX_REVIEWS_PER_HOTEL,
  MAX_CONSECUTIVE_ERRORS,
  budgetCheck,
  isQuotaStatus,
  recentlyChecked,
  type RunLogRow,
  type AiVerdict,
  type IncomingReview,
  type IngestCandidate,
} from "@/lib/review-ingest";

export type IngestDeps = {
  fetchReviews: (source: "google" | "tripadvisor", id: string) => Promise<IncomingReview[]>;
  classify: (hotelName: string, texts: string[]) => Promise<AiVerdict[]>;
  rescore: (hotelId: string) => Promise<unknown>;
  now: () => Date;
};

export class CreditError extends Error {}
/** HTTP failure from a review source; status lets the run stop calling a source on quota errors. */
export class SourceError extends Error {
  constructor(public source: "google" | "tripadvisor", public status: number) {
    super(`${source} ${status}`);
  }
}

/** Per-run call counters and sources switched off after a quota error. */
export type RunBudget = { sourceCalls: number; aiCalls: number; blocked: Set<"google" | "tripadvisor"> };
export const newBudget = (): RunBudget => ({ sourceCalls: 0, aiCalls: 0, blocked: new Set() });

/* ----------------------------- fetchers ----------------------------- */

async function fetchGoogle(placeId: string): Promise<IncomingReview[]> {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) return [];
  const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
    headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": "reviews,googleMapsUri" },
  });
  if (!res.ok) throw new SourceError("google", res.status);
  const json = (await res.json()) as {
    googleMapsUri?: string;
    reviews?: Array<{ name?: string; text?: { text?: string }; originalText?: { text?: string }; publishTime?: string; authorAttribution?: { displayName?: string } }>;
  };
  return (json.reviews ?? []).map((r) => ({
    source: "google" as const,
    externalId: r.name ?? null,
    url: json.googleMapsUri ?? null,
    publishedAt: r.publishTime ? r.publishTime.slice(0, 10) : null,
    text: (r.originalText?.text ?? r.text?.text ?? "").trim(),
    author: r.authorAttribution?.displayName ?? null,
  }));
}

async function fetchTripadvisor(locationId: string): Promise<IncomingReview[]> {
  const key = process.env.TRIPADVISOR_API_KEY;
  if (!key) return [];
  const res = await fetch(
    `https://api.content.tripadvisor.com/api/v1/location/${encodeURIComponent(locationId)}/reviews?key=${encodeURIComponent(key)}&language=en`,
    { headers: { Accept: "application/json" } },
  );
  if (!res.ok) throw new SourceError("tripadvisor", res.status);
  const json = (await res.json()) as {
    data?: Array<{ id?: number | string; text?: string; url?: string; published_date?: string; user?: { username?: string } }>;
  };
  return (json.data ?? []).map((r) => ({
    source: "tripadvisor" as const,
    externalId: r.id != null ? String(r.id) : null,
    url: r.url ?? null,
    publishedAt: r.published_date ? r.published_date.slice(0, 10) : null,
    text: (r.text ?? "").trim(),
    author: r.user?.username ?? null,
  }));
}

/* ---------------------------- classifier ---------------------------- */

async function classifyWithAi(hotelName: string, texts: string[]): Promise<AiVerdict[]> {
  if (!texts.length) return [];
  const items = texts.map((t, idx) => ({ idx, text: t.slice(0, 600) }));
  const instructions =
    "You classify hotel guest reviews ONLY by what they say about the swimming pool or pool area. For EACH item return: " +
    "about_pool (the text talks about the hotel's pool), describes_pool (it describes at least one aspect: quality, size, temperature, heating, cleanliness, crowding, view, loungers, setting, service or the guest's experience — a bare list like 'gym, spa and pool' is false), " +
    "sentiment of the pool part only: positive | mixed (praise and criticism) | critical | neutral (factual) | unsure. Judge the pool part alone: 'Great hotel but the pool was cold and overcrowded' is critical. " +
    "confidence 0-1 in your sentiment. owner_content true when it reads as hotel marketing copy. Prefer unsure over guessing.";
  let output = "";
  try {
    const stream = await streamChatCompletion({
      model: "google/gemini-3.8-flash",
      messages: [
        { role: "system", content: instructions },
        { role: "user", content: `Hotel: ${hotelName}\n\nItems (json):\n${JSON.stringify(items)}` },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "pool_verdicts",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["items"],
            properties: {
              items: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["idx", "about_pool", "describes_pool", "sentiment", "confidence", "owner_content"],
                  properties: {
                    idx: { type: "number" },
                    about_pool: { type: "boolean" },
                    describes_pool: { type: "boolean" },
                    sentiment: { type: "string", enum: ["positive", "mixed", "critical", "neutral", "unsure"] },
                    confidence: { type: "number" },
                    owner_content: { type: "boolean" },
                  },
                },
              },
            },
          },
        },
      },
    });
    for await (const evt of stream) {
      const d = (evt as { choices?: { delta?: { content?: string | null } }[] }).choices?.[0]?.delta?.content;
      if (d) output += d;
    }
  } catch (e) {
    // Credit or policy problems pause the whole run until next week.
    if (e instanceof PaymentRequiredError || e instanceof PermissionDeniedError) throw new CreditError(e.message);
    throw e;
  }
  let parsed: { items?: Array<{ idx: number; about_pool: boolean; describes_pool: boolean; sentiment: AiVerdict["sentiment"]; confidence: number; owner_content: boolean }> } = {};
  try {
    parsed = JSON.parse(output);
  } catch {
    throw new Error("AI returned unreadable output");
  }
  const byIdx = new Map((parsed.items ?? []).map((i) => [i.idx, i]));
  // A missing verdict becomes "unsure" with zero confidence: never counted.
  return texts.map((_, idx) => {
    const v = byIdx.get(idx);
    return v
      ? { aboutPool: v.about_pool, describesPool: v.describes_pool, sentiment: v.sentiment, confidence: v.confidence, ownerContent: v.owner_content }
      : { aboutPool: true, describesPool: true, sentiment: "unsure", confidence: 0, ownerContent: false };
  });
}

export async function defaultDeps(): Promise<IngestDeps> {
  const { saveEvidenceReport } = await import("@/server/evidence-score.server");
  return {
    fetchReviews: (s, id) => (s === "google" ? fetchGoogle(id) : fetchTripadvisor(id)),
    classify: classifyWithAi,
    rescore: saveEvidenceReport,
    now: () => new Date(),
  };
}

/* ------------------------------ per hotel ------------------------------ */

export type HotelOutcome = { fetched: number; accepted: number; rejected: number; duplicates: number; rows: Record<string, unknown>[]; errors: string[] };

/**
 * Pure-ish core for one hotel: validate, dedupe, filter, classify. Returns the
 * rows to insert. Nothing is written here, so a failure cannot damage data.
 */
export async function processHotel(
  hotel: { id: string; name: string },
  ids: Array<{ source: "google" | "tripadvisor"; id: string }>,
  known: Set<string>,
  deps: IngestDeps,
  budget: RunBudget = newBudget(),
): Promise<HotelOutcome> {
  const errors: string[] = [];
  const raw: IncomingReview[] = [];
  // At most one call per source per hotel; no retries. A quota answer (429/403) blocks that source for the run.
  const seen = new Set<string>();
  for (const m of ids) {
    if (budget.blocked.has(m.source) || seen.has(m.source)) continue;
    seen.add(m.source);
    budget.sourceCalls++;
    try {
      raw.push(...(await deps.fetchReviews(m.source, m.id)));
    } catch (e) {
      if (e instanceof SourceError && isQuotaStatus(e.status)) budget.blocked.add(m.source);
      errors.push(`${m.source}: ${(e as Error).message}`);
    }
  }
  const now = deps.now();
  let rejected = 0;
  const valid = raw.filter((r) => {
    const bad = validateReview(r, now);
    if (bad) rejected++;
    return !bad;
  });
  const { fresh, duplicates } = dedupe(hotel.id, valid, known);
  rejected += duplicates;
  const batch = fresh.slice(0, INGEST_MAX_REVIEWS_PER_HOTEL);

  const rows: Record<string, unknown>[] = [];
  const toClassify: IncomingReview[] = [];
  for (const r of batch) {
    const reason = poolContentReason(r.text);
    if (reason) {
      rejected++;
      rows.push(baseRow(hotel.id, r, { relevance: "not_pool", sentiment: "irrelevant", excluded: reason, confidence: null, owner: false }));
    } else toClassify.push(r);
  }
  let accepted = 0;
  if (toClassify.length) {
    budget.aiCalls++;
    const verdicts = await deps.classify(hotel.name, toClassify.map((r) => r.text));
    toClassify.forEach((r, i) => {
      const v = verdicts[i] ?? { aboutPool: true, describesPool: true, sentiment: "unsure" as const, confidence: 0, ownerContent: false };
      const d = decideVerdict(v);
      if (d.counts) accepted++;
      else rejected++;
      rows.push(baseRow(hotel.id, r, { relevance: d.relevance, sentiment: d.sentiment, excluded: d.excludedReason, confidence: v.confidence, owner: v.ownerContent }));
    });
  }
  return { fetched: raw.length, accepted, rejected, duplicates, rows, errors };
}

function baseRow(
  hotelId: string,
  r: IncomingReview,
  c: { relevance: string; sentiment: string; excluded: string | null; confidence: number | null; owner: boolean },
) {
  return {
    hotel_id: hotelId,
    source: r.source,
    source_url: r.url,
    external_review_id: r.externalId,
    author: r.author,
    published_at: r.publishedAt,
    raw_text: r.text.slice(0, 4000),
    normalized_text: normalizeCommentText(r.text).slice(0, 4000),
    text_hash: commentHash(r.text),
    stay_group_key: r.author ? `${r.source}:${r.author}` : null,
    is_owner_content: c.owner,
    relevance: c.relevance,
    sentiment: c.sentiment,
    excluded_reason: c.excluded,
    classification_confidence: c.confidence,
    pool_specificity: classifyPoolSpecificity(r.text),
  };
}

/* -------------------------------- run -------------------------------- */

const STALE_RUN_HOURS = 3;

export async function runReviewIngest(deps?: IngestDeps, opts: { limit?: number } = {}) {
  const d = deps ?? (await defaultDeps());
  // Stale "running" rows (a crashed run) are closed so the lock cannot stick forever.
  await supabaseAdmin
    .from("review_ingest_runs")
    .update({ status: "abandoned", finished_at: new Date().toISOString() })
    .eq("status", "running")
    .lt("started_at", new Date(Date.now() - STALE_RUN_HOURS * 3600 * 1000).toISOString());

  const { data: run, error: lockErr } = await supabaseAdmin
    .from("review_ingest_runs")
    .insert({ status: "running" })
    .select("id")
    .single();
  if (lockErr || !run) return { skipped: "already_running" as const };

  // Budget gate: minimum interval between runs and monthly call caps (from the run log).
  const { data: pastRuns } = await supabaseAdmin
    .from("review_ingest_runs")
    .select("started_at, status, source_calls, ai_calls")
    .neq("id", run.id)
    .gte("started_at", new Date(Date.now() - 40 * 86400000).toISOString());
  const gate = budgetCheck((pastRuns ?? []) as RunLogRow[], d.now(), opts.limit);
  if (!gate.ok) {
    await supabaseAdmin
      .from("review_ingest_runs")
      .update({ status: `skipped_${gate.reason}`, finished_at: new Date().toISOString() })
      .eq("id", run.id);
    return { runId: run.id, skipped: gate.reason };
  }
  const budget = newBudget();
  let consecutiveErrors = 0;
  let duplicatesSkipped = 0;
  let inserted = 0;

  const stats = { hotels_checked: 0, reviews_fetched: 0, reviews_accepted: 0, reviews_rejected: 0, scores_updated: 0, errors_count: 0 };
  const errors: string[] = [];
  let status = "completed";
  try {
    const [{ data: hotels, error: hErr }, { data: maps }, { data: checks }] = await Promise.all([
      supabaseAdmin
        .from("public_hotels_view")
        .select("id, name, slug, editorial_status, pool_score_approved, shared_pool_count, pool_review_count, ps_sentiment_points, ps_heating_points, ps_pool_count_points, ps_pool_size_points, ps_recognition_points")
        .eq("editorial_status", "published"),
      supabaseAdmin.from("source_mappings").select("hotel_id, source, source_place_id").eq("is_active", true).in("source", ["google", "tripadvisor"]),
      supabaseAdmin.from("review_ingest_checks").select("hotel_id, checked_at"),
    ]);
    if (hErr) throw new Error(hErr.message);
    const idsByHotel = new Map<string, Array<{ source: "google" | "tripadvisor"; id: string }>>();
    for (const m of maps ?? []) {
      if (!m.source_place_id) continue;
      const list = idsByHotel.get(m.hotel_id) ?? [];
      list.push({ source: m.source as "google" | "tripadvisor", id: m.source_place_id });
      idsByHotel.set(m.hotel_id, list);
    }
    const checkedAt = new Map((checks ?? []).map((c) => [c.hotel_id, c.checked_at]));
    const candidates = ((hotels ?? []) as unknown as IngestCandidate[]).map((h) => ({
      ...h,
      has_external_id: (idsByHotel.get(h.id)?.length ?? 0) > 0,
      last_checked_at: checkedAt.get(h.id) ?? null,
    }));
    const now0 = d.now();
    const { picked } = selectHotels(
      candidates.filter((c) => !recentlyChecked(c.last_checked_at, now0)),
      gate.maxHotels,
    );

    for (const h of picked) {
      if (budget.blocked.size >= 2) {
        status = "stopped_source_quota";
        break;
      }
      if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
        status = "stopped_errors";
        break;
      }
      try {
        const { data: existing } = await supabaseAdmin
          .from("pool_comments")
          .select("source, external_review_id, source_url, raw_text, published_at")
          .eq("hotel_id", h.id);
        const known = new Set<string>();
        for (const e of existing ?? [])
          duplicateKeys(h.id, {
            source: e.source as "google",
            externalId: e.external_review_id,
            url: e.external_review_id ? null : null,
            publishedAt: e.published_at,
            text: e.raw_text,
            author: null,
          }).forEach((k) => known.add(k));

        const out = await processHotel({ id: h.id, name: h.name ?? "" }, idsByHotel.get(h.id) ?? [], known, d, budget);
        consecutiveErrors = out.errors.length > 0 && out.fetched === 0 ? consecutiveErrors + 1 : 0;
        stats.hotels_checked++;
        stats.reviews_fetched += out.fetched;
        stats.reviews_rejected += out.rejected;
        duplicatesSkipped += out.duplicates;
        errors.push(...out.errors.map((e) => `${h.slug}: ${e}`));
        let insertedHere = 0;
        for (const row of out.rows) {
          const { error } = await supabaseAdmin.from("pool_comments").insert(row as never);
          if (!error) insertedHere++;
          else if (error.code !== "23505") errors.push(`${h.slug}: insert ${error.code}`);
        }
        stats.reviews_accepted += out.accepted;
        inserted += insertedHere;
        if (out.accepted > 0 && insertedHere > 0) {
          await d.rescore(h.id);
          stats.scores_updated++;
        }
        await supabaseAdmin.from("review_ingest_checks").upsert({ hotel_id: h.id, checked_at: d.now().toISOString() });
      } catch (e) {
        if (e instanceof CreditError) {
          status = "paused_credit";
          errors.push(`${h.slug}: ${e.message}`);
          break;
        }
        errors.push(`${h.slug}: ${(e as Error).message}`);
        consecutiveErrors++;
      }
    }
  } catch (e) {
    status = "failed";
    errors.push((e as Error).message);
  } finally {
    stats.errors_count = errors.length;
    if (errors.length) console.error("[review-ingest]", errors.slice(0, 20));
    await supabaseAdmin
      .from("review_ingest_runs")
      .update({ ...stats, source_calls: budget.sourceCalls, ai_calls: budget.aiCalls, status, finished_at: new Date().toISOString(), details: { errors: errors.slice(0, 50) } })
      .eq("id", run.id);
  }
  return { runId: run.id, status, ...stats, duplicates: duplicatesSkipped, inserted, sourceCalls: budget.sourceCalls, aiCalls: budget.aiCalls };
}

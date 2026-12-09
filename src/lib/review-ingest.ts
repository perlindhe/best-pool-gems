/**
 * Pure rules for the weekly pool-review process (no I/O, fully testable).
 * The runner lives in src/server/review-ingest.server.ts.
 */
import { commentHash, isPoolSpecific, POOL_TERMS } from "@/lib/evidence-score";
import { calculatePoolScore, type StatusHotel } from "@/lib/hotel-status";

export const INGEST_MAX_HOTELS = 25;
export const INGEST_MAX_REVIEWS_PER_HOTEL = 20;
export const INGEST_MAX_AGE_MONTHS = 36;
export const INGEST_MIN_TEXT = 20;
export const INGEST_MIN_CONFIDENCE = 0.8;

export type IncomingReview = {
  source: "google" | "tripadvisor";
  externalId: string | null;
  url: string | null;
  publishedAt: string | null; // YYYY-MM-DD
  text: string;
  author: string | null;
};

export type RejectReason =
  | "missing_text"
  | "too_short"
  | "missing_date"
  | "future_date"
  | "too_old"
  | "missing_id"
  | "duplicate"
  | "not_pool_specific"
  | "too_generic";

/** Basic validation; returns a reject reason or null when the review may continue. */
export function validateReview(r: IncomingReview, now: Date = new Date()): RejectReason | null {
  const text = (r.text ?? "").trim();
  if (!text) return "missing_text";
  if (text.length < INGEST_MIN_TEXT) return "too_short";
  if (!r.externalId && !r.url) return "missing_id";
  if (!r.publishedAt) return "missing_date";
  const d = new Date(`${r.publishedAt.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "missing_date";
  if (d.getTime() > now.getTime() + 24 * 3600 * 1000) return "future_date";
  const oldest = new Date(now);
  oldest.setUTCMonth(oldest.getUTCMonth() - INGEST_MAX_AGE_MONTHS);
  if (d < oldest) return "too_old";
  return null;
}

/** Words that describe an aspect of the pool (quality, size, temperature, crowding, view, loungers, service, experience). */
const ASPECT_WORDS = [
  "clean", "dirty", "spotless", "filthy", "warm", "cold", "freezing", "chilly", "heated", "unheated", "temperature",
  "big", "large", "huge", "small", "tiny", "long", "deep", "shallow", "size",
  "crowded", "overcrowded", "busy", "packed", "quiet", "peaceful", "calm", "noisy", "loud", "empty",
  "view", "views", "sunset", "sea", "ocean", "skyline", "rooftop", "infinity",
  "sunbed", "sunbeds", "lounger", "loungers", "towel", "towels", "umbrella", "umbrellas", "shade", "chairs",
  "staff", "service", "attendant", "waiter", "drinks", "cocktail", "cocktails", "music", "dj",
  "loved", "love", "great", "amazing", "beautiful", "lovely", "nice", "perfect", "wonderful", "best", "stunning",
  "fantastic", "gorgeous", "enjoyed", "relaxing", "relaxed", "disappointing", "disappointed", "closed", "awful",
  "terrible", "bad", "poor", "dated", "refreshing", "swim", "swam", "swimming", "highlight",
];
const ASPECT_RE = new RegExp(`(?<![\\p{L}])(${ASPECT_WORDS.join("|")})(?![\\p{L}])`, "iu");
const TERM_RE = new RegExp(`(?<![\\p{L}\\p{N}])(${POOL_TERMS.map((t) => t.replace(/ /g, "\\s+")).join("|")})(?![\\p{L}\\p{N}])`, "iu");

/** Sentences that mention the pool. */
export function poolSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => TERM_RE.test(s));
}

/**
 * True when the pool is only named (e.g. "The hotel has a gym, spa and pool.")
 * and no sentence mentioning it describes any aspect of it.
 */
export function isTooGeneric(text: string): boolean {
  const sentences = poolSentences(text);
  if (sentences.length === 0) return false;
  return !sentences.some((s) => {
    const withoutTerms = s.replace(new RegExp(TERM_RE.source, "giu"), " ");
    return ASPECT_RE.test(withoutTerms);
  });
}

/** Pre-AI filter: null = send to the classifier, otherwise the reject reason. */
export function poolContentReason(text: string): "not_pool_specific" | "too_generic" | null {
  if (!isPoolSpecific(text)) return "not_pool_specific";
  if (isTooGeneric(text)) return "too_generic";
  return null;
}

export type AiVerdict = {
  aboutPool: boolean;
  describesPool: boolean;
  sentiment: "positive" | "mixed" | "critical" | "neutral" | "unsure";
  confidence: number; // 0–1
  ownerContent: boolean;
};

export type StoredVerdict = {
  relevance: "pool" | "not_pool";
  /** pool_comments.sentiment: critical is stored as "negative" (the existing name). */
  sentiment: "positive" | "mixed" | "negative" | "neutral" | "irrelevant";
  excludedReason: "not_pool_specific" | "too_generic" | "uncertain" | null;
  counts: boolean;
};

/** Turns one classifier verdict into what is stored. Uncertain results never count. */
export function decideVerdict(v: AiVerdict): StoredVerdict {
  if (!v.aboutPool) return { relevance: "not_pool", sentiment: "irrelevant", excludedReason: "not_pool_specific", counts: false };
  if (!v.describesPool) return { relevance: "pool", sentiment: "neutral", excludedReason: "too_generic", counts: false };
  if (!(v.confidence >= INGEST_MIN_CONFIDENCE))
    return { relevance: "pool", sentiment: "neutral", excludedReason: "uncertain", counts: false };
  if (v.sentiment === "unsure" || v.sentiment === "neutral")
    return { relevance: "pool", sentiment: "neutral", excludedReason: null, counts: false };
  const sentiment = v.sentiment === "critical" ? "negative" : v.sentiment;
  return { relevance: "pool", sentiment, excludedReason: null, counts: !v.ownerContent };
}

/** Duplicate keys, in the order the spec checks them. */
export function duplicateKeys(hotelId: string, r: IncomingReview): string[] {
  const keys: string[] = [];
  if (r.externalId) keys.push(`id:${r.source}:${r.externalId}`);
  if (r.url) keys.push(`url:${r.url.trim().toLowerCase()}`);
  keys.push(`text:${hotelId}:${commentHash(r.text)}`);
  if (r.publishedAt) keys.push(`date:${hotelId}:${r.publishedAt.slice(0, 10)}:${commentHash(r.text)}`);
  return keys;
}

/** Splits a batch into new reviews and duplicates (against stored keys and each other). */
export function dedupe(hotelId: string, reviews: IncomingReview[], known: Set<string>) {
  const fresh: IncomingReview[] = [];
  let duplicates = 0;
  for (const r of reviews) {
    const keys = duplicateKeys(hotelId, r);
    if (keys.some((k) => known.has(k))) {
      duplicates++;
      continue;
    }
    keys.forEach((k) => known.add(k));
    fresh.push(r);
  }
  return { fresh, duplicates };
}

export type IngestCandidate = StatusHotel & {
  id: string;
  name?: string | null;
  editorial_status?: string | null;
  has_external_id: boolean;
  last_checked_at?: string | null;
};

/** Priority group: 0 pending, 1 preliminary, 2 near Medium, 3 the rest. */
export function ingestPriority(h: StatusHotel): number {
  const r = calculatePoolScore(h);
  if (r.score == null) return 0;
  if (r.confidence === "limited") {
    const nearMedium = r.factorsUsed >= 4 && r.reviewCount >= 4;
    return nearMedium ? 2 : 1;
  }
  return 3;
}

/**
 * Published hotels with a stable external ID, by priority, least recently
 * checked first, at most INGEST_MAX_HOTELS. Hotels without an ID are skipped.
 */
export function selectHotels(rows: IngestCandidate[], limit = INGEST_MAX_HOTELS) {
  const skipped = rows.filter((r) => r.editorial_status === "published" && !r.has_external_id).map((r) => r.id);
  const picked = rows
    .filter((r) => r.editorial_status === "published" && r.has_external_id)
    .sort((a, b) => {
      const p = ingestPriority(a) - ingestPriority(b);
      if (p !== 0) return p;
      const ta = a.last_checked_at ? Date.parse(a.last_checked_at) : 0;
      const tb = b.last_checked_at ? Date.parse(b.last_checked_at) : 0;
      return ta - tb;
    })
    .slice(0, limit);
  return { picked, skipped };
}

/* ------------------------------ budget guards ------------------------------ */

export const MAX_SOURCE_CALLS_PER_MONTH = 250;
export const MAX_AI_CALLS_PER_MONTH = 100;
export const MIN_DAYS_BETWEEN_RUNS = 6;
export const RECHECK_DAYS = 28;
export const MAX_CONSECUTIVE_ERRORS = 3;
/** Worst case per hotel: one call per source + one AI call. */
export const SOURCE_CALLS_PER_HOTEL = 2;

export type RunLogRow = { started_at: string; status: string; source_calls: number; ai_calls: number };

export type BudgetDecision =
  | { ok: true; maxHotels: number }
  | { ok: false; reason: "too_soon" | "monthly_source_cap" | "monthly_ai_cap" };

/** Decides if a run may start and how many hotels it may touch so no cap can be crossed. */
export function budgetCheck(runs: RunLogRow[], now: Date, limit = INGEST_MAX_HOTELS): BudgetDecision {
  const lastOk = runs
    .filter((r) => r.status === "completed" || r.status === "paused_credit")
    .map((r) => Date.parse(r.started_at))
    .sort((a, b) => b - a)[0];
  if (lastOk && now.getTime() - lastOk < MIN_DAYS_BETWEEN_RUNS * 86400000) return { ok: false, reason: "too_soon" };
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const month = runs.filter((r) => Date.parse(r.started_at) >= monthStart);
  const src = month.reduce((s, r) => s + (r.source_calls ?? 0), 0);
  const ai = month.reduce((s, r) => s + (r.ai_calls ?? 0), 0);
  const srcLeft = MAX_SOURCE_CALLS_PER_MONTH - src;
  const aiLeft = MAX_AI_CALLS_PER_MONTH - ai;
  if (srcLeft < SOURCE_CALLS_PER_HOTEL) return { ok: false, reason: "monthly_source_cap" };
  if (aiLeft < 1) return { ok: false, reason: "monthly_ai_cap" };
  return { ok: true, maxHotels: Math.min(limit, Math.floor(srcLeft / SOURCE_CALLS_PER_HOTEL), aiLeft) };
}

/** True when a hotel was checked recently enough to skip. */
export function recentlyChecked(lastCheckedAt: string | null | undefined, now: Date): boolean {
  if (!lastCheckedAt) return false;
  return now.getTime() - Date.parse(lastCheckedAt) < RECHECK_DAYS * 86400000;
}

/** Source error that means "stop calling this source for the rest of the run". */
export function isQuotaStatus(status: number): boolean {
  return status === 429 || status === 403;
}

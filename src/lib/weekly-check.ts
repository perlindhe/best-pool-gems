/**
 * Pure rules for the weekly data check (no I/O, fully testable).
 * The runner lives in src/server/weekly-check.server.ts.
 */
import { calculatePoolScore, conflictingFactKeys, primaryStatusLabel, type StatusHotel } from "@/lib/hotel-status";

/** Hotels recalculated per run at most; the rest wait for the next run. */
export const WEEKLY_MAX_RECALC = 40;
export const WEEKLY_KEEP_REPORTS = 10;
export const MAX_REASONABLE_SHARED_POOLS = 12;
export const WEEKLY_MAX_LOGGED_FLAGS = 60;

/* ------------------------------ duplicates ------------------------------ */

export type StoredReview = {
  id: string;
  hotel_id: string;
  source: string;
  author: string | null;
  external_review_id: string | null;
  normalized_text: string | null;
  created_at: string;
  is_duplicate_of: string | null;
};

const loose = (s: string | null) => (s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * Same hotel + source + (reviewer or source ID) + (text or external review ID) = duplicate.
 * The earliest row stays the original; later ones are returned with the row they repeat.
 */
export function findDuplicates(rows: StoredReview[]): Array<{ id: string; originalId: string }> {
  const sorted = [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const first = new Map<string, string>();
  const out: Array<{ id: string; originalId: string }> = [];
  for (const r of sorted) {
    const keys: string[] = [];
    const base = `${r.hotel_id}|${r.source}`;
    if (r.external_review_id) keys.push(`${base}|id|${r.external_review_id}`);
    const author = (r.author ?? "").trim().toLowerCase();
    const text = loose(r.normalized_text);
    if (author && text) keys.push(`${base}|author|${author}|${text}`);
    const original = keys.map((k) => first.get(k)).find((v) => v != null);
    if (original) {
      if (!r.is_duplicate_of) out.push({ id: r.id, originalId: original });
      continue;
    }
    if (r.is_duplicate_of) continue; // already marked: never becomes an original
    keys.forEach((k) => first.set(k, r.id));
  }
  return out;
}

/* --------------------------- what to recalculate --------------------------- */

export type StoredScoreStamp = { hotel_id: string; calculated_at: string | null; score_version: string | null };

/** Hotels whose evidence changed after their score was calculated (or that have none), oldest first. */
export function hotelsToRecalculate(input: {
  hotelIds: string[];
  stamps: StoredScoreStamp[];
  changes: Array<{ hotel_id: string; at: string }>;
  version: string;
  limit?: number;
}): { ids: string[]; deferred: number } {
  const stamp = new Map(input.stamps.map((s) => [s.hotel_id, s]));
  const latest = new Map<string, number>();
  for (const c of input.changes) {
    const t = Date.parse(c.at);
    if (!Number.isNaN(t) && t > (latest.get(c.hotel_id) ?? 0)) latest.set(c.hotel_id, t);
  }
  const due = input.hotelIds
    .filter((id) => {
      const s = stamp.get(id);
      if (!s || !s.calculated_at) return true;
      if (s.score_version !== input.version) return true;
      return (latest.get(id) ?? 0) > Date.parse(s.calculated_at);
    })
    .sort((a, b) => (stamp.get(a)?.calculated_at ?? "").localeCompare(stamp.get(b)?.calculated_at ?? "") || a.localeCompare(b));
  const limit = input.limit ?? WEEKLY_MAX_RECALC;
  return { ids: due.slice(0, limit), deferred: Math.max(0, due.length - limit) };
}

/* --------------------------------- flags --------------------------------- */

export type Flag = {
  check:
    | "conflicting_labels"
    | "unreasonable_pool_count"
    | "pool_fact_without_source"
    | "score_without_reviews"
    | "card_page_mismatch"
    | "totals_mismatch"
    | "broken_hotel_link";
  severity: "error" | "warning";
  slug: string | null;
  detail: string;
  /** Uncertain information: reported as unverified, never changed by guessing. */
  unverified?: true;
};

export type FlagHotel = StatusHotel & {
  slug: string;
  name?: string | null;
  pool_score_confidence?: string | null;
  hero_photo_url?: string | null;
};
export type FlagPool = { hotel_id: string; pool_name: string | null; fact_status: string; source_urls: unknown };

/** Checks on one publicly listed hotel. Nothing is changed here. */
export function hotelFlags(h: FlagHotel, pools: FlagPool[]): Flag[] {
  const flags: Flag[] = [];
  const r = calculatePoolScore(h);
  const conflicts = [...conflictingFactKeys(h)].filter((k) => k !== "count");
  if (conflicts.length)
    flags.push({ check: "conflicting_labels", severity: "warning", slug: h.slug, detail: `Conflicting facts (kept hidden): ${conflicts.join(", ")}`, unverified: true });
  if (r.score != null && h.pool_score_confidence && h.pool_score_confidence !== r.confidence)
    flags.push({ check: "conflicting_labels", severity: "error", slug: h.slug, detail: `Stored level "${h.pool_score_confidence}" differs from shown level "${r.confidence}"` });
  const shared = Number(h.shared_pool_count ?? 0);
  if (shared > MAX_REASONABLE_SHARED_POOLS || shared < 0 || (h.pool_count != null && Number(h.pool_count) !== shared))
    flags.push({ check: "unreasonable_pool_count", severity: "warning", slug: h.slug, detail: `Shared pools ${shared}, stored pool count ${h.pool_count ?? "none"}`, unverified: true });
  const unsourced = pools.filter((p) => p.fact_status !== "research_pending" && !(Array.isArray(p.source_urls) && p.source_urls.length > 0));
  if (unsourced.length)
    flags.push({ check: "pool_fact_without_source", severity: "warning", slug: h.slug, detail: `${unsourced.length} pool record(s) without a source link`, unverified: true });
  if (r.score != null && r.reviewCount < 1)
    flags.push({ check: "score_without_reviews", severity: "error", slug: h.slug, detail: `Pool Score ${r.score} without an approved pool review` });
  return flags;
}

/** What a card and the hotel page must agree on. */
export function publicFacts(h: FlagHotel) {
  const r = calculatePoolScore(h);
  return {
    score: r.score,
    label: primaryStatusLabel(h),
    reviews: r.reviewCount,
    sharedPools: Number(h.shared_pool_count ?? 0),
    image: h.hero_photo_url ?? null,
  };
}

export function cardPageFlags(card: FlagHotel, page: FlagHotel | undefined): Flag[] {
  if (!page) return [{ check: "broken_hotel_link", severity: "error", slug: card.slug, detail: "Listed hotel has no hotel page" }];
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(card.slug))
    return [{ check: "broken_hotel_link", severity: "error", slug: card.slug, detail: "Hotel link contains characters that do not work in an address" }];
  const a = publicFacts(card);
  const b = publicFacts(page);
  const diff = (Object.keys(a) as Array<keyof typeof a>).filter((k) => a[k] !== b[k]);
  return diff.length ? [{ check: "card_page_mismatch", severity: "error", slug: card.slug, detail: `Card and hotel page differ on: ${diff.join(", ")}` }] : [];
}

export function totalsFlags(t: { home: number; rankings: number; listed: number; byLevel: number; byDestination: number }): Flag[] {
  const flags: Flag[] = [];
  const bad = (name: string, v: number) => {
    if (v !== t.rankings) flags.push({ check: "totals_mismatch", severity: "error", slug: null, detail: `${name} shows ${v}, the ranking shows ${t.rankings}` });
  };
  bad("Start page total", t.home);
  bad("Number of ranked cards", t.listed);
  bad("Sum of evidence levels", t.byLevel);
  bad("Sum of destinations", t.byDestination);
  return flags;
}

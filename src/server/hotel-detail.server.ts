import { classifyPoolSpecificity, poolSentences } from "@/lib/evidence-score";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import type { EvidenceScoreView as EvidenceScoreRecord } from "@/components/EvidenceScorePanel";

export type HotelPhoto = {
  url: string;
  width: number;
  height: number;
  attribution?: string;
  source?: string;
  alt?: string;
  owner?: string;
};

export type HotelSource = {
  label: string;
  url?: string;
  note?: string;
};

export async function getHotelDetail(slug: string) {
  const { data: hotel, error } = await supabaseAdmin
    .from("public_hotels_view")
    .select(
      "id, slug, name, city, city_slug, country, neighborhood, website_url, booking_url, cover_image_url, pool_score_0_10, pool_score_approved, pool_score_confidence, ps_sentiment_points, ps_heating_points, ps_pool_count_points, ps_pool_size_points, ps_recognition_points, pool_review_count, pool_components, best_time, pool_type, pool_facts, editorial_notes, meta_rating_0_100, confidence_0_100, sources_used, pool_score_updated_at, meta_computed_at, verification_status, verification_method, affiliate_url, official_url, pool_count, shared_pool_count, spa_pool_count, kids_pool_count, plunge_pool_count, swim_up_count, private_pool_count, jacuzzi_count, documented_pool_areas, pool_status, ranking_eligible, has_active_pool, score_approved_by, score_approved_at, score_version, score_updated_at, rooftop, infinity, heated_pool, heated_state, season_state, indoor, outdoor, adults_only, family_friendly, beachfront, saltwater, year_round, pool_size, pool_view",
    )
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!hotel) return null;

  // Independent reads belong to this request and run together (five outbound calls).
  const editorialRequest = supabaseAdmin
    .from("hotels")
    .select(
      "last_verified_date, fact_verification, sources, why_included, why_not_higher, editorial_status, verified_by, verification_notes, primary_source_url, secondary_source_url, pool_opening_hours, day_pass_available, guest_only, children_allowed, season",
    )
    .eq("id", hotel.id as string)
    .maybeSingle();
  const photoRowsRequest = supabaseAdmin
    .from("hotel_photos")
    .select("url, width, height, attribution, source, alt_text, image_owner")
    // Only imagery with documented publishing rights may appear publicly.
    .eq("permission_status", "official_source")
    .eq("hotel_id", hotel.id as string)
    .order("position", { ascending: true });
  const commentRowsRequest = supabaseAdmin
    .from("pool_comments")
    .select("raw_text, author, source, source_url, sentiment, editor_sentiment, relevance, editor_relevance, is_duplicate_of, excluded_reason, is_owner_content, published_at")
    .eq("hotel_id", hotel.id as string)
    .order("published_at", { ascending: false, nullsFirst: false });
  const poolRowsRequest = supabaseAdmin
    .from("hotel_pools")
    .select(
      "id, pool_name, pool_category, shared_or_private, indoor, outdoor, rooftop, infinity_edge, heated, heating_status, heating_state, season_state, existence_state, heated_months, year_round, seasonal_dates, length_metres, approximate_size, saltwater, adults_only, children_allowed, day_pass, guest_access, opening_hours, view, fact_status, last_verified, source_urls, evidence",
    )
    .eq("hotel_id", hotel.id as string)
    .order("position", { ascending: true });
  const evidenceRowRequest = supabaseAdmin
    .from("pool_scores_evidence")
    .select(
      "guest_sentiment_points, heating_points, pool_count_points, pool_size_points, external_recognition_points, total_points, score_out_of_ten, confidence_level, score_version, approved_by, approved_at",
    )
    .eq("hotel_id", hotel.id as string)
    .maybeSingle();

  const [editorialResult, photoResult, commentResult, poolResult, evidenceResult] = await Promise.all([
    editorialRequest, photoRowsRequest, commentRowsRequest, poolRowsRequest, evidenceRowRequest,
  ]);
  const { data: editorial } = editorialResult;

  const rawSources = (editorial?.sources ?? null) as unknown;
  let editorial_sources: HotelSource[] = [];
  if (Array.isArray(rawSources)) {
    editorial_sources = rawSources
      .map((s) => {
        if (typeof s === "string") return { label: s };
        if (s && typeof s === "object") {
          const o = s as Record<string, unknown>;
          return {
            label: String(o.label ?? o.name ?? o.title ?? o.url ?? "Source"),
            url: typeof o.url === "string" ? o.url : undefined,
            note: typeof o.note === "string" ? o.note : undefined,
          };
        }
        return null;
      })
      .filter((x): x is HotelSource => !!x);
  }

  const hotelWithEditorial = {
    ...hotel,
    fact_verification: editorial?.fact_verification ?? null,
    last_verified_date: (editorial?.last_verified_date as string | null) ?? null,
    editorial_sources,
    why_included: (editorial?.why_included as string | null) ?? null,
    why_not_higher: (editorial?.why_not_higher as string | null) ?? null,
    editorial_status: (editorial?.editorial_status as string | null) ?? "draft",
    verified_by: (editorial?.verified_by as string | null) ?? null,
    verification_notes: (editorial?.verification_notes as string | null) ?? null,
    primary_source_url: (editorial?.primary_source_url as string | null) ?? null,
    secondary_source_url: (editorial?.secondary_source_url as string | null) ?? null,
    pool_opening_hours: (editorial?.pool_opening_hours as string | null) ?? null,
    day_pass_available: (editorial?.day_pass_available as boolean | null) ?? null,
    guest_only: (editorial?.guest_only as boolean | null) ?? null,
    children_allowed: (editorial?.children_allowed as boolean | null) ?? null,
    season: (editorial?.season as string | null) ?? null,
  };

  const { data: photoRows } = photoResult;

  const photos: HotelPhoto[] = (photoRows ?? []).map((p) => ({
    url: p.url as string,
    width: (p.width as number) ?? 1600,
    height: (p.height as number) ?? 1067,
    attribution: (p.attribution as string) ?? undefined,
    source: (p.source as string) ?? undefined,
    alt: (p.alt_text as string | null) ?? undefined,
    owner: (p.image_owner as string | null) ?? undefined,
  }));

  // Only classified, pool-specific comments (positive, mixed, critical) are shown —
  // the same set the Pool Score counts. Neutral, generic, duplicate or excluded never.
  const { data: commentRows } = commentResult;

  const quotes: PoolQuote[] = (commentRows ?? []).flatMap((c) => {
    const sentiment = relevantSentiment(c);
    if (!sentiment) return [];
    return [{
      quote: excerpt(String(c.raw_text ?? "")),
      author: (c.author as string | null) ?? null,
      source: (c.source as string) ?? "web",
      source_url: (c.source_url as string | null) ?? null,
      sentiment,
    }];
  });

  const { data: poolRows } = poolResult;

  const pools = (poolRows ?? []) as unknown as PoolRecord[];

  // Evidence-based Pool Score (evidence-v1) — only the test group has records.
  const { data: evidenceRow } = evidenceResult;

  return {
    hotel: hotelWithEditorial,
    photos,
    quotes,
    pools,
    evidence: (evidenceRow ?? null) as unknown as EvidenceScoreRecord | null,
  };
}

export type PoolRecord = {
  id: string;
  pool_name: string | null;
  pool_category:
    | "shared_hotel_pool"
    | "private_room_pool"
    | "shared_swim_up"
    | "spa_pool"
    | "childrens_pool"
    | "plunge_pool"
    | "jacuzzi";
  shared_or_private: string;
  indoor: boolean | null;
  outdoor: boolean | null;
  rooftop: boolean | null;
  infinity_edge: boolean | null;
  heated: boolean | null;
  heating_status: string | null;
  heating_state: "confirmed_heated" | "confirmed_not_heated" | "unknown";
  season_state: "year_round" | "seasonal" | "unknown";
  existence_state: "confirmed_official" | "confirmed_two_sources" | "provisional" | "unknown";
  heated_months: string | null;
  year_round: boolean | null;
  seasonal_dates: string | null;
  length_metres: number | null;
  approximate_size: string | null;
  saltwater: boolean | null;
  adults_only: boolean | null;
  children_allowed: boolean | null;
  day_pass: boolean | null;
  guest_access: string | null;
  opening_hours: string | null;
  view: string | null;
  fact_status: "research_pending" | "partially_verified" | "verified";
  last_verified: string | null;
  source_urls?: Json;
  evidence?: Json;
};


export type PoolQuote = {
  quote: string;
  author: string | null;
  source: string;
  source_url: string | null;
  sentiment: "positive" | "mixed" | "critical";
};

type CommentRow = {
  sentiment?: unknown; editor_sentiment?: unknown; relevance?: unknown; editor_relevance?: unknown;
  is_duplicate_of?: unknown; excluded_reason?: unknown; is_owner_content?: unknown;
};

/** positive / mixed / critical for a countable pool comment, else null. */
export function relevantSentiment(c: CommentRow & { raw_text?: unknown }): PoolQuote["sentiment"] | null {
  const rel = (c.editor_relevance ?? c.relevance) as string | null;
  const s = (c.editor_sentiment ?? c.sentiment) as string | null;
  if (classifyPoolSpecificity(c.raw_text as string | null) !== "pool_specific") return null;
  if (rel !== "pool" || c.is_duplicate_of || c.excluded_reason || c.is_owner_content === true) return null;
  if (s === "positive") return "positive";
  if (s === "mixed") return "mixed";
  if (s === "critical" || s === "negative") return "critical";
  return null;
}

/** Display excerpt: the sentences about the pool, not the opening of the review. The stored text is untouched. */
function excerpt(text: string, max = 420): string {
  const pool = poolSentences(text).join(" ");
  const t = (pool || text).replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > 120 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}


/**
 * Resolve a legacy slug for a hotel that was renamed/merged into another record.
 * Returns the canonical slug, or null if the slug has no canonical successor.
 */
export async function resolveCanonicalSlug(slug: string): Promise<string | null> {
  const { data: row } = await supabaseAdmin
    .from("hotels")
    .select("hotel_status, canonical_hotel_id")
    .eq("slug", slug)
    .maybeSingle();
  const canonicalId = (row?.canonical_hotel_id as string | null) ?? null;
  if (!row || !canonicalId) return null;
  const { data: target } = await supabaseAdmin
    .from("hotels")
    .select("slug")
    .eq("id", canonicalId)
    .maybeSingle();
  const targetSlug = (target?.slug as string | null) ?? null;
  return targetSlug && targetSlug !== slug ? targetSlug : null;
}

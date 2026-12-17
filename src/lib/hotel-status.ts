import { POOL_SCORE_CRITERIA } from "@/lib/pool-score-config";
/**
 * THE single source of truth for "how well do we know this hotel's pool?".
 *
 * Every surface — profile badge, status box, rankings, destination pages,
 * home page, guides, heating module, facts table, filters, sitemap, robots
 * rules, structured data and the admin QA page — must read status, score and
 * publication permission from this file. No component may invent its own.
 */

import {
  POOL_CRITERIA,
  computePoolScore,
  toCanonicalComponents,
  hasIdenticalSubscores,
} from "@/lib/scoring";
import {
  calculateTotal,
  calculateConfidence,
  hasNumberedPlace,
  CONFIDENCE_ORDER,
  MIN_RELEVANT_COMMENTS,
  type ConfidenceLevel,
} from "@/lib/evidence-score";

export type HotelStatus =
  | "research_pending"
  | "partially_verified"
  | "fully_verified"
  | "conflicting_data"
  | "no_active_pool";

/**
 * Hotels in the current data-correction phase are judged by the full rule
 * set (every core fact, two sources, editor sign-off). The remaining
 * profiles keep the previous rules until the phase is approved and rolled
 * out, so nothing outside the test group changes silently.
 */
export const CORRECTION_PHASE_SLUGS = [
  "bangkok-the-siam",
  "los-angeles-hotel-june-west-la",
  "barcelona-1898",
  "mallorca-hotel-can-bordoy-grand-house-and-garden",
  "sydney-park-hyatt-sydney",
] as const;

export function isCorrectionPhase(slug?: string | null): boolean {
  return !!slug && (CORRECTION_PHASE_SLUGS as readonly string[]).includes(slug);
}

/* ------------------------------------------------------------------ */
/* Pool records: the only source of counts, heating and season         */
/* ------------------------------------------------------------------ */

export type PoolCategory =
  | "shared_hotel_pool"
  | "shared_swim_up"
  | "private_room_pool"
  | "spa_pool"
  | "childrens_pool"
  | "plunge_pool"
  | "jacuzzi";

export type StatusPool = {
  id?: string;
  pool_name?: string | null;
  pool_category: PoolCategory | string;
  shared_or_private?: string | null;
  indoor?: boolean | null;
  outdoor?: boolean | null;
  rooftop?: boolean | null;
  heated?: boolean | null;
  heating_state?: string | null;
  season_state?: string | null;
  seasonal_dates?: string | null;
  year_round?: boolean | null;
};

export type PoolCounts = {
  sharedSwimmingPools: number;
  spaPools: number;
  childrenPools: number;
  privatePoolCategories: number;
  plungePools: number;
  jacuzzis: number;
};

const SHARED_SWIM = new Set(["shared_hotel_pool", "shared_swim_up"]);

function isPrivatePool(p: StatusPool): boolean {
  return p.pool_category === "private_room_pool" || p.shared_or_private === "private";
}

/** Counts per category. A jacuzzi is never a swimming pool. */
export function calculatePoolCounts(pools: StatusPool[]): PoolCounts {
  const counts: PoolCounts = {
    sharedSwimmingPools: 0,
    spaPools: 0,
    childrenPools: 0,
    privatePoolCategories: 0,
    plungePools: 0,
    jacuzzis: 0,
  };
  for (const p of pools) {
    if (isPrivatePool(p)) {
      counts.privatePoolCategories += 1;
      continue;
    }
    if (SHARED_SWIM.has(String(p.pool_category))) counts.sharedSwimmingPools += 1;
    else if (p.pool_category === "spa_pool") counts.spaPools += 1;
    else if (p.pool_category === "childrens_pool") counts.childrenPools += 1;
    else if (p.pool_category === "plunge_pool") counts.plungePools += 1;
    else if (p.pool_category === "jacuzzi") counts.jacuzzis += 1;
  }
  return counts;
}

export type HeatingStatus =
  | "heated_pool_available"
  | "no_heated_pool"
  | "heating_not_confirmed"
  | "conflicting_heating_information";

/** Heating comes from the pool records only — never from a manual hotel field. */
export function calculateHeatingStatus(pools: StatusPool[]): HeatingStatus {
  if (!pools.length) return "heating_not_confirmed";
  let heated = 0;
  let notHeated = 0;
  for (const p of pools) {
    if (p.heating_state === "conflicting") return "conflicting_heating_information";
    if (p.heating_state === "confirmed_heated") {
      if (p.heated === false) return "conflicting_heating_information";
      heated += 1;
    } else if (p.heating_state === "confirmed_not_heated") {
      if (p.heated === true) return "conflicting_heating_information";
      notHeated += 1;
    }
  }
  if (heated > 0) return "heated_pool_available";
  if (notHeated > 0 && notHeated === pools.length) return "no_heated_pool";
  return "heating_not_confirmed";
}

export const HEATING_COPY: Record<HeatingStatus, string> = {
  heated_pool_available: "Heated pool available",
  no_heated_pool: "No heated pool",
  heating_not_confirmed: "Heating not confirmed",
  conflicting_heating_information: "Heating information conflicting",
};

export type SeasonStatus =
  | "year_round_swimming_pool"
  | "year_round_spa_pool"
  | "seasonal"
  | "mixed"
  | "not_confirmed"
  | "conflicting";

function poolLabel(p: StatusPool): string {
  if (p.pool_category === "spa_pool") return "spa pool";
  if (p.rooftop === true) return "rooftop pool";
  if (p.indoor === true) return "indoor pool";
  return "outdoor pool";
}

/** Season, per pool, written so one seasonal pool never hides a year-round one. */
export function calculateSeasonStatus(pools: StatusPool[]): {
  status: SeasonStatus;
  sentence: string;
} {
  const relevant = pools.filter((p) => !isPrivatePool(p) && p.pool_category !== "jacuzzi");
  if (!relevant.length) return { status: "not_confirmed", sentence: "Pool season not confirmed" };
  if (relevant.some((p) => p.season_state === "conflicting"))
    return { status: "conflicting", sentence: "Season information conflicting" };
  const yearRound = relevant.filter((p) => p.season_state === "year_round");
  const seasonal = relevant.filter((p) => p.season_state === "seasonal");
  if (!yearRound.length && !seasonal.length)
    return { status: "not_confirmed", sentence: "Pool season not confirmed" };

  if (yearRound.length && seasonal.length) {
    const yr = yearRound[0]!;
    const se = seasonal[0]!;
    const dates = se.seasonal_dates ? ` (${se.seasonal_dates})` : "";
    return {
      status: "mixed",
      sentence: `Year-round ${poolLabel(yr)}; ${poolLabel(se)} is seasonal${dates}`,
    };
  }
  if (yearRound.length) {
    const spaOnly = yearRound.every((p) => p.pool_category === "spa_pool");
    return {
      status: spaOnly ? "year_round_spa_pool" : "year_round_swimming_pool",
      sentence: spaOnly ? "Year-round spa pool available" : "Year-round swimming pool available",
    };
  }
  const dates = seasonal.find((p) => p.seasonal_dates)?.seasonal_dates;
  return {
    status: "seasonal",
    sentence: dates ? `Seasonal pool opening (${dates})` : "Seasonal outdoor pools",
  };
}

/** One readable sentence per category, built only from the pool records. */
export function describePoolMix(counts: PoolCounts): string | null {
  const parts: string[] = [];
  const add = (n: number, one: string, many: string) => {
    if (n > 0) parts.push(`${n} ${n === 1 ? one : many}`);
  };
  add(counts.sharedSwimmingPools, "shared swimming pool", "shared swimming pools");
  add(counts.childrenPools, "children's pool", "children's pools");
  add(counts.plungePools, "plunge pool", "plunge pools");
  add(counts.spaPools, "spa pool", "spa pools");
  add(counts.jacuzzis, "jacuzzi", "jacuzzis");
  let text =
    parts.length > 1
      ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
      : (parts[0] ?? "");
  if (counts.privatePoolCategories > 0) {
    const p = `${counts.privatePoolCategories} private pool ${counts.privatePoolCategories === 1 ? "category" : "categories"}`;
    text = text ? `${text}, plus ${p} in selected rooms` : `${p} in selected rooms`;
  }
  if (!text) return null;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}


/** The canonical record fields the central functions need. */
export type StatusHotel = {
  slug?: string | null;
  /** Approved Pool Score inputs (public_hotels_view, null unless approved). */
  pool_score_approved?: boolean | null;
  pool_score_confidence?: string | null;
  ps_sentiment_points?: number | null;
  ps_heating_points?: number | null;
  ps_pool_count_points?: number | null;
  ps_pool_size_points?: number | null;
  ps_recognition_points?: number | null;
  pool_review_count?: number | null;
  verification_status?: string | null;
  editorial_status?: string | null;
  qa_blocked?: boolean | null;
  hotel_status?: string | null;
  has_active_pool?: boolean | null;
  pool_status?: string | null;
  ranking_eligible?: boolean | null;
  pool_count?: number | null;
  shared_pool_count?: number | null;
  spa_pool_count?: number | null;
  kids_pool_count?: number | null;
  private_pool_count?: number | null;
  plunge_pool_count?: number | null;
  swim_up_count?: number | null;
  jacuzzi_count?: number | null;
  heated_state?: string | null;
  season_state?: string | null;
  heated_pool?: boolean | null;
  year_round?: boolean | null;
  indoor?: boolean | null;
  outdoor?: boolean | null;
  adults_only?: boolean | null;
  family_friendly?: boolean | null;
  guest_only?: boolean | null;
  day_pass_available?: boolean | null;
  official_url?: string | null;
  website_url?: string | null;
  primary_source_url?: string | null;
  secondary_source_url?: string | null;
  last_verified_date?: string | null;
  pool_components?: Record<string, number> | null;
  pool_score_0_10?: number | null;
  score_approved_by?: string | null;
  pool_type?: string | null;
  pool_size?: string | null;
  best_time?: string | null;
};

const n = (v: number | null | undefined) => (typeof v === "number" ? v : 0);

/** A shared swimming pool is the only thing that makes a hotel a pool hotel. */
export function hasConfirmedSwimmingPool(h: StatusHotel): boolean {
  if (h.has_active_pool === false) return false;
  if (h.pool_status === "no_pool") return false;
  // shared_pool_count already includes swim-up pools; swim_up_count is a subset.
  return n(h.shared_pool_count) > 0;
}

/** Mandatory core facts, in the order they are reported to editors. */
export function missingCoreFacts(h: StatusHotel): string[] {
  const missing: string[] = [];
  const strict = isCorrectionPhase(h.slug);
  if (!hasConfirmedSwimmingPool(h)) missing.push("pool category");
  if (h.indoor == null && h.outdoor == null) missing.push("indoor/outdoor");
  if (!h.official_url && !h.primary_source_url) missing.push("official source");
  if (!h.secondary_source_url) missing.push("additional source");
  if (!h.last_verified_date) missing.push("verification date");
  if (strict) {
    if (!h.heated_state || h.heated_state === "unknown") missing.push("heating status");
    if (!h.season_state || h.season_state === "unknown") missing.push("season");
    if (h.guest_only == null && h.day_pass_available == null) missing.push("guest access");
    if (!hasApprovedSubscores(h)) missing.push("editorial sub-scores");
  }
  return missing;
}

function hasApprovedSubscores(h: StatusHotel): boolean {
  const c = h.pool_components;
  if (!c) return false;
  const canonical = toCanonicalComponents(c);
  const allJudged = POOL_CRITERIA.every(({ key }) => {
    const v = Number(canonical[key]);
    return Number.isFinite(v) && v > 0;
  });
  if (!allJudged || hasIdenticalSubscores(c)) return false;
  if (isCorrectionPhase(h.slug)) return Boolean(h.score_approved_by);
  return true;
}

/** Two published values that cannot both be true. */
export function detectConflicts(h: StatusHotel, pools?: StatusPool[]): string[] {
  const conflicts: string[] = [];
  const shared = n(h.shared_pool_count);
  if (!hasConfirmedSwimmingPool(h) && (n(h.pool_count) > 0 || shared > 0))
    conflicts.push("No confirmed swimming pool but a pool count above zero");
  if (h.heated_state === "not_heated" && h.heated_pool === true)
    conflicting(conflicts, "Heating is recorded as both heated and not heated");
  if (h.heated_state === "conflicting") conflicting(conflicts, "Sources disagree about heating");
  if (h.season_state === "unknown" && h.year_round === true)
    conflicting(conflicts, "Year-round is claimed without a documented season");
  if (h.adults_only === true && h.family_friendly === true)
    conflicting(conflicts, "Marked both adults only and family friendly");
  if (h.indoor === false && h.outdoor === false && shared > 0)
    conflicting(conflicts, "A pool is recorded as neither indoor nor outdoor");
  // pool_count is the number of shared swimming pools only — spa, children's,
  // plunge, private pools and jacuzzis are always counted separately.
  if (h.pool_count != null && h.pool_count !== shared)
    conflicting(conflicts, "The pool count cannot be explained by the pool records");

  if (pools && pools.length) {
    const counts = calculatePoolCounts(pools);
    if (counts.sharedSwimmingPools !== shared)
      conflicting(conflicts, "The summary shows a different number of shared pools than the pool records");
    if (pools.some((p) => p.pool_category === "jacuzzi" && p.shared_or_private === "shared" && shared === 0 && n(h.pool_count) > 0))
      conflicting(conflicts, "A jacuzzi is counted as a swimming pool");
    if (pools.some((p) => isPrivatePool(p) && SHARED_SWIM.has(String(p.pool_category))))
      conflicting(conflicts, "A private room pool is recorded as a shared hotel pool");
    const heating = calculateHeatingStatus(pools);
    if (heating === "conflicting_heating_information")
      conflicting(conflicts, "The pool records disagree about heating");
    if (heating === "heated_pool_available" && (h.heated_state === "not_heated" || h.heated_pool === false))
      conflicting(conflicts, "Heating is recorded as both heated and not heated");
    const season = calculateSeasonStatus(pools);
    if (season.status === "conflicting")
      conflicting(conflicts, "The pool records disagree about the season");
    if (
      (season.status === "year_round_swimming_pool" ||
        season.status === "year_round_spa_pool" ||
        season.status === "mixed") &&
      h.year_round === false
    )
      conflicting(conflicts, "Year-round is recorded as both yes and no");
    // A generic plural name must not double-count a pool described elsewhere.
    const names = pools
      .map((p) => (p.pool_name ?? "").trim().toLowerCase())
      .filter((x) => x.length > 0);
    if (new Set(names).size !== names.length)
      conflicting(conflicts, "The same pool appears to be registered twice");
  }
  return conflicts;
}


function conflicting(list: string[], message: string) {
  if (!list.includes(message)) list.push(message);
}

/**
 * ONE status per hotel. Nothing else may derive or override it.
 */
export function calculateVerificationStatus(h: StatusHotel, pools?: StatusPool[]): HotelStatus {
  if (!hasConfirmedSwimmingPool(h)) {
    // No pool at all vs. "we have not looked properly yet".
    if (h.has_active_pool === false || h.pool_status === "no_pool") return "no_active_pool";
    return "research_pending";
  }
  if (detectConflicts(h, pools).length > 0) return "conflicting_data";
  if (h.qa_blocked === true) return "conflicting_data";
  if (h.verification_status === "research_pending") return "research_pending";
  const missing = missingCoreFacts(h);
  if (missing.length > 0) return "partially_verified";
  if (h.verification_status !== "verified") return "partially_verified";
  return "fully_verified";
}

export type PoolScoreStatus = "published" | "pending";
export type PoolScoreResult = {
  score: number | null;
  status: PoolScoreStatus;
  confidence: ConfidenceLevel;
  factorsUsed: number;
  availableMaximumPoints: number;
  earnedPoints: number;
  reviewCount: number;
};

const num = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * THE Pool Score function. Every page computes the score here, from the
 * approved factor points in public_hotels_view, with the rules in
 * src/lib/evidence-score.ts. Missing factors are left out, never zero.
 */
export function calculatePoolScore(h: StatusHotel): PoolScoreResult {
  const reviewCount = num(h.pool_review_count) ?? 0;
  const total = calculateTotal(
    {
      guestSentimentPoints: reviewCount >= MIN_RELEVANT_COMMENTS ? num(h.ps_sentiment_points) : null,
      heatingPoints: num(h.ps_heating_points),
      poolCountPoints: num(h.ps_pool_count_points),
      poolSizePoints: num(h.ps_pool_size_points),
      externalRecognitionPoints: num(h.ps_recognition_points),
    },
    { confirmedSharedPools: num(h.shared_pool_count) ?? 0 },
  );
  const confidence = calculateConfidence({
    factorsUsed: total.factorsUsed,
    classifiedComments: reviewCount,
    hasScore: total.scoreOutOfTen != null,
  });
  const approved = h.pool_score_approved === true;
  const published = approved && total.scoreOutOfTen != null && confidence !== "pending";
  return {
    score: published ? total.scoreOutOfTen : null,
    status: published ? "published" : "pending",
    confidence: published ? confidence : "pending",
    factorsUsed: total.factorsUsed,
    availableMaximumPoints: total.maxAvailable,
    earnedPoints: total.earnedPoints,
    reviewCount,
  };
}

/** Shorthand: the numeric Pool Score, or null when pending. */
export function poolScoreValue(h: StatusHotel): number | null {
  return calculatePoolScore(h).score;
}

/** High, medium, preliminary and early scores share one numbered ranking. */
export function isMainRankingHotel(h: StatusHotel): boolean {
  const r = calculatePoolScore(h);
  return r.score != null && hasNumberedPlace(r.confidence);
}

/**
 * The one ranking order: evidence level first (high, medium, preliminary,
 * early), then Pool Score, then relevant pool reviews, then name. The level
 * never changes the score.
 */
export function compareRanked(a: StatusHotel & { name?: string | null }, b: StatusHotel & { name?: string | null }): number {
  const ra = calculatePoolScore(a);
  const rb = calculatePoolScore(b);
  const ca = CONFIDENCE_ORDER[ra.confidence];
  const cb = CONFIDENCE_ORDER[rb.confidence];
  if (ca !== cb) return ca - cb;
  const sa = ra.score ?? -1;
  const sb = rb.score ?? -1;
  if (sb !== sa) return sb - sa;
  if (rb.reviewCount !== ra.reviewCount) return rb.reviewCount - ra.reviewCount;
  return (a.name ?? "").localeCompare(b.name ?? "");
}
export function isPreliminaryHotel(h: StatusHotel): boolean {
  const r = calculatePoolScore(h);
  return r.score != null && r.confidence === "limited";
}

export const CONFIDENCE_LABEL: Record<ConfidenceLevel, string> = {
  high: "High confidence",
  medium: "Medium confidence",
  limited: "Preliminary score",
  early: "Early score",
  pending: "Not yet scored",
};

/** "Based on 4 of 5 factors and 12 pool-specific reviews". */
export function scoreBasisSentence(r: PoolScoreResult): string {
  return `Based on ${r.factorsUsed} of 5 factors and ${plural(r.reviewCount, "pool-specific review")}`;
}

export const SCORE_PENDING_TITLE = "Not yet scored";
export const SCORE_PENDING_SENTENCE = "More pool-specific guest feedback is needed.";

/* ------------------------------------------------------------------ */
/* Display gate for public hotel lists                                 */
/* ------------------------------------------------------------------ */

/** Values that mean "we do not know" — never shown, never scored as zero. */
export function isMissingValue(v: unknown): boolean {
  if (v == null) return true;
  if (typeof v === "number") return !Number.isFinite(v);
  if (typeof v === "string") {
    const t = v.trim().toLowerCase();
    return t === "" || t === "unknown" || t === "not verified" || t === "n/a" || t === "null" || t === "undefined" || t === "-" || t === "—";
  }
  if (Array.isArray(v)) return v.length === 0;
  return false;
}

/** Problems that make a pool description unfit for a hotel card. */
export function poolSummaryIssues(text: string | null | undefined): string[] {
  const t = (text ?? "").trim();
  const issues: string[] = [];
  if (t.length < 30) issues.push("tooShort");
  if (t.length > 180) issues.push("tooLong");
  if (/\b(\w+)\s+\1\b/i.test(t)) issues.push("repeatedWord");
  if (/,\s*,/.test(t)) issues.push("doubleComma");
  if (/ {2,}/.test(t)) issues.push("doubleSpace");
  if (t && !/[.!?…)"”]$/.test(t)) issues.push("unfinishedSentence");
  return issues;
}

/**
 * Card description: the longest run of whole sentences from the editorial
 * text that fits in 180 characters. Null when no sentence fits.
 */
export function cardPoolSummary(h: { why_included?: string | null; editorial_notes?: string | null }): string | null {
  const src = cleanPublicText(h.why_included ?? h.editorial_notes ?? "");
  if (!src) return null;
  const sentences = src.match(/[^.!?]+[.!?]+["”)]?/g) ?? [src.endsWith(".") ? src : `${src}.`];
  let out = "";
  for (const raw of sentences) {
    const next = (out + " " + raw.trim()).trim();
    if (next.length > CARD_SUMMARY_MAX) break;
    out = next;
  }
  return out || null;
}

export const CARD_SUMMARY_MAX = 140;

/**
 * Tidies visitor-facing text: all-caps becomes sentence case, repeated words
 * ("view view", "pool pool"), double spaces and double commas are removed.
 */
export function cleanPublicText(text: string): string {
  let t = text.replace(/\s+/g, " ").trim();
  if (!t) return "";
  const letters = t.replace(/[^A-Za-z]/g, "");
  if (letters.length > 8 && letters === letters.toUpperCase()) {
    t = t.toLowerCase().replace(/(^|[.!?]\s+)([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
  }
  t = t
    .replace(/\s*·\s*/g, ", ")
    .replace(/;\s*/g, ", ")
    .replace(/\b(\w+)(\s+\1\b)+/gi, "$1")
    .replace(/,\s*,+/g, ",")
    .replace(/\s+([,.])/g, "$1")
    .replace(/ {2,}/g, " ")
    .trim();
  return t;
}

/** "1 pool review", "3 pool reviews". */
export function plural(count: number, word: string, pluralWord = `${word}s`): string {
  return `${count} ${count === 1 ? word : pluralWord}`;
}

/** Hotels whose shared-pool count is hidden until checked by hand (temporary). */
export const HIDE_POOL_COUNT_SLUGS = new Set(["avra-imperial-hotel"]);
export function hidesPoolCount(slug?: string | null): boolean {
  return Boolean(slug && HIDE_POOL_COUNT_SLUGS.has(slug));
}

/** The one visitor-facing status label, shown once per card and under the score. */
export function primaryStatusLabel(h: StatusHotel, pools?: StatusPool[]): string {
  const status = calculateVerificationStatus(h, pools);
  if (status === "no_active_pool" || status === "conflicting_data") return STATUS_COPY[status].label;
  const r = calculatePoolScore(h);
  if (r.score == null) return "Not yet scored";
  return CONFIDENCE_LABEL[r.confidence];
}

/** Fact keys whose published values contradict each other — never shown. */
export function conflictingFactKeys(h: StatusHotel, pools?: StatusPool[]): Set<string> {
  const keys = new Set<string>();
  const shared = n(h.shared_pool_count);
  if ((h.heated_state === "not_heated" && h.heated_pool === true) || h.heated_state === "conflicting") keys.add("heated");
  if (h.season_state === "unknown" && h.year_round === true) keys.add("season");
  if (h.adults_only === true && h.family_friendly === true) keys.add("audience");
  if (h.pool_count != null && h.pool_count !== shared) keys.add("count");
  if (pools && pools.length) {
    if (calculatePoolCounts(pools).sharedSwimmingPools !== shared) keys.add("count");
    const heating = calculateHeatingStatus(pools);
    if (heating === "conflicting_heating_information" ||
      (heating === "heated_pool_available" && (h.heated_state === "not_heated" || h.heated_pool === false))) keys.add("heated");
    const season = calculateSeasonStatus(pools);
    if (season.status === "conflicting" ||
      ((season.status === "year_round_swimming_pool" || season.status === "year_round_spa_pool" || season.status === "mixed") && h.year_round === false)) keys.add("season");
  }
  return keys;
}

type FactHotel = StatusHotel & { pool_type?: string | null; pool_size?: string | null };

/** Confirmed pool facts in priority order; unknown or conflicting facts are skipped. */
export function poolFacts(h: FactHotel, pools?: StatusPool[]): { key: string; label: string; value: string }[] {
  const bad = conflictingFactKeys(h, pools);
  const out: { key: string; label: string; value: string }[] = [];
  const type = (h.pool_type ?? "").toLowerCase();
  if (!bad.has("heated") && (h.heated_state === "heated" || h.heated_pool === true)) out.push({ key: "heated", label: "Heating", value: "Heated" });
  if (!bad.has("heated") && h.heated_state === "not_heated") out.push({ key: "heated", label: "Heating", value: "Not heated" });
  const io = h.indoor && h.outdoor ? "Indoor + outdoor" : h.indoor ? "Indoor" : h.outdoor ? "Outdoor" : null;
  if (io) out.push({ key: "io", label: "Setting", value: io });
  const shared = n(h.shared_pool_count);
  if (!bad.has("count") && !hidesPoolCount(h.slug) && shared > 0) out.push({ key: "count", label: "Shared pools", value: plural(shared, "shared pool") });
  const feature = /rooftop/.test(type) ? "Rooftop" : /infinity/.test(type) ? "Infinity" : /beach/.test(type) ? "Beachfront" : null;
  if (feature) out.push({ key: "feature", label: "Type", value: feature });
  const size = publicValue(h.pool_size);
  if (size) out.push({ key: "size", label: "Pool size", value: size });
  if (/view/.test(type)) {
    const m = type.match(/(sea|ocean|city|mountain|garden|lake)[ -]view/);
    if (m && m[1]) out.push({ key: "view", label: "View", value: `${m[1][0]!.toUpperCase()}${m[1].slice(1)} view` });
  }
  if (!bad.has("season") && (h.season_state === "year_round" || h.year_round === true)) out.push({ key: "season", label: "Season", value: "Year-round" });
  if (!bad.has("audience")) {
    if (h.adults_only === true) out.push({ key: "audience", label: "Guests", value: "Adults-only" });
    else if (h.family_friendly === true) out.push({ key: "audience", label: "Guests", value: "Family-friendly" });
  }
  return out;
}

/** Up to four facts for a ranking card. */
export function cardFacts(h: FactHotel, pools?: StatusPool[]): string[] {
  return poolFacts(h, pools).filter((f) => f.key !== "size").slice(0, 4).map((f) => f.value);
}

/** Up to six key facts for the hotel profile. */
export function keyFacts(h: FactHotel, pools?: StatusPool[]) {
  const order = ["heated", "io", "count", "size", "season", "view"];
  const all = poolFacts(h, pools);
  return order.flatMap((k) => all.filter((f) => f.key === k)).slice(0, 6);
}

type DisplayHotel = StatusHotel & {
  name?: string | null;
  city?: string | null;
  city_slug?: string | null;
  country?: string | null;
  official_url?: string | null;
  primary_source_url?: string | null;
  hero_photo_url?: string | null;
  cover_image_url?: string | null;
  photo_urls?: string[] | null;
  why_included?: string | null;
  editorial_notes?: string | null;
  pool_size?: string | null;
  pool_type?: string | null;
  pool_opening_hours?: string | null;
};

/** Relevant pool facts we actually know (never counting unknowns). */
export function knownPoolFactCount(h: DisplayHotel): number {
  let n = 0;
  if ((h.shared_pool_count ?? 0) > 0) n++;
  if (h.heated_state === "heated" || h.heated_state === "not_heated") n++;
  if (h.season_state && h.season_state !== "unknown") n++;
  if (!isMissingValue(h.pool_size) && publicValue(h.pool_size) != null) n++;
  if (!isMissingValue(h.pool_type) && publicValue(h.pool_type) != null) n++;
  if (h.indoor === true || h.outdoor === true) n++;
  if (!isMissingValue(h.pool_opening_hours)) n++;
  return n;
}

export function canDisplayHotel(h: DisplayHotel): { canDisplay: boolean; missingFields: string[] } {
  const missing: string[] = [];
  if (isMissingValue(h.name)) missing.push("name");
  if (isMissingValue(h.city) && isMissingValue(h.city_slug)) missing.push("destination");
  if (isMissingValue(h.country)) missing.push("country");
  if (isMissingValue(h.official_url) && isMissingValue(h.primary_source_url)) missing.push("officialSource");
  const images = [h.hero_photo_url, ...(h.photo_urls ?? []), h.cover_image_url].filter(
    (u): u is string => typeof u === "string" && /^https?:\/\//.test(u.trim()),
  );
  if (images.length === 0) missing.push("heroImage");
  const summary = cardPoolSummary(h);
  if (!summary || poolSummaryIssues(summary).length > 0) missing.push("poolSummary");
  if ((h.shared_pool_count ?? 0) < 1) missing.push("sharedPool");
  if (knownPoolFactCount(h) < 2) missing.push("poolFacts");
  return { canDisplay: missing.length === 0, missingFields: missing };
}

export type PublicationResult = {
  status: HotelStatus;
  score: number | null;
  errors: string[];
  warnings: string[];
  can_publish: boolean;
  can_index: boolean;
  can_rank: boolean;
  in_sitemap: boolean;
  missing: string[];
};

/** ONE gate for publishing, indexing, ranking and sitemap inclusion. */
export function validateHotelForPublication(
  h: StatusHotel,
  pools?: StatusPool[],
): PublicationResult {
  const status = calculateVerificationStatus(h, pools);
  const score = poolScoreValue(h);
  const missing = missingCoreFacts(h);
  const errors: string[] = [...detectConflicts(h, pools)];
  const warnings: string[] = [];


  if (!hasConfirmedSwimmingPool(h) && h.ranking_eligible === true)
    errors.push("Hotel without a confirmed pool is still ranking eligible");
  if (status === "fully_verified" && missing.length > 0)
    errors.push(`Fully verified but missing: ${missing.join(", ")}`);
  if (h.pool_components && hasIdenticalSubscores(h.pool_components))
    errors.push("All five sub-scores are identical default values");
  // Location sanity: no data from another city or country may be published.
  errors.push(...detectLocationIssues(h as Parameters<typeof detectLocationIssues>[0]));
  if (h.pool_size != null && publicValue(h.pool_size) == null)
    errors.push("Pool size is empty, zero or a placeholder");
  if (!h.official_url && !h.primary_source_url) errors.push("No official source");
  if (!h.last_verified_date) errors.push("No verification date");
  else if (h.last_verified_date > new Date().toISOString().slice(0, 10))
    errors.push("Verification date is in the future");
  // Nothing raw ever reaches a page: a stored placeholder is a blocking error.
  for (const [label, raw] of [
    ["Pool type", h.pool_type],
    ["Pool size", h.pool_size],
    ["Best time", h.best_time],
  ] as const) {
    if (raw != null && String(raw).trim() !== "" && publicValue(raw) === null)
      errors.push(`${label} contains a placeholder value`);
  }


  for (const m of missing) if (!errors.some((e) => e.includes(m))) warnings.push(`Missing ${m}`);

  const can_publish = errors.length === 0 || status === "no_active_pool";
  const can_index = status === "fully_verified" && errors.length === 0;
  const can_rank = can_index && hasConfirmedSwimmingPool(h) && h.ranking_eligible !== false;

  return {
    status,
    score,
    errors,
    warnings,
    can_publish,
    can_index,
    can_rank,
    in_sitemap: can_index,
    missing,
  };
}

/** The only visitor-facing status wording allowed on the site. */
export const STATUS_COPY: Record<HotelStatus, { label: string; sentence: string }> = {
  fully_verified: {
    label: "Fully verified",
    sentence:
      "Core pool details confirmed through the hotel's official material and at least one additional reliable source.",
  },
  partially_verified: {
    label: "Partially verified",
    sentence:
      "The swimming pool is confirmed, but some practical details are still being checked. No Pool Score is published yet.",
  },
  research_pending: {
    label: "Research pending",
    sentence: "We are still researching this property. No Pool Score is published yet.",
  },
  conflicting_data: {
    label: "Conflicting information",
    sentence:
      "Some available sources provide conflicting pool information. This profile is temporarily excluded from rankings.",
  },
  no_active_pool: {
    label: "No confirmed swimming pool",
    sentence:
      "This hotel does not currently have a confirmed swimming pool and is not included in Best Pool Hotels rankings.",
  },
};

export const SCORE_PENDING_LABEL = "Not yet scored";

/** The summary heating state (from the pool records) mapped to the one status. */
export function heatingStatusFromState(state?: string | null): HeatingStatus {
  if (state === "heated") return "heated_pool_available";
  if (state === "not_heated") return "no_heated_pool";
  if (state === "conflicting") return "conflicting_heating_information";
  return "heating_not_confirmed";
}

/** Heating, derived from the pool records only — never guessed. */
export function heatingLabel(state?: string | null): string {
  return HEATING_COPY[heatingStatusFromState(state)];
}

export function seasonLabel(state?: string | null): string {
  if (state === "year_round") return "Open year-round";
  if (state === "seasonal") return "Seasonal opening";
  if (state === "conflicting") return "Season information conflicting";
  return "Season not confirmed";
}

/** Per-category counts written as one readable sentence. */
export function describePoolCounts(h: StatusHotel): string | null {
  const parts: string[] = [];
  const add = (count: number, one: string, many: string) => {
    if (count > 0) parts.push(`${count} ${count === 1 ? one : many}`);
  };
  const sharedTotal = n(h.shared_pool_count);
  const swimUp = Math.min(n(h.swim_up_count), sharedTotal);
  if (sharedTotal > 0) {
    // swim-up pools are part of the shared total, never an extra pool
    const suffix =
      swimUp > 0
        ? ` (${swimUp === sharedTotal ? (swimUp === 1 ? "a swim-up pool" : "all swim-up pools") : `${swimUp} of them swim-up`})`
        : "";
    parts.push(
      `${sharedTotal} ${sharedTotal === 1 ? "shared swimming pool" : "shared swimming pools"}${suffix}`,
    );
  }
  add(n(h.kids_pool_count), "children's pool", "children's pools");
  add(n(h.plunge_pool_count), "plunge pool", "plunge pools");
  add(n(h.spa_pool_count), "spa pool", "spa pools");
  add(n(h.jacuzzi_count), "jacuzzi", "jacuzzis");
  let text =
    parts.length > 1
      ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
      : (parts[0] ?? "");
  if (n(h.private_pool_count) > 0) {
    text = text
      ? `${text}, plus private pools in selected room categories`
      : "Private pools in selected room categories";
  }
  if (!text) return null;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** Shown instead of a value we cannot vouch for. Never show a guessed number. */
export const NOT_VERIFIED_LABEL = "Not verified";
export const UNAVAILABLE_LABEL = "Information unavailable";
const ZERO_MEASURE = /^0+([.,]0+)?\s*(m|m2|m²|sqm|metres|meters|ft|%)?$/i;

/** Canonical English country names; every page uses the same spelling. */
export const COUNTRY_NAMES: Record<string, string> = {
  spanien: "Spain", "españa": "Spain", espana: "Spain", spain: "Spain",
  usa: "United States", us: "United States", "united states": "United States",
  uk: "United Kingdom", "united kingdom": "United Kingdom",
  greece: "Greece", grekland: "Greece", france: "France", frankrike: "France",
  australia: "Australia", australien: "Australia", thailand: "Thailand",
};
export function normalizeCountry(c: string | null | undefined): string | null {
  const t = (c ?? "").trim();
  if (!t) return null;
  return COUNTRY_NAMES[t.toLowerCase()] ?? t;
}

/** Approximate city centres; a hotel must lie within reach of its own city. */
const CITY_CENTRES: Record<string, { lat: number; lng: number; km: number; country: string }> = {
  barcelona: { lat: 41.39, lng: 2.17, km: 40, country: "Spain" },
  malaga: { lat: 36.72, lng: -4.42, km: 80, country: "Spain" },
  mallorca: { lat: 39.6, lng: 2.95, km: 90, country: "Spain" },
  "gran-canaria": { lat: 27.92, lng: -15.6, km: 60, country: "Spain" },
  crete: { lat: 35.24, lng: 24.8, km: 180, country: "Greece" },
  paris: { lat: 48.86, lng: 2.35, km: 40, country: "France" },
  london: { lat: 51.51, lng: -0.13, km: 50, country: "United Kingdom" },
  "new-york": { lat: 40.75, lng: -73.98, km: 50, country: "United States" },
  "los-angeles": { lat: 34.05, lng: -118.3, km: 80, country: "United States" },
  sydney: { lat: -33.87, lng: 151.21, km: 60, country: "Australia" },
  bangkok: { lat: 13.75, lng: 100.52, km: 50, country: "Thailand" },
};
const slugify = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Data that belongs to another city or country, or a mismatched city name. */
export function detectLocationIssues(h: {
  city?: string | null; city_slug?: string | null; country?: string | null;
  latitude?: number | null; longitude?: number | null;
}): string[] {
  const out: string[] = [];
  if (!h.city || !h.city_slug) return out;
  if (slugify(h.city) !== h.city_slug) out.push(`City "${h.city}" does not match its destination page "${h.city_slug}"`);
  const ref = CITY_CENTRES[h.city_slug];
  const country = normalizeCountry(h.country);
  if (ref && country && ref.country !== country) out.push(`Country "${h.country}" does not belong to ${h.city}`);
  if (country && h.country && country !== h.country.trim()) out.push(`Country spelled "${h.country}" instead of "${country}"`);
  if (ref && typeof h.latitude === "number" && typeof h.longitude === "number") {
    const R = 6371, toR = Math.PI / 180;
    const dLat = (h.latitude - ref.lat) * toR, dLng = (h.longitude - ref.lng) * toR;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(ref.lat * toR) * Math.cos(h.latitude * toR) * Math.sin(dLng / 2) ** 2;
    const km = 2 * R * Math.asin(Math.sqrt(a));
    if (km > ref.km) out.push(`Location is ${Math.round(km)} km from ${h.city} — data may belong to another city`);
  }
  return out;
}

const PLACEHOLDERS = new Set([
  "tbd",
  "tba",
  "placeholder",
  "lorem ipsum",
  "0",
  "unknown",
  "n/a",
  "na",
  "none",
  "null",
  "undefined",
  "nan",
  "not discernible",
  "cannot be determined",
  "no information available",
  "best n/a",
  "best unknown",
  "-",
  "—",
]);

/** Nothing raw or empty reaches a page: returns null instead. */
export function publicValue(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "number") {
    // 0 is never a published fact (e.g. "0 m" pool, 0 pools on a pool hotel).
    if (!Number.isFinite(value) || value <= 0) return null;
    return String(Math.round(value * 10) / 10);
  }
  const text = String(value).trim();
  if (!text) return null;
  if (PLACEHOLDERS.has(text.toLowerCase())) return null;
  if (ZERO_MEASURE.test(text)) return null;
  if (/^best\s+(n\/a|unknown|null)$/i.test(text)) return null;
  return text;
}

/** 5.0990195… m → "approximately 5.1 m" */
export function formatMetres(value: number | null | undefined): string | null {
  if (value == null || !Number.isFinite(value) || value <= 0) return null;
  return `approximately ${Math.round(value * 10) / 10} m`;
}

export type HotelDisplayWarning =
  | "missing_hero_image"
  | "missing_pool_summary"
  | "missing_pool_score"
  | "missing_confidence"
  | "conflicting_pool_count"
  | "conflicting_heating";

/**
 * Presentation-only checks. Used to hide uncertain fields — never to change
 * hotel data.
 */
export function getHotelDisplayWarnings(
  h: DisplayHotel,
  pools?: StatusPool[],
): { warnings: HotelDisplayWarning[] } {
  const warnings: HotelDisplayWarning[] = [];
  const images = [h.hero_photo_url, ...(h.photo_urls ?? []), h.cover_image_url].filter(
    (u): u is string => typeof u === "string" && /^https?:\/\//.test(u.trim()),
  );
  if (images.length === 0) warnings.push("missing_hero_image");
  const summary = cardPoolSummary(h);
  if (!summary || poolSummaryIssues(summary).length > 0) warnings.push("missing_pool_summary");
  const r = calculatePoolScore(h);
  if (r.score == null) warnings.push("missing_pool_score");
  else if (!r.confidence || r.confidence === "pending") warnings.push("missing_confidence");
  const bad = conflictingFactKeys(h, pools);
  if (bad.has("count")) warnings.push("conflicting_pool_count");
  if (bad.has("heated")) warnings.push("conflicting_heating");
  return { warnings };
}

/** Scoring factors that calculatePoolScore leaves out for this hotel (labels from the config). */
export function missingScoreFactors(h: StatusHotel): string[] {
  const reviews = num(h.pool_review_count) ?? 0;
  const present: Record<string, boolean> = {
    guestSentimentPoints: reviews >= MIN_RELEVANT_COMMENTS && num(h.ps_sentiment_points) != null,
    heatingPoints: num(h.ps_heating_points) != null,
    poolCountPoints: num(h.ps_pool_count_points) != null,
    poolSizePoints: num(h.ps_pool_size_points) != null,
    externalRecognitionPoints: num(h.ps_recognition_points) != null,
  };
  return POOL_SCORE_CRITERIA.filter((f) => !present[f.key]).map((f) => f.label);
}

export type QualityStatus = "High" | "Medium" | "Preliminary" | "Early" | "Pending";
export function qualityStatus(h: StatusHotel): QualityStatus {
  const r = calculatePoolScore(h);
  if (r.score == null) return "Pending";
  if (r.confidence === "early") return "Early";
  return r.confidence === "high" ? "High" : r.confidence === "medium" ? "Medium" : "Preliminary";
}

/** One recommended next step for the editor (priority order from the pool-quality brief). */
export function poolQualityNextAction(h: StatusHotel, heroOk: boolean): string {
  const r = calculatePoolScore(h);
  const status = qualityStatus(h);
  if (!heroOk) return "Fix hero image";
  if (r.reviewCount < 3) return "Add pool-specific reviews";
  if (r.reviewCount <= 7) return "Add reviews to reach Medium confidence";
  if (r.factorsUsed < 4) return "Verify another scoring factor";
  if (status === "Medium" || status === "High") return "No urgent action";
  return "Review hotel data";
}

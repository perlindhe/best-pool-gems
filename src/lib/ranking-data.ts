import type { CanonicalHotel, HotelFilters } from "@/server/canonical-hotels.server";

export const DISCOVERY_FILTERS = [
  { label: "Heated pools", search: { heated: true } },
  { label: "Rooftop pools", search: { rooftop: true } },
  { label: "Infinity pools", search: { infinity: true } },
  { label: "Indoor pools", search: { indoor: true } },
  { label: "Family-friendly", search: { familyFriendly: true } },
] as const;

/** Input is already gated and sorted by listCanonicalHotels; never rescore here. */
export function rankingFacets(hotels: CanonicalHotel[]) {
  const map = new Map<string, { city: string; city_slug: string; country: string; count: number }>();
  for (const h of hotels) {
    const current = map.get(h.city_slug);
    if (current) current.count += 1;
    else map.set(h.city_slug, { city: h.city, city_slug: h.city_slug, country: h.country, count: 1 });
  }
  return {
    cities: Array.from(map.values()).sort((a, b) => b.count - a.count),
    maxScore: hotels.reduce((max, h) => Math.max(max, h.pool_score_0_10 ?? 0), 0),
  };
}

export function homeRankingData(hotels: CanonicalHotel[]) {
  // Match the previous top-list verifiedOnly filter without a second fetch.
  const top = hotels.filter((h) => h.editorial_status === "published").slice(0, 6);
  const total = hotels.filter((h) => h.editorial_status === "published").length;
  const filters = DISCOVERY_FILTERS.filter((f) => hotels.some((h) => {
    if ("heated" in f.search) return h.heated_state === "heated";
    if ("rooftop" in f.search) return h.rooftop === true;
    if ("infinity" in f.search) return h.infinity === true;
    if ("indoor" in f.search) return h.indoor === true;
    return h.family_friendly === true;
  })).map((f) => f.label);
  return { top, total, cities: rankingFacets(hotels).cities.slice(0, 8), filters };
}

export function rankingPageData(hotels: CanonicalHotel[], filters: HotelFilters) {
  const selected = filters.city ? hotels.filter((h) => h.city_slug === filters.city) : hotels;
  const from = filters.offset ?? 0;
  const page = typeof filters.limit === "number" ? selected.slice(from, from + filters.limit) : selected;
  return { hotels: page, total: selected.length, ...rankingFacets(hotels) };
}
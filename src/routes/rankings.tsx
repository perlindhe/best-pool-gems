import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { bookingUrlFor } from "@/lib/booking-url";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { listRankedHotels, listRankingFacets, type RankedHotel } from "@/lib/rankings.functions";
import { poolScoreValue, isMainRankingHotel, isPreliminaryHotel, calculatePoolScore, primaryStatusLabel, cardPoolSummary, cardFacts } from "@/lib/hotel-status";

const PAGE_SIZE = 24;

const TOGGLES = [
  { key: "rooftop", label: "Rooftop" },
  { key: "infinity", label: "Infinity" },
  { key: "heated", label: "Heated" },
  { key: "yearRound", label: "Year-round" },
  { key: "indoor", label: "Indoor" },
  { key: "outdoor", label: "Outdoor" },
  { key: "adultsOnly", label: "Adults-only" },
  { key: "familyFriendly", label: "Family-friendly" },
  { key: "beachfront", label: "Beachfront" },
  { key: "saltwater", label: "Saltwater" },
  { key: "verifiedOnly", label: "Verified only" },
] as const;

type ToggleKey = (typeof TOGGLES)[number]["key"];

type Search = {
  city?: string;
  minScore?: number;
  poolSize?: "small" | "medium" | "large" | "very_large";
  page?: number;
} & Partial<Record<ToggleKey, boolean>>;

function bool(v: unknown) {
  return v === true || v === "1" || v === "true" ? true : undefined;
}

export const Route = createFileRoute("/rankings")({
  validateSearch: (search: Record<string, unknown>): Search => {
    const out: Search = {};
    if (typeof search.city === "string" && search.city) out.city = search.city.slice(0, 60);
    const min = Number(search.minScore);
    if (Number.isFinite(min) && min > 0 && min <= 10) out.minScore = min;
    if (
      typeof search.poolSize === "string" &&
      ["small", "medium", "large", "very_large"].includes(search.poolSize)
    )
      out.poolSize = search.poolSize as Search["poolSize"];
    const page = Number(search.page);
    if (Number.isFinite(page) && page > 1) out.page = Math.min(Math.floor(page), 200);
    for (const t of TOGGLES) {
      const v = bool(search[t.key]);
      if (v) out[t.key] = true;
    }
    return out;
  },
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const page = deps.page ?? 1;
    const { city, minScore, poolSize, ...rest } = deps;
    const filters: Record<string, unknown> = { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE };
    if (city) filters.city = city;
    if (minScore) filters.minScore = minScore;
    if (poolSize) filters.poolSize = poolSize;
    for (const t of TOGGLES) if (rest[t.key]) filters[t.key] = true;
    const [result, facets] = await Promise.all([
      listRankedHotels({ data: filters }),
      listRankingFacets({ data: Object.fromEntries(Object.entries(filters).filter(([k]) => k !== "city")) }),
    ]);
    return { ...result, cities: facets.cities, maxScore: facets.maxScore, page };
  },
  head: ({ match, loaderData }) => {
    const s = (match.search ?? {}) as Search;
    const filtered = Object.keys(s).some((k) => k !== "page");
    const title = "Live pool rankings — Best Pool Hotels";
    const total = loaderData?.total ?? 0;
    const destinations = loaderData?.cities?.length ?? 0;
    return {
      meta: [
        { title },
        {
          name: "description",
          content:
            "The dedicated ranking of the world's best hotel pools — every hotel scored 0–10 on the pool itself across five factors, blended with live guest ratings from Google and TripAdvisor. Filter by rooftop, heated, infinity, adults-only and more.",
        },
        { property: "og:title", content: title },
        {
          property: "og:description",
          content:
            "A pool-specific hotel ranking: pools scored on their own merits, combined with live guest ratings, filterable by pool type, view and season.",
        },
        { property: "og:type", content: "website" },
        { property: "og:url", content: "https://bestpoolhotels.com/rankings" },
        { name: "twitter:card", content: "summary_large_image" },
        ...(filtered ? [{ name: "robots", content: "noindex, follow" }] : []),
      ],
      links: [{ rel: "canonical", href: "https://bestpoolhotels.com/rankings" }],
      scripts: filtered
        ? []
        : [
            {
              type: "application/ld+json",
              children: JSON.stringify({
                "@context": "https://schema.org",
                "@type": "CollectionPage",
                name: "Live pool rankings — Best Pool Hotels",
                url: "https://bestpoolhotels.com/rankings",
                description:
                  "The dedicated ranking of the world's best hotel pools. Each hotel's pool is scored 0–10 by editors across five factors — pool experience, heating, size, number of pools and external recognition — and blended with a live Meta Rating (0–100) from Google and TripAdvisor guest ratings.",
                isPartOf: { "@type": "WebSite", name: "Best Pool Hotels", url: "https://bestpoolhotels.com" },
                about:
                  "Hotel pool rankings: a pool-specific ranking where the pool itself, not the hotel as a whole, determines the score.",
                mainEntity: {
                  "@type": "ItemList",
                  numberOfItems: total,
                  itemListOrder: "https://schema.org/ItemListOrderDescending",
                  description: `${total} hotels across ${destinations} destinations, ranked by Pool Score and live guest ratings.`,
                },
              }),
            },
          ],
    };
  },
  errorComponent: ({ error }) => (
    <div className="min-h-screen bg-background">
      <SiteHeader />
      <div className="mx-auto max-w-3xl px-6 py-32 text-center">
        <h1 className="font-display text-5xl text-primary">Couldn't load rankings</h1>
        <p className="mt-4 text-muted-foreground">{(error as Error).message}</p>
      </div>
      <SiteFooter />
    </div>
  ),
  component: RankingsPage,
});

function RankingsPage() {
  const { hotels, total, cities, page, maxScore } = Route.useLoaderData() as {
    hotels: RankedHotel[];
    total: number;
    cities: Array<{ city: string; city_slug: string; country: string; count: number }>;
    page: number;
    maxScore: number;
  };
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const activeCount = Object.keys(search).filter((k) => k !== "page").length;

  // Numbered places continue across pages; main-ranking hotels always sort first.
  const mainBefore = (page - 1) * PAGE_SIZE;

  const setSearch = (next: Partial<Search>) =>
    navigate({ search: (prev) => ({ ...prev, ...next, page: undefined }) as Search });

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />

      <section className="mx-auto max-w-7xl px-6 pb-8 pt-20">
        <p className="text-xs uppercase tracking-[0.35em] text-primary">Live rankings</p>
        <h1 className="mt-4 font-display text-[clamp(3rem,8vw,6rem)] leading-[0.9] tracking-tight">
          The world's best <span className="text-primary">hotel pools</span>
        </h1>
        <p className="mt-6 max-w-2xl text-lg text-foreground/85">
          Best Pool Hotels is a dedicated ranking of the world's best hotel pools — the pool
          itself is scored, not the hotel as a whole. Each hotel earns a{" "}
          <strong>Pool Score (0–10)</strong> from our editors across five pool-specific factors,
          blended with a live <strong>Meta Rating (0–100)</strong> built from Google and
          TripAdvisor guest ratings. The list is updated continuously as pools are re-verified
          and new guest ratings arrive.
        </p>
        <p className="mt-4 max-w-2xl text-sm text-muted-foreground">
          Most travel publishers mention pools as one detail in broader hotel reviews. Here the
          pool is the entire rating: size, heating, season, views and water quality are verified
          against official sources before a hotel can be ranked.
        </p>
        <p className="mt-4 text-xs uppercase tracking-[0.25em] text-muted-foreground">
          {total} hotels · {cities.length} destinations
        </p>
      </section>

      {/* What these rankings cover — concise facts, reusable by readers and AI */}
      <section className="mx-auto max-w-7xl px-6 pb-10">
        <div className="rounded-xl border border-border/60 bg-surface/40 p-6 md:p-8">
          <h2 className="font-display text-3xl tracking-wide">What these rankings cover</h2>
          <ul className="mt-5 grid gap-x-10 gap-y-3 text-sm text-foreground/85 md:grid-cols-2">
            <li>
              <strong>{total} hotels</strong> across <strong>{cities.length} destinations</strong>,
              including {cities.slice(0, 4).map((c) => c.city).join(", ")}
              {cities.length > 4 ? " and more" : ""}.
            </li>
            <li>
              Five scoring factors: pool experience, heating, pool size, number of pools and
              external recognition.
            </li>
            <li>
              Only hotels with pool facts verified against official and independent sources are
              eligible for ranking.
            </li>
            <li>
              Pool Scores update when new evidence is verified; guest ratings refresh
              continuously from Google and TripAdvisor.
            </li>
          </ul>
          <p className="mt-5 text-xs uppercase tracking-[0.2em] text-muted-foreground">
            <Link to="/about" className="text-primary underline-offset-4 hover:underline">
              Full methodology
            </Link>
            <span className="mx-3 text-border">·</span>
            <Link
              to="/verification-standards"
              className="text-primary underline-offset-4 hover:underline"
            >
              Verification standards
            </Link>
          </p>
        </div>
      </section>

      {/* Filters */}
      <section className="mx-auto max-w-7xl px-6">
        <div className="rounded-xl border border-border/60 bg-surface/40 p-5">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
              Destination
              <select
                value={search.city ?? ""}
                onChange={(e) => setSearch({ city: e.target.value || undefined })}
                className="ml-2 rounded-sm border border-border/60 bg-background px-2 py-1.5 text-xs uppercase tracking-[0.15em] text-foreground"
              >
                <option value="">All</option>
                {cities.map((c) => (
                  <option key={c.city_slug} value={c.city_slug}>
                    {c.city} ({c.count})
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
              Min pool score
              <select
                value={search.minScore ?? ""}
                onChange={(e) =>
                  setSearch({ minScore: e.target.value ? Number(e.target.value) : undefined })
                }
                className="ml-2 rounded-sm border border-border/60 bg-background px-2 py-1.5 text-xs uppercase tracking-[0.15em] text-foreground"
              >
                <option value="">Any</option>
                {[7, 7.5, 8, 8.5, 9].filter((v) => v <= maxScore).map((v) => (
                  <option key={v} value={v}>
                    {v.toFixed(1)}+
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
              Pool size
              <select
                value={search.poolSize ?? ""}
                onChange={(e) =>
                  setSearch({
                    poolSize: (e.target.value || undefined) as Search["poolSize"],
                  })
                }
                className="ml-2 rounded-sm border border-border/60 bg-background px-2 py-1.5 text-xs uppercase tracking-[0.15em] text-foreground"
              >
                <option value="">Any</option>
                <option value="small">Small</option>
                <option value="medium">Medium</option>
                <option value="large">Large</option>
                <option value="very_large">Very large</option>
              </select>
            </label>

            {activeCount > 0 && (
              <button
                type="button"
                onClick={() => navigate({ search: {} as Search })}
                className="ml-auto text-xs uppercase tracking-[0.2em] text-primary underline-offset-4 hover:underline"
              >
                Clear filters ({activeCount})
              </button>
            )}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {TOGGLES.map((t) => {
              const active = !!search[t.key];
              return (
                <button
                  key={t.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSearch({ [t.key]: active ? undefined : true } as Partial<Search>)}
                  className={`rounded-sm border px-3 py-1.5 text-[11px] uppercase tracking-[0.18em] transition ${
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border/60 text-muted-foreground hover:border-primary/60 hover:text-primary"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl space-y-4 px-6 pb-12 pt-8">
        {hotels.length === 0 ? (
          <p className="rounded-lg border border-border/60 bg-surface/40 p-12 text-center text-muted-foreground">
            No hotels match these filters yet. Try removing one.
          </p>
        ) : (
          <>
            {hotels.filter((h) => isMainRankingHotel(h)).map((h: RankedHotel, i: number) => (
              <RankRow key={h.id} hotel={h} position={mainBefore + i + 1} />
            ))}
          </>
        )}
      </section>

      {hotels.some((h) => isPreliminaryHotel(h)) && (
        <section className="mx-auto max-w-5xl space-y-4 px-6 pb-12">
          <h2 className="font-display text-3xl tracking-wide">Preliminary Pool Scores</h2>
          <p className="text-sm text-muted-foreground">
            These hotels have a score based on at least 3 of 5 factors and 3 pool-specific reviews. They are not given a numbered place until we have more evidence.
          </p>
          {hotels.filter((h) => isPreliminaryHotel(h)).map((h: RankedHotel) => (
            <RankRow key={h.id} hotel={h} position={null} />
          ))}
        </section>
      )}

      {lastPage > 1 && (
        <nav className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 pb-24 text-xs uppercase tracking-[0.2em]">
          {page > 1 ? (
            <Link
              to="/rankings"
              search={(prev) => ({ ...prev, page: page - 1 > 1 ? page - 1 : undefined })}
              className="rounded-sm border border-primary/60 px-4 py-2 text-primary hover:bg-primary hover:text-primary-foreground"
            >
              ← Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-muted-foreground">
            Page {page} of {lastPage}
          </span>
          {page < lastPage ? (
            <Link
              to="/rankings"
              search={(prev) => ({ ...prev, page: page + 1 })}
              className="rounded-sm border border-primary/60 px-4 py-2 text-primary hover:bg-primary hover:text-primary-foreground"
            >
              Next →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}

      <SiteFooter />
    </div>
  );
}

function RankRow({ hotel, position }: { hotel: RankedHotel; position: number | null }) {
  const result = calculatePoolScore(hotel);
  const pool = poolScoreValue(hotel);
  const [heroBroken, setHeroBroken] = useState(false);
  const hero = heroBroken ? hotel.cover_image_url : hotel.hero_photo_url;

  return (
    <article className="group overflow-hidden rounded-xl border border-border/60 bg-surface/50 transition hover:border-primary/60 hover:shadow-glow md:grid md:grid-cols-[minmax(0,420px)_1fr]">
      {/* Photo */}
      <Link
        to="/hotels/$slug"
        params={{ slug: hotel.slug }}
        className="relative block aspect-[4/3] overflow-hidden bg-background md:aspect-auto md:h-full md:min-h-[320px]"
      >
        {hero ? (
          <img
            src={hero}
            alt={`Pool at ${hotel.name}`}
            onError={() => setHeroBroken(true)}
            width={800}
            height={600}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition duration-700 group-hover:scale-[1.04]"
          />
        ) : null}
        {position != null && (
          <div className="absolute left-4 top-4 flex h-14 w-14 items-center justify-center rounded-md bg-gradient-aqua font-display text-2xl text-primary-foreground shadow-glow md:h-16 md:w-16 md:text-3xl">
            {position}
          </div>
        )}
        {pool != null && (
          <div className="absolute bottom-4 right-4 rounded-md bg-background/85 px-3 py-1.5 backdrop-blur">
            <span className="font-display text-2xl text-primary">{pool.toFixed(1)}</span>
            <span className="text-xs text-muted-foreground">/10</span>
          </div>
        )}
      </Link>

      {/* Content */}
      <div className="flex flex-col gap-4 p-6 md:p-8">
        <div>
          <div className="flex flex-wrap items-baseline gap-x-3">
            <Link
              to="/hotels/$slug"
              params={{ slug: hotel.slug }}
              className="font-display text-3xl tracking-wide transition hover:text-primary md:text-4xl"
            >
              {hotel.name}
            </Link>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {[hotel.neighborhood, hotel.city].filter(Boolean).join(", ")}
          </p>
        </div>

        <div>
          <p className="text-sm">
            {pool != null && <span className="font-display text-2xl text-primary">{pool.toFixed(1)}/10</span>}
            <span className={pool != null ? "ml-2 text-muted-foreground" : "text-muted-foreground"}>
              {pool != null ? `· ${primaryStatusLabel(hotel)}` : primaryStatusLabel(hotel)}
            </span>
          </p>
          {pool != null && (
            <p className="mt-1 text-xs text-muted-foreground">
              {result.factorsUsed} of 5 factors · {result.reviewCount} pool review{result.reviewCount === 1 ? "" : "s"}
            </p>
          )}
        </div>

        {cardPoolSummary(hotel) && <p className="text-base leading-relaxed text-foreground/90">{cardPoolSummary(hotel)}</p>}
        {cardFacts(hotel).length > 0 && <p className="text-sm text-muted-foreground">{cardFacts(hotel).join(" · ")}</p>}

        <div className="mt-auto flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-sm">
          <Link
            to="/hotels/$slug"
            params={{ slug: hotel.slug }}
            className="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground transition hover:opacity-90"
          >
            View pool review
          </Link>
          {hotel.website_url && (
            <a href={hotel.website_url} target="_blank" rel="noopener noreferrer" className="text-muted-foreground underline-offset-4 hover:underline">
              Official website
            </a>
          )}
          <a href={bookingUrlFor(hotel) ?? undefined} target="_blank" rel="sponsored noopener noreferrer" className="text-muted-foreground underline-offset-4 hover:underline">
            Check availability
          </a>
        </div>
      </div>
    </article>
  );
}

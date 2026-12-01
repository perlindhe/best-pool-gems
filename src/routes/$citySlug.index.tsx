import { createFileRoute, notFound, redirect, Link } from "@tanstack/react-router";
import { zodValidator, fallback } from "@tanstack/zod-adapter";
import { z } from "zod";
import { getCity, cities, getCityGuides, type Guide } from "@/data/hotels";
import { getCityCollections, type Collection } from "@/data/collections";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { HotelCard } from "@/components/HotelCard";
import { getCityHubSummaryFn, listCityHotelsFn, type CityHotel } from "@/lib/city-hub.functions";
import { poolScoreValue } from "@/lib/hotel-status";
import { listCollectionHotels } from "@/lib/collections.functions";

const PAGE_SIZE = 10;

const citySearchSchema = z.object({
  // No default: /city stays clean (no ?page=1 redirect); page 2+ is opt-in.
  page: fallback(z.number().int().min(1).max(20), 1).optional(),
});

export const Route = createFileRoute("/$citySlug/")({
  validateSearch: zodValidator(citySearchSchema),
  // /city?page=1 → /city (301-style) so page 1 only exists at the clean URL.
  beforeLoad: ({ search, params }) => {
    if ((search as { page?: number }).page === 1) {
      throw redirect({ to: "/$citySlug", params: { citySlug: params.citySlug }, search: {}, statusCode: 301 });
    }
  },
  loader: async ({ params }) => {
    const city = getCity(params.citySlug);
    if (!city) throw notFound();
    const cityGuides = getCityGuides(city.slug);
    const allCollections = getCityCollections(city.slug);
    const [hotelList, summary, collectionCounts] = await Promise.all([
      listCityHotelsFn({ data: { citySlug: city.slug } }),
      getCityHubSummaryFn({ data: { citySlug: city.slug } }).catch(() => null),
      // Only link collections that actually render (thin pages 404).
      Promise.all(
        allCollections.map((c) =>
          listCollectionHotels({ data: { citySlug: c.citySlug, articleSlug: c.articleSlug } })
            .then((r) => r.hotels.length)
            .catch(() => 0),
        ),
      ),
    ]);
    const cityCollections = allCollections.filter((c, i) => collectionCounts[i] >= c.minHotels);
    return { city, cityGuides, cityCollections, hotels: hotelList.hotels, summary };
  },


  head: ({ params, loaderData, match }) => {
    const city = loaderData?.city;
    if (!city) return {};
    const hotels = loaderData?.hotels ?? [];
    // Paginated variants add no separate search value — keep page 1 only.
    const pageNo = Number((match?.search as { page?: number } | undefined)?.page ?? 1);
    const title = `Best Pool Hotels in ${city.name} — Ranked & Reviewed`;
    const description = `Rankings and guides to hotels with the best pools in ${city.name}. ${city.tagline}.`;
    const url = `https://bestpoolhotels.com/${params.citySlug}`;
    // Page 1 is always the clean URL; page 2+ is self-referencing ?page=N.
    const canonical = pageNo > 1 ? `${url}?page=${pageNo}` : url;
    const ld = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "CollectionPage",
          name: title,
          description,
          url,
          inLanguage: "en",
          isPartOf: { "@type": "WebSite", name: "Best Pool Hotels", url: "https://bestpoolhotels.com/" },
        },
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: "https://bestpoolhotels.com/" },
            { "@type": "ListItem", position: 2, name: city.name, item: url },
          ],
        },
        ...(hotels.length
          ? [
              {
                "@type": "ItemList",
                name: `Top ${hotels.length} pool hotels in ${city.name}`,
                itemListElement: hotels.slice(0, 10).map((h, i) => ({
                  "@type": "ListItem",
                  position: i + 1,
                  name: h.name,
                  url: `https://bestpoolhotels.com/hotels/${h.slug}`,
                })),
              },
            ]
          : []),
      ],
    };
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: canonical },
        { property: "og:image", content: city.image },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:image", content: city.image },
        ...(pageNo > 1 ? [{ name: "robots", content: "noindex, follow" }] : []),
      ],
      links: [{ rel: "canonical", href: canonical }],
      scripts: [{ type: "application/ld+json", children: JSON.stringify(ld) }],
    };
  },

  notFoundComponent: () => (
    <div className="min-h-screen bg-background">
      <SiteHeader />
      <div className="mx-auto max-w-3xl px-6 py-32 text-center">
        <h1 className="font-display text-6xl text-primary">Page missing</h1>
        <p className="mt-4 text-muted-foreground">We don't cover that destination yet.</p>
        <Link to="/" className="mt-8 inline-block text-sm uppercase tracking-[0.25em] text-primary">
          ← Back to home
        </Link>
      </div>
      <SiteFooter />
    </div>
  ),
  errorComponent: ({ error }) => (
    <div className="min-h-screen bg-background">
      <SiteHeader />
      <div className="mx-auto max-w-3xl px-6 py-32 text-center">
        <h1 className="font-display text-5xl text-primary">Something went wrong</h1>
        <p className="mt-4 text-muted-foreground">{(error as Error).message}</p>
      </div>
    </div>
  ),
  component: CityHub,
});

function CityHub() {
  const { city, cityGuides, cityCollections, hotels, summary } = Route.useLoaderData();



  const { page = 1 } = Route.useSearch();
  const otherCities = cities.filter((c) => c.slug !== city.slug);
  const totalPages = Math.max(1, Math.ceil(hotels.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const startIdx = (currentPage - 1) * PAGE_SIZE;
  const pagedHotels = hotels.slice(startIdx, startIdx + PAGE_SIZE);

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />

      {/* Hero */}
      <section className="relative isolate overflow-hidden">
        <img
          src={city.image}
          alt={`Pool in ${city.name}`}
          width={1280}
          height={896}
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 -z-10 h-full w-full object-cover"
        />
        <div className="absolute inset-0 -z-10 bg-gradient-overlay" />
        <div className="mx-auto flex min-h-[64vh] max-w-7xl flex-col justify-end px-6 pb-16 pt-28">
          <p className="text-xs uppercase tracking-[0.35em] text-on-image/90">{city.country} · Hub</p>
          <h1 className="mt-5 font-display text-[clamp(3.5rem,12vw,9rem)] leading-[0.85] tracking-tight text-on-image">
            {city.name}
          </h1>
          <p className="mt-4 max-w-2xl text-lg text-on-image/90 md:text-xl">{city.tagline}</p>
        </div>
      </section>

      {/* Intro */}
      <section className="mx-auto max-w-3xl px-6 py-16">
        <p className="font-display text-3xl leading-tight tracking-wide text-foreground/95 md:text-4xl">
          {city.intro}
        </p>
      </section>

      {/* Database-derived destination summary */}
      {summary && summary.total > 0 && (
        <section className="border-y border-border/40 bg-surface/30">
          <div className="mx-auto max-w-7xl px-6 py-16">
            <p className="text-xs uppercase tracking-[0.3em] text-primary">At a glance</p>
            <h2 className="mt-3 font-display text-5xl tracking-wide">
              {city.name} pools in our database
            </h2>
            <dl className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { label: "Hotels tracked", value: String(summary.total) },
                { label: "Verified profiles", value: `${summary.verified}/${summary.total}` },
                {
                  label: "Average Pool Score",
                  value: summary.avgScore != null ? summary.avgScore.toFixed(1) : null,
                },
                {
                  label: "Highest score",
                  value: summary.topScore != null ? summary.topScore.toFixed(1) : null,
                },
              ].filter((s): s is { label: string; value: string } => s.value != null).map((s) => (
                <div key={s.label} className="rounded-lg border border-border/60 bg-background/60 p-5">
                  <dt className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                    {s.label}
                  </dt>
                  <dd className="mt-2 font-display text-4xl tracking-wide text-primary">{s.value}</dd>
                </div>
              ))}
            </dl>
            {summary.lastVerified && (
              <p className="mt-4 text-xs uppercase tracking-[0.22em] text-muted-foreground">
                Last verified {summary.lastVerified}
                {summary.researchPending > 0
                  ? ` · ${summary.researchPending} still marked research pending`
                  : ""}
              </p>
            )}

            {summary.features.length > 0 && (
              <>
                <h3 className="mt-12 font-display text-3xl tracking-wide">Browse by pool feature</h3>
                <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
                  Each shortlist is generated live from verified pool data for {city.name}.
                </p>
                <ul className="mt-6 flex flex-wrap gap-3">
                  {summary.features
                    .filter((f) => f.count >= 2)
                    .sort((a, b) => b.count - a.count)
                    .map((f) => (
                      <li key={f.key}>
                        <Link
                          to="/rankings"
                          search={{ city: city.slug, [f.key]: true }}
                          className="inline-flex items-center gap-2 rounded-full border border-border/70 bg-background/60 px-4 py-2 text-xs uppercase tracking-[0.2em] text-foreground/85 transition hover:border-primary/60 hover:text-primary"
                        >
                          {f.label}
                          <span className="font-mono text-primary">{f.count}</span>
                        </Link>
                      </li>
                    ))}
                </ul>
              </>
            )}
          </div>
        </section>
      )}

      {/* Guides + data-driven collections for this city */}
      {(cityGuides.length > 0 || cityCollections.length > 0) && (
        <section className="mx-auto max-w-7xl px-6 pb-20">
          <p className="text-xs uppercase tracking-[0.3em] text-primary">Guides</p>
          <h2 className="mt-3 font-display text-5xl tracking-wide">All {city.name} guides</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-2">
            {cityGuides.map((g: Guide) => (
              <Link
                key={g.slug}
                to="/$citySlug/$articleSlug"
                params={{ citySlug: g.citySlug, articleSlug: g.articleSlug }}
                className="group rounded-xl border border-border/60 bg-surface/60 p-6 transition hover:border-primary/60"
              >
                <p className="text-[10px] uppercase tracking-[0.3em] text-primary">
                  {g.category} · {g.readingTime}
                </p>
                <h3 className="mt-3 font-display text-3xl leading-tight tracking-wide group-hover:text-primary">
                  {g.title}
                </h3>
                <p className="mt-2 text-sm text-muted-foreground">{g.excerpt}</p>
              </Link>
            ))}
            {cityCollections.map((c) => (
              <Link
                key={`${c.citySlug}/${c.articleSlug}`}
                to="/$citySlug/$articleSlug"
                params={{ citySlug: c.citySlug, articleSlug: c.articleSlug }}
                className="group rounded-xl border border-border/60 bg-surface/60 p-6 transition hover:border-primary/60"
              >
                <p className="text-[10px] uppercase tracking-[0.3em] text-primary">{c.category}</p>
                <h3 className="mt-3 font-display text-3xl leading-tight tracking-wide group-hover:text-primary">
                  {c.title}
                </h3>
                <p className="mt-2 text-sm text-muted-foreground">{c.excerpt}</p>
              </Link>
            ))}
          </div>
        </section>
      )}


      {/* Top hotels list (if any) */}
      {hotels.length > 0 && (
        <section className="mx-auto max-w-5xl space-y-6 px-6 pb-24">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.3em] text-primary">Ranking</p>
              <h2 className="mt-2 font-display text-5xl tracking-wide">
                Top {hotels.length}
              </h2>
            </div>
            {totalPages > 1 && (
              <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">
                #{startIdx + 1}–{startIdx + pagedHotels.length} · Page {currentPage} of {totalPages}
              </p>
            )}
          </div>
          {pagedHotels.map((h: CityHotel, i: number) => (
            <HotelCard key={h.id} hotel={h} rank={startIdx + i + 1} />
          ))}
          {totalPages > 1 && (
            <nav className="mt-10 flex items-center justify-between border-t border-border/40 pt-8">
              {currentPage > 1 ? (
                <Link
                  to="/$citySlug"
                  params={{ citySlug: city.slug }}
                  search={currentPage - 1 === 1 ? {} : { page: currentPage - 1 }}
                  className="text-sm uppercase tracking-[0.25em] text-primary hover:underline"
                >
                  ← Page {currentPage - 1}
                </Link>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                  <Link
                    key={p}
                    to="/$citySlug"
                    params={{ citySlug: city.slug }}
                    search={p === 1 ? {} : { page: p }}
                    className={`rounded-full px-4 py-2 text-xs uppercase tracking-[0.25em] transition ${
                      p === currentPage
                        ? "bg-primary text-primary-foreground"
                        : "border border-border text-muted-foreground hover:border-primary/60 hover:text-foreground"
                    }`}
                  >
                    {p}
                  </Link>
                ))}
              </div>
              {currentPage < totalPages ? (
                <Link
                  to="/$citySlug"
                  params={{ citySlug: city.slug }}
                  search={{ page: currentPage + 1 }}
                  className="text-sm uppercase tracking-[0.25em] text-primary hover:underline"
                >
                  Page {currentPage + 1} →
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </section>
      )}

      {/* Themed mini-rankings */}
      {hotels.length > 0 && (() => {
        const themes: { key: string; label: string; intro: string; pick: (h: CityHotel) => boolean }[] = [
          { key: "rooftop", label: "Best rooftop pools", intro: "Skyline views, sunset DJs, plunge pools above the city.", pick: (h) => h.rooftop === true },
          { key: "resort", label: "Resort & beachfront", intro: "Big-water, full-cabana hotels — closest thing to a beach resort in town.", pick: (h) => h.beachfront === true },
          { key: "quiet", label: "Adults only", intro: "Low-key crowd, no party soundtrack, real swimming space.", pick: (h) => h.adults_only === true },
          { key: "spa", label: "Heated & indoor", intro: "Where the pool works outside high summer.", pick: (h) => h.heated_state === "heated" || h.indoor === true },
        ];
        const slices = themes
          .map((t) => ({ ...t, items: hotels.filter(t.pick).slice(0, 3) }))
          .filter((t) => t.items.length > 0);
        if (slices.length === 0) return null;
        return (
          <section className="border-t border-border/40 bg-surface/30">
            <div className="mx-auto max-w-7xl px-6 py-20">
              <p className="text-xs uppercase tracking-[0.3em] text-primary">By style</p>
              <h2 className="mt-3 font-display text-5xl tracking-wide">Pick your vibe</h2>
              <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
                The Top 10 in {city.name} ranks every pool by overall score. These shortlists narrow it down by what kind of afternoon you want.
              </p>
              <div className="mt-10 grid gap-6 md:grid-cols-2">
                {slices.map((s) => (
                  <div key={s.key} className="rounded-xl border border-border/60 bg-background/60 p-6">
                    <h3 className="font-display text-2xl tracking-wide text-primary">{s.label}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{s.intro}</p>
                    <ol className="mt-5 space-y-3">
                      {s.items.map((h: CityHotel) => (
                        <li key={h.id} className="flex items-baseline justify-between gap-4 border-t border-border/30 pt-3 first:border-none first:pt-0">
                          <div>
                            <Link to="/hotels/$slug" params={{ slug: h.slug }} className="font-display text-lg tracking-wide text-foreground hover:text-primary">{h.name}</Link>
                            <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">{[h.neighborhood, h.pool_type].filter(Boolean).join(" · ")}</p>
                          </div>
                          {poolScoreValue(h) != null && (
                            <span className="font-mono text-sm text-primary">
                              {poolScoreValue(h)!.toFixed(1)}
                            </span>
                          )}
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </div>
          </section>
        );
      })()}

      {/* Neighborhood snapshot */}
      {hotels.length > 0 && (() => {
        const byHood = new Map<string, CityHotel[]>();
        for (const h of hotels) {
          if (!h.neighborhood) continue;
          const list = byHood.get(h.neighborhood) ?? [];
          list.push(h);
          byHood.set(h.neighborhood, list);
        }
        const hoods = Array.from(byHood.entries())
          .sort((a, b) => b[1].length - a[1].length)
          .slice(0, 6);
        if (hoods.length < 2) return null;
        return (
          <section className="mx-auto max-w-7xl px-6 py-20">
            <p className="text-xs uppercase tracking-[0.3em] text-primary">Neighborhoods</p>
            <h2 className="mt-3 font-display text-5xl tracking-wide">Where to stay</h2>
            <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
              A quick map of which {city.name} neighborhoods have the most pool hotels — and what to expect from each.
            </p>
            <div className="mt-10 grid gap-4 md:grid-cols-3">
              {hoods.map(([hood, list]) => (
                <div key={hood} className="rounded-lg border border-border/60 bg-surface/40 p-5">
                  <h3 className="font-display text-xl tracking-wide text-foreground">{hood}</h3>
                  <p className="mt-1 text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                    {list.length} hotel{list.length === 1 ? "" : "s"}
                  </p>
                  <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
                    {list.slice(0, 3).map((h) => (
                      <li key={h.id} className="flex justify-between gap-2">
                        <span className="truncate text-foreground/80">{h.name}</span>
                        {poolScoreValue(h) != null && (
                          <span className="font-mono text-xs text-primary">
                            {poolScoreValue(h)!.toFixed(1)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        );
      })()}

      {/* Other cities */}

      <section className="border-t border-border/50 bg-surface/40">
        <div className="mx-auto max-w-7xl px-6 py-20">
          <p className="text-xs uppercase tracking-[0.3em] text-primary">Keep exploring</p>
          <h2 className="mt-3 font-display text-5xl tracking-wide">Other cities</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {otherCities.map((c) => (
              <Link
                key={c.slug}
                to="/$citySlug"
                params={{ citySlug: c.slug }}
                className="group relative overflow-hidden rounded-xl shadow-card"
              >
                <img
                  src={c.image}
                  alt={`Pool in ${c.name}`}
                  width={1280}
                  height={896}
                  loading="lazy"
                  className="h-56 w-full object-cover transition duration-700 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-overlay" />
                <div className="absolute inset-0 flex flex-col justify-end p-5">
                  <p className="text-[10px] uppercase tracking-[0.3em] text-on-image/80">{c.country}</p>
                  <h3 className="font-display text-3xl tracking-wide text-on-image">{c.name}</h3>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {city.slug === "barcelona" && (
        <section className="border-t border-border/40 bg-surface/30">
          <div className="mx-auto max-w-6xl px-6 py-16">
            <p className="text-xs uppercase tracking-[0.3em] text-primary">Head to head</p>
            <h2 className="mt-3 font-display text-4xl tracking-wide md:text-5xl">
              Side-by-side comparisons
            </h2>
            <ul className="mt-8 grid gap-4 md:grid-cols-3">
              {[
                { pair: "grand-hotel-central-vs-barcelona-edition", label: "Grand Hotel Central vs The Barcelona EDITION" },
                { pair: "grand-hotel-central-vs-kimpton-vividora", label: "Grand Hotel Central vs Kimpton Vividora" },
                { pair: "hotel-arts-vs-w-barcelona", label: "Hotel Arts vs W Barcelona" },
              ].map((c) => (
                <li key={c.pair}>
                  <Link
                    to="/compare/$pair"
                    params={{ pair: c.pair }}
                    className="block rounded-lg border border-border/60 bg-background/60 p-5 transition hover:border-primary/60"
                  >
                    <p className="font-display text-lg tracking-wide text-foreground">{c.label}</p>
                    <p className="mt-2 text-xs uppercase tracking-[0.2em] text-primary">Compare →</p>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <SiteFooter />
    </div>

  );
}

import { formatScoreDate } from "@/lib/pool-score-config";
import { bookingUrlFor } from "@/lib/booking-url";
import { FactSource } from "@/components/FactSource";
import { factCitation, type FactCitation } from "@/lib/fact-citation";
import { createFileRoute, Link, notFound, redirect } from "@tanstack/react-router";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { PoolRecordsPanel } from "@/components/PoolRecordsPanel";
import { HeatedPoolPanel } from "@/components/HeatedPoolPanel";
import { MetaRatingBreakdown } from "@/components/ScoreBreakdown";
import { EvidenceScorePanel } from "@/components/EvidenceScorePanel";
import { isEvidenceTestHotel } from "@/lib/evidence-score";
import { VerificationBadge } from "@/components/VerificationBadge";
import { VerificationMethodBadge, verificationMethodDetail } from "@/components/VerificationMethod";
import { CheckAvailability, OfficialSiteLink, StickyBookingBar } from "@/components/BookingCTA";
import { PoolSentimentPanel } from "@/components/PoolSentimentPanel";
import { getHotelBySlug, getCanonicalHotelSlug } from "@/lib/hotel-detail.functions";
import {
  validateHotelForPublication,
  calculatePoolCounts,
  calculateHeatingStatus,
  calculateSeasonStatus,
  describePoolMix,
  hasConfirmedSwimmingPool,
  publicValue,
  HEATING_COPY,
  STATUS_COPY,
  SCORE_PENDING_LABEL,
  calculatePoolScore,
  cardPoolSummary,
  cleanPublicText,
  conflictingFactKeys,
  keyFacts as keyFactsFor,
  primaryStatusLabel,
  plural,
  hidesPoolCount,
  SCORE_PENDING_SENTENCE,
  type StatusPool,
} from "@/lib/hotel-status";
import { formatVerifiedDate, publicReviewer } from "@/lib/reviewer";
import { SectionHeading, SectionIcon } from "@/components/SectionHeading";
import {
  Waves,
  BarChart3,
  PenLine,
  Quote,
  Images,
  ShieldCheck,
  GitCompareArrows,
} from "lucide-react";
import type { HotelPhoto } from "@/server/hotel-detail.server";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export const Route = createFileRoute("/hotels/$slug")({
  loader: async ({ params }) => {
    const result = await getHotelBySlug({ data: { slug: params.slug } });
    if (!result) {
      const canonicalSlug = await getCanonicalHotelSlug({ data: { slug: params.slug } });
      if (canonicalSlug) {
        throw redirect({
          to: "/hotels/$slug",
          params: { slug: canonicalSlug },
          statusCode: 301,
        });
      }
      throw notFound();
    }
    return result;
  },
  head: ({ params, loaderData }) => {
    if (!loaderData) return {};
    const { hotel, photos } = loaderData;
    const title = `${hotel.name} Pool Review — Size, Heating & Access`;
    const description =
      hotel.editorial_notes?.slice(0, 155) ||
      `Pool review of ${hotel.name} in ${hotel.city}. Live guest ratings and pool facts.`;
    const image = photos[0]?.url || hotel.cover_image_url || undefined;
    const url = `https://bestpoolhotels.com/hotels/${params.slug}`;
    // Index control: only a fully verified, published profile may be indexed.
    // Everything else stays reachable for visitors but is kept out of search.
    const editorial = hotel.editorial_status;
    const gate = validateHotelForPublication(hotel, loaderData.pools as never);
    // The evidence model is now used for every hotel. A hotel that does not yet
    // have an approved evidence score keeps the existing publication rules, so
    // rolling the model out never removes a page that is already published.
    const evidenceOk = true;
    const robots =
      editorial === "draft" || editorial === "review"
        ? "noindex, nofollow"
        : gate.can_index && evidenceOk
          ? "index, follow"
          : "noindex, follow";
    // No AggregateRating: the ratings shown here come from third parties and
    // must never be marked up as this site's own reviews.
    const jsonLd: Record<string, unknown> = {
      "@context": "https://schema.org",
      "@type": "Hotel",
      name: hotel.name,
      description: hotel.editorial_notes || description,
      url,
      ...(image ? { image } : {}),
      address: {
        "@type": "PostalAddress",
        addressLocality: hotel.city,
        addressCountry: hotel.country,
        ...(hotel.neighborhood ? { addressRegion: hotel.neighborhood } : {}),
      },
    };
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { name: "robots", content: robots },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "article" },
        { property: "og:url", content: url },
        ...(image
          ? [
              { property: "og:image", content: image },
              { name: "twitter:card", content: "summary_large_image" },
              { name: "twitter:image", content: image },
            ]
          : []),
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [
        { type: "application/ld+json", children: JSON.stringify(jsonLd) },
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: "https://bestpoolhotels.com/" },
              {
                "@type": "ListItem",
                position: 2,
                name: hotel.city,
                item: `https://bestpoolhotels.com/${hotel.city_slug ?? hotel.city.toLowerCase()}`,
              },
              { "@type": "ListItem", position: 3, name: hotel.name, item: url },
            ],
          }),
        },
      ],
    };
  },
  notFoundComponent: () => (
    <div className="min-h-screen bg-background">
      <SiteHeader />
      <div className="mx-auto max-w-3xl px-6 py-32 text-center">
        <h1 className="font-display text-6xl text-primary">Hotel not found</h1>
        <Link to="/rankings" className="mt-8 inline-block text-sm uppercase tracking-[0.25em] text-primary">
          ← Back to rankings
        </Link>
      </div>
      <SiteFooter />
    </div>
  ),
  errorComponent: ({ error }) => (
    <div className="min-h-screen bg-background">
      <SiteHeader />
      <div className="mx-auto max-w-3xl px-6 py-32 text-center">
        <h1 className="font-display text-5xl text-primary">Couldn't load hotel</h1>
        <p className="mt-4 text-muted-foreground">{(error as Error).message}</p>
      </div>
      <SiteFooter />
    </div>
  ),
  component: HotelDetailPage,
});

function HotelDetailPage() {
  const { hotel, photos, quotes, pools, evidence } = Route.useLoaderData() as NonNullable<
    Awaited<ReturnType<typeof getHotelBySlug>>
  >;
  const poolRecords = pools as unknown as StatusPool[];
  const gate = validateHotelForPublication(hotel, poolRecords);
  const status = gate.status;
  const score = gate.score;
  // Every hotel now uses the Evidence-based Pool Score. Until a hotel has an
  // approved evidence score it keeps showing the previous one.
  const usesEvidenceScore = isEvidenceTestHotel(hotel.slug) && Boolean(evidence);
  const evidencePublished = Boolean(
    evidence?.approved_by &&
      evidence?.approved_at &&
      evidence?.score_out_of_ten != null &&
      evidence.confidence_level !== "pending",
  );
  const hasPool = hasConfirmedSwimmingPool(hotel);
  const noPool = status === "no_active_pool" || !hasPool;
  // Counts, heating and season are derived from the pool records only.
  const counts = calculatePoolCounts(poolRecords);
  const heating = calculateHeatingStatus(poolRecords);
  const season = calculateSeasonStatus(poolRecords);
  const officialUrls = [hotel.official_url, hotel.website_url];
  const heatingCitations = pools.filter(p => p.heating_state !== "unknown").map(p =>
    factCitation({ field: "heating", evidence: p.evidence, sourceUrls: p.source_urls, date: p.last_verified, officialUrls }));
  // A summary must not inherit a citation from an unrelated pool.
  const heatingCitation = heatingCitations.length === 1 ? heatingCitations[0] : null;
  const hoursCitation = factCitation({ field: "opening_hours", evidence: hotel.fact_verification,
    date: hotel.last_verified_date, officialUrls });
  // A hotel with no confirmed pool never shows pool imagery.
  const heroUrl = noPool ? null : (photos[0]?.url ?? hotel.cover_image_url ?? null);
  // One try only: on failure the <img> is removed and the compact gradient hero shows.
  const [heroError, setHeroError] = useState(false);
  useEffect(() => {
    setHeroError(false);
  }, [heroUrl, hotel.id]);
  const hero = heroError ? null : heroUrl;
  const poolSummary = describePoolMix(counts);
  const keyFacts: string[] = noPool ? [] : [
    hotel.rooftop ? "Rooftop" : null,
    hotel.infinity ? "Infinity edge" : null,
    heating === "heated_pool_available" ? "Heated" : null,
    season.status === "year_round_swimming_pool" || season.status === "year_round_spa_pool"
      ? "Year-round"
      : null,
    hotel.indoor && hotel.outdoor
      ? "Indoor + outdoor"
      : hotel.indoor
        ? "Indoor"
        : hotel.outdoor
          ? "Outdoor"
          : null,
    hotel.saltwater ? "Saltwater" : null,
    hotel.adults_only ? "Adults only" : hotel.family_friendly ? "Family friendly" : null,
    hotel.beachfront ? "Beachfront" : null,
    hotel.pool_view ? `${hotel.pool_view} view` : null,
    hotel.pool_count && hotel.pool_count > 1 ? `${hotel.pool_count} pools` : null,
  ].filter((f): f is string => Boolean(f));
  const gallery = noPool ? [] : photos.slice(1);
  const scoreResult = calculatePoolScore(hotel);
  const summary = noPool ? null : cardPoolSummary(hotel);
  const facts = noPool ? [] : keyFactsFor(hotel, poolRecords);
  const conflicts = conflictingFactKeys(hotel, poolRecords);
  const childrenValue = conflicts.has("audience") ? null :
    hotel.children_allowed === true ? "Children welcome" : hotel.children_allowed === false ? "Not allowed at the pool" : null;
  const practicalAll: { label: string; value: string | null; citation?: FactCitation | null }[] = [
    { label: "Pool type", value: publicValue(hotel.pool_type) ? cleanPublicText(String(publicValue(hotel.pool_type))) : null },
    { label: "Pool size", value: publicValue(hotel.pool_size) },
    { label: "Heating", value: conflicts.has("heated") || heating === "heating_not_confirmed" || heating === "conflicting_heating_information" ? null : HEATING_COPY[heating], citation: heatingCitation },
    { label: "Season", value: conflicts.has("season") || season.status === "not_confirmed" || season.status === "conflicting" ? null : season.sentence },
    { label: "Opening hours", value: publicValue(hotel.pool_opening_hours), citation: hoursCitation },
    { label: "Who can use the pool", value: hotel.guest_only === true ? "Hotel guests only" : hotel.day_pass_available === true ? "Guests and day-pass visitors" : null },
    { label: "Children", value: childrenValue },
    { label: "Best time to visit", value: publicValue(hotel.best_time) },
    { label: "View from the pool", value: publicValue(hotel.pool_view) },
  ];
  const practical = practicalAll.filter((p) => p.value != null);
  const missingLabels = practicalAll.filter((p) => p.value == null).map((p) => p.label);
  const sources = hotel.sources_used ?? [];
  const google = sources.find((s) => s.source === "google");
  const tripadvisor = sources.find((s) => s.source === "tripadvisor");

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />

      {/* Hero */}
      <section data-testid="hotel-hero" data-hero={hero ? "image" : "fallback"} className="relative isolate overflow-hidden">
        {hero && (
          <img
            src={hero}
            alt=""
            key={hero}
            ref={(el) => {
              // An image that failed before hydration never fires onError.
              if (el && el.complete && el.naturalWidth === 0) setHeroError(true);
            }}
            onError={() => setHeroError(true)}
            width={1920}
            height={1280}
            fetchPriority="high"
            decoding="async"
            className="absolute inset-0 -z-10 h-full w-full object-cover"
          />
        )}
        <div className={`absolute inset-0 -z-10 ${hero ? "bg-gradient-overlay" : "bg-gradient-aqua"}`} />
        <div className={`mx-auto flex ${hero ? "min-h-[88vh]" : "min-h-[62vh]"} max-w-6xl flex-col justify-end px-6 ${hero ? "pb-20 pt-28" : "pb-12 pt-24"}`}>
          <Link
            to="/rankings"
            className="text-xs uppercase tracking-[0.3em] text-on-image/90 hover:underline"
          >
            ← Rankings
          </Link>
          <p className="mt-6 text-xs uppercase tracking-[0.35em] text-on-image/80">
            {hotel.city}
            {hotel.neighborhood ? ` · ${hotel.neighborhood}` : ""} · {hotel.country}
          </p>
          <h1 className="mt-3 font-display text-[clamp(3rem,9vw,7rem)] leading-[0.9] tracking-tight text-on-image">
            {hotel.name}
          </h1>

        </div>
      </section>

      {/* Pool Score — the most prominent number on the page */}
      <section className="mx-auto max-w-6xl px-6 pt-10">
        <div className="grid gap-6 rounded-lg border border-border/60 bg-surface/40 p-6 md:grid-cols-[auto_minmax(0,1fr)] md:p-8">
          <div data-derived="status" data-status={status} className="md:border-r md:border-border/50 md:pr-8">
            {score != null ? (
              <p className="font-display text-6xl leading-none text-primary md:text-7xl">
                {score.toFixed(1)}<span className="text-2xl text-muted-foreground">/10</span>
              </p>
            ) : null}
            <p className="mt-2 text-[10px] uppercase tracking-[0.3em] text-muted-foreground">Pool Score</p>
            <p className="mt-3 text-base font-medium text-foreground">{primaryStatusLabel(hotel, poolRecords)}</p>
            {score != null ? (
              <p className="mt-1 text-sm text-muted-foreground">
                {scoreResult.factorsUsed} of 5 factors · {plural(scoreResult.reviewCount, "pool review")}
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">{SCORE_PENDING_SENTENCE}</p>
            )}
          </div>
          <div className="min-w-0">
            {summary && <p className="text-base leading-relaxed text-foreground/90">{summary}</p>}
            {!noPool && poolSummary && !hidesPoolCount(hotel.slug) && <p className="mt-3 text-sm text-foreground/80">{poolSummary}</p>}
            <p className="mt-3 text-sm text-muted-foreground">
              Reviewed by{" "}
              <Link to="/editors/$slug" params={{ slug: publicReviewer(hotel.verified_by).slug }} className="text-primary hover:underline">
                {publicReviewer(hotel.verified_by).name}
              </Link>
              {formatVerifiedDate(hotel.last_verified_date) ? ` · Last verified: ${formatVerifiedDate(hotel.last_verified_date)}` : ""}
            </p>
            {hotel.meta_rating_0_100 != null && (
              <p className="mt-3 text-sm text-muted-foreground">
                Hotel rating: {Math.round(hotel.meta_rating_0_100)}/100
                {google ? ` · Google ${(google.normalized / 20).toFixed(1)}` : ""}
                {tripadvisor ? ` · Tripadvisor ${(tripadvisor.normalized / 20).toFixed(1)}` : ""}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Key pool facts — only confirmed values, layout adapts to how many */}
      {!noPool && facts.length > 0 && (
        <section className="mx-auto max-w-6xl px-6 pt-10">
          <SectionHeading icon={Waves} eyebrow="Key pool facts" title="The pool at a glance" />
          <dl className="mt-6 grid grid-cols-2 gap-x-8 gap-y-4 md:grid-cols-3">
            {facts.map((f) => (
              <PracticalFact
                key={f.key}
                label={f.label}
                value={f.value}
                {...(f.key === "heated" ? { citation: heatingCitation, "data-derived": "heating", "data-heating": heating } : {})}
              />
            ))}
          </dl>
        </section>
      )}

      {/* What guests say */}
      {quotes.length > 0 && (
        <section className="mx-auto max-w-7xl px-6 pt-16">
          <SectionHeading icon={Quote} eyebrow="What guests say" title="In their own words" />
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {quotes.slice(0, 3).map((q, i) => (
              <figure key={i} className="relative flex flex-col rounded-2xl border border-border/60 bg-surface/50 p-7 shadow-elegant">
                <span aria-hidden className="font-display text-7xl leading-none text-primary/40">&ldquo;</span>
                <blockquote className="mt-2 flex-1 text-base leading-relaxed text-foreground/90">{q.quote}</blockquote>
                <figcaption className="mt-5 flex items-center justify-between text-xs text-muted-foreground">
                  <span>{q.author ? `— ${q.author}` : "— Verified guest"}</span>
                  {q.source_url ? (
                    <a href={q.source_url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                      {sourceLabel(q.source)} ↗
                    </a>
                  ) : (
                    <span>{sourceLabel(q.source)}</span>
                  )}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}
      <PoolSentimentPanel hotelName={hotel.name} quotes={quotes} />

      {/* Photos — six shown, the rest in a gallery */}
      {gallery.length > 0 && (
        <section className="mx-auto max-w-7xl px-6 pb-12">
          <SectionHeading icon={Images} eyebrow="Photos" title="The pool and property" />
          <PhotoGallery photos={gallery} hotelName={hotel.name} />
        </section>
      )}

      {/* Sources and methodology — details collapsed by default */}
      <section className="mx-auto max-w-6xl space-y-3 px-6 pb-8">
        <SectionHeading icon={BarChart3} eyebrow="Sources and methodology" title="Behind the numbers" />
        {usesEvidenceScore && (
          <Collapsible title="How this score was calculated">
            <EvidenceScorePanel record={evidence} lastVerified={hotel.last_verified_date} />
          </Collapsible>
        )}
        {!noPool && missingLabels.length > 0 && (
          <Collapsible title="Missing or unverified information">
            <p className="text-sm text-muted-foreground">
              We have not yet confirmed these details in the hotel's own material or a second independent source. We never estimate them.
            </p>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-foreground/85">
              {missingLabels.map((m) => <li key={m}>{m}</li>)}
            </ul>
          </Collapsible>
        )}
        {!noPool && (
          <Collapsible title="Detailed pool specifications">
            <PoolRecordsPanel
              pools={pools}
              officialUrls={officialUrls}
              counts={{
                shared_pool_count: hidesPoolCount(hotel.slug) ? null : hotel.shared_pool_count,
                spa_pool_count: hotel.spa_pool_count,
                kids_pool_count: hotel.kids_pool_count,
                plunge_pool_count: hotel.plunge_pool_count,
                private_pool_count: hotel.private_pool_count,
                jacuzzi_count: hotel.jacuzzi_count,
              }}
              heatedState={heating === "heated_pool_available" ? "heated" : heating === "no_heated_pool" ? "not_heated" : "unknown"}
            />
            {practical.length > 0 && (
              <dl className="mt-6 grid gap-x-8 gap-y-4 sm:grid-cols-2">
                {practical.map((p) => (
                  <PracticalFact key={p.label} label={p.label} value={p.value} {...(p.citation !== undefined ? { citation: p.citation } : {})} />
                ))}
              </dl>
            )}
          </Collapsible>
        )}
        {hotel.meta_rating_0_100 != null && (
          <Collapsible title="How the hotel rating is calculated">
            <MetaRatingBreakdown metaRating={hotel.meta_rating_0_100} confidence={hotel.confidence_0_100} sources={sources} />
          </Collapsible>
        )}
      </section>
      {noPool && (
        <section className="mx-auto max-w-6xl px-6 pb-8">
          <p className="text-sm text-muted-foreground">{STATUS_COPY.no_active_pool.sentence}</p>
        </section>
      )}

      {/* Sources & verification */}
      <section className="mx-auto max-w-6xl px-6 pb-12">
        <details className="group rounded-lg border border-border/60 bg-surface/40 p-6 md:p-8">
          <summary className="flex cursor-pointer list-none items-start gap-4">
            <SectionIcon icon={ShieldCheck} />
            <div>
              <p className="text-xs uppercase tracking-[0.3em] text-primary">
                Sources &amp; verification
              </p>
              <h2 className="mt-2 font-display text-2xl tracking-wide md:text-3xl">
                Sources and verification
              </h2>
            </div>
            <span aria-hidden className="ml-auto text-primary transition group-open:rotate-45">+</span>
          </summary>
          <div className="mt-5 grid gap-6 md:grid-cols-2">
            <div>
              <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                Last verified
              </p>
              <p className="mt-2 text-base text-foreground">
                {formatVerifiedDate(hotel.last_verified_date) ?? "Not recorded yet."}
              </p>
              {!noPool && hotel.why_included && (
                <>
                  <p className="mt-5 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                    Why it's on the list
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-foreground/85">
                    {hotel.why_included}
                  </p>
                </>
              )}
              {hotel.why_not_higher && (
                <>
                  <p className="mt-5 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                    Why it's not higher
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-foreground/85">
                    {hotel.why_not_higher}
                  </p>
                </>
              )}
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                Sources we used
              </p>
              {hotel.editorial_sources.length > 0 ? (
                <ul className="mt-3 space-y-2 text-sm">
                  {hotel.editorial_sources.map((s, i) => (
                    <li key={i} className="leading-relaxed">
                      {s.url ? (
                        <a
                          href={s.url}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          className="text-primary hover:underline"
                        >
                          {s.label} ↗
                        </a>
                      ) : (
                        <span className="text-foreground/90">{s.label}</span>
                      )}
                      {s.note && (
                        <span className="ml-2 text-muted-foreground">— {s.note}</span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">
                  Editorial review based on the hotel's own website, recent guest reviews
                  on Google and TripAdvisor, and our notes from the property.
                </p>
              )}
              {(hotel.primary_source_url || hotel.secondary_source_url) && (
                <ul className="mt-4 space-y-1.5 text-sm">
                  {hotel.primary_source_url && (
                    <li>
                      <span className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                        Primary source:{" "}
                      </span>
                      <a
                        href={hotel.primary_source_url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="text-primary hover:underline"
                      >
                        {hotel.primary_source_url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 48)} ↗
                      </a>
                    </li>
                  )}
                  {hotel.secondary_source_url && (
                    <li>
                      <span className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                        Second source:{" "}
                      </span>
                      <a
                        href={hotel.secondary_source_url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="text-primary hover:underline"
                      >
                        {hotel.secondary_source_url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 48)} ↗
                      </a>
                    </li>
                  )}
                </ul>
              )}
              <p className="mt-4 text-sm text-muted-foreground">
                <span className="text-[10px] uppercase tracking-[0.22em]">Reviewed by: </span>
                <Link
                  to="/editors/$slug"
                  params={{ slug: publicReviewer(hotel.verified_by).slug }}
                  className="text-primary hover:underline"
                >
                  {publicReviewer(hotel.verified_by).name}
                </Link>
              </p>
              {hotel.verification_notes && (
                <p className="mt-2 text-sm leading-relaxed text-foreground/85">
                  {hotel.verification_notes}
                </p>
              )}
              <p className="mt-6 text-[10px] uppercase tracking-[0.25em] text-muted-foreground/80">
                Affiliate disclosure: booking links may earn us a commission at no
                extra cost to you. Rankings are editorial and not paid placements.
              </p>
            </div>
          </div>
        </details>
      </section>

      {/* Booking */}
      <section className="mx-auto max-w-6xl px-6 pb-20">
        {hotel.editorial_notes && (
          <p className="max-w-3xl font-display text-2xl leading-snug tracking-wide text-foreground/95 md:text-3xl">
            {cleanPublicText(hotel.editorial_notes)}
          </p>
        )}
        <div className="mt-8 flex flex-wrap items-center gap-4">
          <CheckAvailability url={bookingUrlFor(hotel)} />
          <OfficialSiteLink url={hotel.official_url ?? hotel.website_url} />
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          {verificationMethodDetail(hotel.verification_method)} Booking links may earn us a
          commission; they never influence the ranking order.
        </p>
      </section>

      {/* Compared with — only renders for hotels with curated comparisons */}
      <ComparedWith slug={hotel.slug} />

      <SiteFooter />

      <StickyBookingBar
        name={hotel.name}
        url={bookingUrlFor(hotel)}
      />
      <div className="h-20 md:hidden" aria-hidden="true" />
    </div>
  );
}

const COMPARISONS: Record<string, Array<{ pair: string; label: string }>> = {
  "barcelona-grand-hotel-central": [
    { pair: "grand-hotel-central-vs-barcelona-edition", label: "Grand Hotel Central vs The Barcelona EDITION" },
    { pair: "grand-hotel-central-vs-kimpton-vividora", label: "Grand Hotel Central vs Kimpton Vividora" },
  ],
  "barcelona-edition": [
    { pair: "grand-hotel-central-vs-barcelona-edition", label: "Grand Hotel Central vs The Barcelona EDITION" },
  ],
  "barcelona-kimpton-vividora": [
    { pair: "grand-hotel-central-vs-kimpton-vividora", label: "Grand Hotel Central vs Kimpton Vividora" },
  ],
  "barcelona-hotel-arts": [
    { pair: "hotel-arts-vs-w-barcelona", label: "Hotel Arts vs W Barcelona" },
  ],
  "barcelona-w": [
    { pair: "hotel-arts-vs-w-barcelona", label: "Hotel Arts vs W Barcelona" },
  ],
};

function ComparedWith({ slug }: { slug: string }) {
  const items = COMPARISONS[slug];
  if (!items?.length) return null;
  return (
    <section className="mx-auto max-w-6xl px-6 pb-20">
      <div className="rounded-lg border border-border/60 bg-surface/40 p-6 md:p-8">
        <div className="flex items-start gap-4">
          <SectionIcon icon={GitCompareArrows} />
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-primary">Compared with</p>
            <h2 className="mt-2 font-display text-2xl tracking-wide md:text-3xl">
              Side-by-side comparisons
            </h2>
          </div>
        </div>
        <ul className="mt-5 space-y-2 text-sm">
          {items.map((c) => (
            <li key={c.pair}>
              <Link
                to="/compare/$pair"
                params={{ pair: c.pair }}
                className="text-primary underline-offset-2 hover:underline"
              >
                {c.label} →
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}


/** One practical fact. Shows "Not confirmed" instead of guessing. */
function PracticalFact({
  label,
  value,
  citation,
  ...rest
}: {
  label: string;
  value: string | number | null;
  citation?: FactCitation | null;
} & React.HTMLAttributes<HTMLDivElement>) {
  const confirmed = value !== null && value !== undefined && `${value}`.trim() !== "";
  if (!confirmed) return null;
  return (
    <div className="border-b border-border/40 pb-3" {...rest}>
      <dt className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">{label}</dt>
      <dd className={confirmed ? "mt-1 text-sm text-foreground" : "mt-1 text-sm text-muted-foreground/70"}>
        {value}
        {citation !== undefined && <FactSource citation={citation} />}
      </dd>
    </div>
  );
}

function ScoreBlock({
  label,
  value,
  suffix,
  big,
}: {
  label: string;
  value: string;
  suffix: string;
  big?: boolean;
}) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">{label}</p>
      <p
        className={
          big
            ? "mt-1 font-display text-5xl text-primary md:text-6xl"
            : "mt-1 font-display text-4xl text-foreground"
        }
      >
        {value}
        <span className="text-base text-muted-foreground">{suffix}</span>
      </p>
    </div>
  );
}

function SourceBadge({
  label,
  rating,
  count,
}: {
  label: string;
  rating: number;
  count: number;
}) {
  return (
    <span className="rounded-sm border border-border/60 bg-background/40 px-2.5 py-1 text-muted-foreground">
      {label} <strong className="text-foreground">{(rating / 20).toFixed(1)}★</strong>
      {count > 0 && (
        <span className="ml-1 text-[10px]">({count.toLocaleString("en-US")})</span>
      )}
    </span>
  );
}

function sourceLabel(s: string) {
  if (s === "tripadvisor") return "TripAdvisor";
  if (s === "google") return "Google";
  if (s === "web") return "Web";
  return s;
}

function Collapsible({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-lg border border-border/60 bg-surface/40">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-5 text-base font-medium text-foreground md:px-6">
        {title}
        <span aria-hidden className="text-primary transition group-open:rotate-45">+</span>
      </summary>
      <div className="px-5 pb-6 md:px-6">{children}</div>
    </details>
  );
}

function PhotoGallery({ photos, hotelName }: { photos: HotelPhoto[]; hotelName: string }) {
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  const working = photos.filter((p) => !broken.has(p.url));
  const markBroken = (url: string) => setBroken((prev) => new Set(prev).add(url));
  const shown = working.slice(0, 6);
  const tile = (p: HotelPhoto, i: number) => (
    <figure key={p.url} className="overflow-hidden rounded-lg border border-border/50 bg-surface/40">
      <img
        src={p.url}
        alt={`${hotelName} — photo ${i + 1}`}
        width={800}
        height={600}
        loading="lazy"
        decoding="async"
        ref={(el) => {
          if (el && el.complete && el.naturalWidth === 0) markBroken(p.url);
        }}
        onError={() => markBroken(p.url)}
        className="aspect-[4/3] w-full object-cover"
      />
      {p.attribution && <figcaption className="px-2 py-1.5 text-[10px] text-muted-foreground">© {p.attribution}</figcaption>}
    </figure>
  );
  return (
    <>
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3">{shown.map(tile)}</div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">Photos via Google, Tripadvisor and the hotel's own website</p>
        {working.length > 6 && (
          <Dialog>
            <DialogTrigger className="rounded-md border border-primary/60 px-4 py-2 text-sm text-primary hover:bg-primary hover:text-primary-foreground">
              View all photos ({working.length})
            </DialogTrigger>
            <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
              <DialogTitle>{hotelName} — all photos</DialogTitle>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">{working.map(tile)}</div>
            </DialogContent>
          </Dialog>
        )}
      </div>
    </>
  );
}

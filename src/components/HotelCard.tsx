import { Link } from "@tanstack/react-router";
import { bookingUrlFor } from "@/lib/booking-url";
import { HotelImage } from "@/components/HotelImage";
import { useState } from "react";
import { poolScoreValue, cardPoolSummary, cardFacts, primaryStatusLabel, type StatusHotel } from "@/lib/hotel-status";

/** Canonical record fields a listing card needs. One hotel = one record. */
export type CardHotel = StatusHotel & {
  id: string;
  slug: string;
  name: string;
  neighborhood: string | null;
  city?: string | null;
  pool_type: string | null;
  pool_score_0_10: number | null;
  pool_components: Record<string, number> | null;
  meta_rating_0_100: number | null;
  why_included: string | null;
  editorial_notes: string | null;
  season: string | null;
  pool_size: string | null;
  price_from_eur: number | null;
  hero_photo_url?: string | null;
  photo_urls?: string[] | null;
  cover_image_url: string | null;
  booking_url: string | null;
  affiliate_url?: string | null;
  verification_status: "verified" | "partially_verified" | "research_pending";
  last_verified_date: string | null;
};


export function HotelCard({ hotel, rank }: { hotel: CardHotel; rank: number }) {
  // Try each approved image in turn; with none left the card is not shown.
  const images = [hotel.hero_photo_url, ...(hotel.photo_urls ?? []), hotel.cover_image_url].filter(
    (u, i, a): u is string => Boolean(u) && a.indexOf(u) === i,
  );
  const [imgIndex, setImgIndex] = useState(0);
  const photoUrl = images[imgIndex] ?? null;
  const bookingUrl = bookingUrlFor(hotel);
  const score = poolScoreValue(hotel);
  const blurb = cardPoolSummary(hotel);
  const facts = cardFacts(hotel);
  const status = primaryStatusLabel(hotel);
  if (!photoUrl) return null;

  return (
    <article className="group relative overflow-hidden rounded-lg border border-border/60 bg-surface/60 p-6 shadow-card transition hover:border-primary/60 hover:bg-surface md:p-8">
      <div className="flex items-start gap-5 md:gap-6">
        <div className="relative shrink-0">
          {photoUrl ? (
            <div className="relative h-24 w-24 overflow-hidden rounded-md shadow-glow md:h-32 md:w-32">
              <HotelImage
                src={photoUrl}
                onError={() => {
                  console.warn(`[hotel-image] broken image for ${hotel.slug}: ${photoUrl}`);
                  setImgIndex((i) => i + 1);
                }}
                alt={`${hotel.name} pool`}
                width={256}
                height={256}
                sizes="(max-width: 768px) 96px, 128px"
                className="h-full w-full object-cover transition duration-700 group-hover:scale-[1.06]"
              />
              <span className="absolute left-1 top-1 flex h-8 w-8 items-center justify-center rounded-md bg-background/85 font-display text-base text-primary shadow-glow backdrop-blur md:h-10 md:w-10 md:text-xl">
                {rank}
              </span>
            </div>
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-md bg-gradient-aqua font-display text-3xl text-primary-foreground shadow-glow md:h-20 md:w-20 md:text-4xl">
              {rank}
            </div>
          )}
        </div>
        <div className="flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h3 className="font-display text-3xl tracking-wide group-hover:text-primary md:text-4xl">
              <Link
                to="/hotels/$slug"
                params={{ slug: hotel.slug }}
                className="after:absolute after:inset-0 after:content-['']"
              >
                {hotel.name}
              </Link>
            </h3>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {[hotel.neighborhood, hotel.city].filter(Boolean).join(", ")}
          </p>
          <p className="mt-3 text-sm">
            {score != null && <span className="font-display text-2xl text-primary">{score.toFixed(1)}/10</span>}
            <span className={score != null ? "ml-2 text-muted-foreground" : "text-muted-foreground"}>
              {score != null ? `· ${status}` : status}
            </span>
          </p>
          {blurb && <p className="mt-3 max-w-2xl text-base leading-relaxed text-foreground/90">{blurb}</p>}
          {facts.length > 0 && <p className="mt-2 text-sm text-muted-foreground">{facts.join(" · ")}</p>}
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <span className="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground">View pool review</span>
            {hotel.official_url && (
              <a href={hotel.official_url} target="_blank" rel="noopener noreferrer" className="relative z-10 text-muted-foreground underline-offset-4 hover:underline">
                Official website
              </a>
            )}
            {bookingUrl && (
              <a href={bookingUrl} target="_blank" rel="sponsored noopener noreferrer" className="relative z-10 text-muted-foreground underline-offset-4 hover:underline">
                Check availability
              </a>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

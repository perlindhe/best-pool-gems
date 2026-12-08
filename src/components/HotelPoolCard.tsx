import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { bookingUrlFor } from "@/lib/booking-url";
import type { RankedHotel } from "@/lib/rankings.functions";
import {
  CONFIDENCE_LABEL,
  calculatePoolScore,
  cardFacts,
  cardPoolSummary,
  getHotelDisplayWarnings,
  plural,
  poolScoreValue,
  primaryStatusLabel,
} from "@/lib/hotel-status";

/**
 * The one hotel card used on the home page (compact) and the rankings (ranking).
 * Status, score and facts all come from the central functions in hotel-status.
 */
export function HotelPoolCard({
  hotel,
  mode,
  position = null,
}: {
  hotel: RankedHotel;
  mode: "compact" | "ranking";
  position?: number | null;
}) {
  const images = [hotel.hero_photo_url, ...((hotel as { photo_urls?: string[] | null }).photo_urls ?? []), hotel.cover_image_url].filter(
    (u, i, a): u is string => typeof u === "string" && /^https?:\/\//.test(u) && a.indexOf(u) === i,
  );
  const [imgIndex, setImgIndex] = useState(0);
  const photo = images[imgIndex] ?? null;
  const result = calculatePoolScore(hotel);
  const pool = poolScoreValue(hotel);
  const status = primaryStatusLabel(hotel);
  const { warnings } = getHotelDisplayWarnings(hotel);
  const summary = warnings.includes("missing_pool_summary") ? null : cardPoolSummary(hotel);
  const facts = cardFacts(hotel).slice(0, 4);
  const destination = [hotel.neighborhood, hotel.city].filter(Boolean).join(", ");
  const ranking = mode === "ranking";

  return (
    <article
      className={
        ranking
          ? "group overflow-hidden rounded-xl border border-border/60 bg-surface/50 transition hover:border-primary/60 hover:shadow-glow md:grid md:grid-cols-[minmax(0,420px)_1fr]"
          : "group flex h-full flex-col overflow-hidden rounded-xl border border-border/60 bg-surface/50 transition hover:border-primary/60"
      }
    >
      <Link
        to="/hotels/$slug"
        params={{ slug: hotel.slug }}
        className="relative block aspect-[4/3] overflow-hidden bg-surface"
      >
        {photo ? (
          <img
            src={photo}
            alt={`Pool at ${hotel.name}`}
            onError={() => setImgIndex((i) => i + 1)}
            width={800}
            height={600}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition duration-700 group-hover:scale-[1.04]"
          />
        ) : (
          <div className="h-full w-full bg-gradient-aqua opacity-40" aria-hidden />
        )}
        {position != null && (
          <div className="absolute left-4 top-4 flex h-14 w-14 items-center justify-center rounded-md bg-gradient-aqua font-display text-2xl text-primary-foreground shadow-glow">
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

      <div className={ranking ? "flex flex-col gap-4 p-6 md:p-8" : "flex flex-1 flex-col gap-3 p-5"}>
        <div className="min-w-0">
          <Link
            to="/hotels/$slug"
            params={{ slug: hotel.slug }}
            className={`font-display tracking-wide transition hover:text-primary ${ranking ? "text-3xl md:text-4xl" : "text-2xl"}`}
          >
            {hotel.name}
          </Link>
          {destination && <p className="mt-1 text-sm text-muted-foreground">{destination}</p>}
        </div>

        <div>
          <p className="text-sm">
            {pool != null && <span className="font-display text-xl text-primary">{pool.toFixed(1)}/10</span>}
            <span className={pool != null ? "ml-2 text-muted-foreground" : "text-muted-foreground"}>
              {pool != null ? `· ${ranking ? CONFIDENCE_LABEL[result.confidence] : status}` : status}
            </span>
          </p>
          {pool != null && (
            <p className="mt-1 text-xs text-muted-foreground">
              {result.factorsUsed} of 5 factors · {plural(result.reviewCount, "pool review")}
            </p>
          )}
        </div>

        {summary && (
          <p className={`leading-relaxed text-foreground/90 ${ranking ? "line-clamp-3 text-base" : "line-clamp-2 text-sm"}`}>
            {summary}
          </p>
        )}
        {facts.length > 0 && <p className="text-sm text-muted-foreground">{facts.join(" · ")}</p>}

        {ranking && (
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
        )}
      </div>
    </article>
  );
}

import { MessagesSquare } from "lucide-react";
import { SectionIcon } from "@/components/SectionHeading";
import type { PoolQuote } from "@/server/hotel-detail.server";

function sourceLabel(s: string) {
  if (s === "tripadvisor") return "TripAdvisor";
  if (s === "google") return "Google";
  if (s === "reddit") return "Reddit";
  if (s === "youtube") return "YouTube";
  if (s === "web") return "Web";
  return s;
}

function QuoteItem({ q }: { q: PoolQuote }) {
  return (
    <li className="rounded-lg border border-border/60 bg-background/40 p-4">
      <p className="text-sm leading-relaxed text-foreground/90">&ldquo;{q.quote}&rdquo;</p>
      <p className="mt-3 flex items-center justify-between gap-3 text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
        <span>{q.author ? `— ${q.author}` : "— Verified guest"}</span>
        {q.source_url ? (
          <a
            href={q.source_url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="shrink-0 text-primary hover:underline"
          >
            {sourceLabel(q.source)} ↗
          </a>
        ) : (
          <span className="shrink-0">{sourceLabel(q.source)}</span>
        )}
      </p>
    </li>
  );
}

export function PoolSentimentPanel({
  hotelName,
  quotes,
}: {
  hotelName: string;
  quotes: PoolQuote[];
}) {
  // Quotes arrive pre-filtered: only positive, mixed and critical pool comments.
  const positive = quotes.filter((q) => q.sentiment === "positive");
  const negative = quotes.filter((q) => q.sentiment === "critical");
  const neutral = quotes.filter((q) => q.sentiment === "mixed");
  const usable = quotes;

  return (
    <section className="mx-auto max-w-6xl px-6 pb-12">
      <div className="rounded-lg border border-border/60 bg-surface/50 p-6 md:p-8">
        <div className="flex items-start gap-4">
          <SectionIcon icon={MessagesSquare} />
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-primary">Full transparency</p>
            <h2 className="mt-2 font-display text-3xl tracking-wide md:text-4xl">
              Every pool comment we found
            </h2>
          </div>
        </div>
        {usable.length === 0 ? (
          <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
            No substantive pool-specific guest comments are available yet.
          </p>
        ) : (<>
        <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
          All {usable.length} pool-specific guest {usable.length === 1 ? "comment" : "comments"} about the pool at {hotelName} —
          praise and criticism alike, unedited and linked to their source.
        </p>

        <div className="mt-8 grid gap-8 md:grid-cols-2">
          <div>
            <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
              Positive · {positive.length}
            </p>
            {positive.length > 0 ? (
              <ul className="mt-4 space-y-3">
                {positive.map((q, i) => (
                  <QuoteItem key={`p-${i}`} q={q} />
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">
                No clearly positive pool comments found yet.
              </p>
            )}
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
              Critical · {negative.length}
            </p>
            {negative.length > 0 ? (
              <ul className="mt-4 space-y-3">
                {negative.map((q, i) => (
                  <QuoteItem key={`n-${i}`} q={q} />
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">
                No critical pool comments found yet. We publish them as soon as we find any.
              </p>
            )}
          </div>
        </div>

        {neutral.length > 0 && (
          <div className="mt-8">
            <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
              Mixed · {neutral.length}
            </p>
            <ul className="mt-4 grid gap-3 md:grid-cols-2">
              {neutral.map((q, i) => (
                <QuoteItem key={`m-${i}`} q={q} />
              ))}
            </ul>
          </div>
        )}

        <p className="mt-6 text-[10px] uppercase tracking-[0.22em] text-muted-foreground/80">
          Comments are grouped by tone and shown verbatim. We never remove
          negative feedback.
        </p>
        </>)}
      </div>
    </section>
  );
}

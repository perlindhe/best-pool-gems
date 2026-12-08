import {
  calculateVerificationStatus,
  primaryStatusLabel,
  type HotelStatus,
  type StatusHotel,
  type StatusPool,
} from "@/lib/hotel-status";

const TONE: Record<HotelStatus, { icon: string; tone: string }> = {
  fully_verified: { icon: "✓", tone: "border-primary/60 text-primary" },
  partially_verified: { icon: "◐", tone: "border-border/70 text-foreground/80" },
  research_pending: { icon: "○", tone: "border-border/60 text-muted-foreground" },
  conflicting_data: { icon: "!", tone: "border-border/70 text-foreground/80" },
  no_active_pool: { icon: "—", tone: "border-border/60 text-muted-foreground" },
};

/**
 * The one badge on the site. It never receives a status — it derives it from
 * the canonical record through the central function, so no page can show a
 * different verification state than another.
 */
export function VerificationBadge({
  hotel,
  pools,
  date,
  className = "",
}: {
  hotel: StatusHotel;
  /** Pool records, when the page has them — the status is derived from them. */
  pools?: StatusPool[];
  date?: string | null;
  className?: string;
}) {
  const status = calculateVerificationStatus(hotel, pools);
  void date;
  const { icon, tone } = TONE[status];
  const label = primaryStatusLabel(hotel, pools);

  return (
    <span
      data-derived="status"
      data-status={status}
      className={`inline-flex items-center gap-1.5 rounded-sm border bg-background/90 px-2.5 py-1 text-xs font-medium ${tone} ${className}`}
    >
      <span aria-hidden>{icon}</span>
      {label}
    </span>
  );
}

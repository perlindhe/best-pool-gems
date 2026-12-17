import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type PoolQualityRow = {
  id: string;
  slug: string;
  name: string;
  destination: string;
  score: number | null;
  status: "High" | "Medium" | "Preliminary" | "Early" | "Pending";
  reviewCount: number;
  factorsUsed: number;
  missing: string[];
  heroUrl: string | null;
  /** Next action assuming the hero loads; the page swaps in "Fix hero image" when it does not. */
  nextIfHeroOk: string;
};

/** Read-only overview of the published hotels — same records and functions as the public site. */
export const getPoolQuality = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { ensureAdmin } = await import("@/lib/qa.functions");
    await ensureAdmin(context.userId);
    const { listCanonicalHotels } = await import("@/server/canonical-hotels.server");
    const { calculatePoolScore, missingScoreFactors, qualityStatus, poolQualityNextAction } = await import("@/lib/hotel-status");
    const { hotels } = await listCanonicalHotels();
    const rows: PoolQualityRow[] = hotels.map((h) => {
      const r = calculatePoolScore(h);
      const x = h as unknown as { hero_photo_url?: string | null; cover_image_url: string | null };
      return {
        id: h.id,
        slug: h.slug,
        name: h.name,
        destination: [h.city, h.country].filter(Boolean).join(", "),
        score: r.score,
        status: qualityStatus(h),
        reviewCount: r.reviewCount,
        factorsUsed: r.factorsUsed,
        missing: missingScoreFactors(h),
        heroUrl: x.hero_photo_url ?? x.cover_image_url ?? null,
        nextIfHeroOk: poolQualityNextAction(h, Boolean(x.hero_photo_url ?? x.cover_image_url)),
      };
    });
    return { rows };
  });

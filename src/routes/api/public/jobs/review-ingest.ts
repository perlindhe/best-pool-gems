import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/**
 * Weekly data check (new reviews, duplicates, scores, ranking totals, run report).
 * Only the managed scheduler can call it. Call caps, the 6-day interval and monthly
 * budgets are enforced inside runReviewIngest, and only one check runs at a time,
 * so extra calls cannot spend more or overlap.
 */
export const Route = createFileRoute("/api/public/jobs/review-ingest")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { runWeeklyCheck } = await import("@/server/weekly-check.server");
        const result = await runWeeklyCheck();
        if ("skipped" in result) return Response.json({ ok: true, skipped: result.skipped });
        return Response.json({ ok: result.status === "completed", status: result.status, errors: result.errors.length, warnings: result.warnings.length });
      },
    },
  },
});

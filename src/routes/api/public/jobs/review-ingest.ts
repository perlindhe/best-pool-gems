import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/**
 * Weekly pool-review ingest. Only the managed scheduler can call it.
 * Call caps, the 6-day interval and monthly budgets are enforced inside runReviewIngest,
 * so extra calls do nothing.
 */
export const Route = createFileRoute("/api/public/jobs/review-ingest")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { runReviewIngest } = await import("@/server/review-ingest.server");
        const result = await runReviewIngest();
        return Response.json({ ok: true, result });
      },
    },
  },
});

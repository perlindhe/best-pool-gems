ALTER TABLE public.pool_comments ADD COLUMN IF NOT EXISTS external_review_id text;
ALTER TABLE public.pool_comments ADD COLUMN IF NOT EXISTS classification_confidence numeric;
CREATE UNIQUE INDEX IF NOT EXISTS pool_comments_source_external_id_unique
  ON public.pool_comments (source, external_review_id) WHERE external_review_id IS NOT NULL;

CREATE TABLE public.review_ingest_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  hotels_checked integer NOT NULL DEFAULT 0,
  reviews_fetched integer NOT NULL DEFAULT 0,
  reviews_accepted integer NOT NULL DEFAULT 0,
  reviews_rejected integer NOT NULL DEFAULT 0,
  scores_updated integer NOT NULL DEFAULT 0,
  errors_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'running',
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);
GRANT SELECT ON public.review_ingest_runs TO authenticated;
GRANT ALL ON public.review_ingest_runs TO service_role;
ALTER TABLE public.review_ingest_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY review_ingest_runs_admin_read ON public.review_ingest_runs
  FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));
CREATE UNIQUE INDEX review_ingest_one_running ON public.review_ingest_runs ((status)) WHERE status = 'running';

CREATE TABLE public.review_ingest_checks (
  hotel_id uuid PRIMARY KEY REFERENCES public.hotels(id) ON DELETE CASCADE,
  checked_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.review_ingest_checks TO authenticated;
GRANT ALL ON public.review_ingest_checks TO service_role;
ALTER TABLE public.review_ingest_checks ENABLE ROW LEVEL SECURITY;
CREATE POLICY review_ingest_checks_admin_read ON public.review_ingest_checks
  FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));
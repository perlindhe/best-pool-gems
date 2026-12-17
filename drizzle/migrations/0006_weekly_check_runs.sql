CREATE TABLE public.weekly_check_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running',
  new_reviews integer NOT NULL DEFAULT 0,
  reviews_accepted integer NOT NULL DEFAULT 0,
  reviews_rejected integer NOT NULL DEFAULT 0,
  duplicates integer NOT NULL DEFAULT 0,
  hotels_recalculated integer NOT NULL DEFAULT 0,
  hotels_hidden integer NOT NULL DEFAULT 0,
  errors_count integer NOT NULL DEFAULT 0,
  warnings_count integer NOT NULL DEFAULT 0,
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE UNIQUE INDEX weekly_check_one_running ON public.weekly_check_runs (status) WHERE status = 'running';
CREATE INDEX weekly_check_runs_started_idx ON public.weekly_check_runs (started_at DESC);
GRANT SELECT ON public.weekly_check_runs TO authenticated;
GRANT ALL ON public.weekly_check_runs TO service_role;
ALTER TABLE public.weekly_check_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY weekly_check_runs_admin_read ON public.weekly_check_runs FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));
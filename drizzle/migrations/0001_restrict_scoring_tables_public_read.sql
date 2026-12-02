DROP POLICY IF EXISTS "settings_public_read" ON public.scoring_settings;
DROP POLICY IF EXISTS "pool_scores_public_read" ON public.pool_scores;
DROP POLICY IF EXISTS "meta_scores_public_read" ON public.meta_scores;
REVOKE SELECT ON public.scoring_settings, public.pool_scores, public.meta_scores FROM anon;
ALTER TABLE public.pool_comments ADD COLUMN pool_specificity text;
ALTER TABLE public.pool_comments ADD CONSTRAINT pool_comments_pool_specificity_chk
  CHECK (pool_specificity IS NULL OR pool_specificity IN ('pool_specific','too_generic','not_pool_specific','uncertain'));
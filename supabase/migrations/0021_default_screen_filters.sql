-- Migration 0021: Non-destructive addition of customizable default screen filters
-- Allows company-wide defaults (company_settings.default_screen_filters)
-- and per-user personal defaults (profiles.screen_filter_preferences).

ALTER TABLE public.company_settings
  ADD COLUMN IF NOT EXISTS default_screen_filters JSONB DEFAULT NULL;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS screen_filter_preferences JSONB DEFAULT NULL;

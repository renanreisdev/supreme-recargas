-- Migration 0022: Per-user accessibility preferences (font zoom scale & high legibility)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS accessibility_preferences JSONB DEFAULT NULL;

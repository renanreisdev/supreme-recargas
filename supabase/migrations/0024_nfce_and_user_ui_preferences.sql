-- Migration 0024: Optional/Mandatory NFC-e on external delivery & Per-user UI preferences
-- (sidebar mode, customizable keyboard shortcuts, and configurable table columns)
ALTER TABLE public.company_settings
  ADD COLUMN IF NOT EXISTS require_nfce_on_external_delivery BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS ui_preferences JSONB DEFAULT NULL;

-- 0020_receipt_layout_style.sql
-- Additive migration for customizable receipt font, font size, line height and margins (mm).
ALTER TABLE public.company_settings
ADD COLUMN IF NOT EXISTS receipt_style_config jsonb;

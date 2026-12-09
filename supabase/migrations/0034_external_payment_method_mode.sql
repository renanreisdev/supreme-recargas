-- MIGRATION 0034: Registro configurável da forma de pagamento na baixa externa (Outro PDV)
ALTER TABLE public.company_settings
  ADD COLUMN IF NOT EXISTS external_payment_method_mode TEXT NOT NULL DEFAULT 'NONE';

ALTER TABLE public.company_settings
  DROP CONSTRAINT IF EXISTS chk_company_settings_external_payment_method_mode;

ALTER TABLE public.company_settings
  ADD CONSTRAINT chk_company_settings_external_payment_method_mode
  CHECK (external_payment_method_mode IN ('NONE', 'OPTIONAL', 'REQUIRED'));

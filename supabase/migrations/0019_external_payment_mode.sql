-- ============================================================================
-- MIGRATION 0019: MODO SOMENTE OPERACIONAL (PAGAMENTO EM OUTRO SISTEMA)
-- Adiciona external_payment_mode em company_settings (não destrutivo).
-- ============================================================================

ALTER TABLE public.company_settings
  ADD COLUMN IF NOT EXISTS external_payment_mode boolean DEFAULT false;

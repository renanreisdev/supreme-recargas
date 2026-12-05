-- ============================================================================
-- MIGRATION 0023: SERVICE CUSTOM / VARIABLE PRICE (ZERO-BASED EDITABLE)
-- Permite cadastrar serviços com valor inicial R$ 0,00 ajustáveis na abertura
-- e/ou fechamento (baixa) da OS, mutuamente exclusivo com cortesia.
-- ============================================================================

ALTER TABLE services
  ADD COLUMN IF NOT EXISTS allow_custom_price BOOLEAN NOT NULL DEFAULT FALSE;

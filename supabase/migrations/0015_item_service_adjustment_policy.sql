-- 0015_item_service_adjustment_policy.sql
-- Configuracao aditiva do modo de exibicao/historico ao trocar servicos de um item na Bancada/OS.
-- Nenhuma alteracao destrutiva em dados existentes.

ALTER TABLE public.company_settings
  ADD COLUMN IF NOT EXISTS service_change_mode TEXT NOT NULL DEFAULT 'REPLACE';

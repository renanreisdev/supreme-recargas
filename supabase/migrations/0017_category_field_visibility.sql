-- 0017_category_field_visibility.sql
-- Configuracao aditiva por categoria para visibilidade do Checklist de Entrada e Peso de Entrada
-- ('BOTH' = Balcao + Bancada Tecnica | 'WORKBENCH_ONLY' = Somente na Bancada Tecnica)

ALTER TABLE public.item_categories
  ADD COLUMN IF NOT EXISTS checklist_visibility TEXT NOT NULL DEFAULT 'BOTH',
  ADD COLUMN IF NOT EXISTS input_weight_visibility TEXT NOT NULL DEFAULT 'BOTH';

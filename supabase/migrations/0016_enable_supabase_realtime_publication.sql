-- 0016_enable_supabase_realtime_publication.sql
-- Ativa publicacao Supabase Realtime para todas as tabelas operacionais, catalogo, Kanban, configuracoes e permissoes.
-- Operacao puramente de metadado (nao altera estrutura nem dados existentes).

DO $$
DECLARE
  t TEXT;
  tables TEXT[] := ARRAY[
    'service_orders',
    'service_order_items',
    'service_order_item_services',
    'customers',
    'payments',
    'cash_registers',
    'cash_register_movements',
    'item_models',
    'services',
    'item_categories',
    'brands',
    'workflow_states',
    'company_settings',
    'profiles',
    'permission_groups',
    'companies'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

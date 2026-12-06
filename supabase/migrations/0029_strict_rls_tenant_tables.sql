-- ============================================================================
-- MIGRATION 0029: SECURITY REMEDIATION (PART 1B — STRICT RLS ON ALL 30 TENANT TABLES)
-- Applied to Supabase as: rls_strict_tenant_tables
-- ============================================================================

DO $$
DECLARE
  t TEXT;
  old_name TEXT;
  new_name TEXT;
  tenant_tables TEXT[] := ARRAY[
    'brands',
    'cartridge_brands',
    'cartridge_entries',
    'cartridge_model_prices',
    'cartridge_models',
    'cartridge_status_history',
    'cartridges',
    'cash_register_movements',
    'cash_registers',
    'company_settings',
    'customer_assets',
    'customers',
    'deliveries',
    'document_sequences',
    'item_attribute_definitions',
    'item_categories',
    'item_models',
    'item_variants',
    'order_status_history',
    'payments',
    'service_categories',
    'service_field_definitions',
    'service_order_item_services',
    'service_order_items',
    'service_orders',
    'service_price_rules',
    'service_prices',
    'service_result_definitions',
    'services',
    'workflow_states'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    old_name := 'Allow public access ' || t;
    new_name := 'tenant_strict_' || t;

    EXECUTE format('
      ALTER POLICY %I ON public.%I
      TO authenticated
      USING (tenant_id = public.current_tenant_id() OR public.current_user_role() = ''SUPER_ADMIN'')
      WITH CHECK (tenant_id = public.current_tenant_id() OR public.current_user_role() = ''SUPER_ADMIN'');
    ', old_name, t);

    EXECUTE format('
      ALTER POLICY %I ON public.%I RENAME TO %I;
    ', old_name, t, new_name);
  END LOOP;
END $$;

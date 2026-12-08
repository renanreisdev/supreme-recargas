-- ============================================================================
-- MIGRATION 0032: SECURITY AUDIT REMEDIATION
-- Fixes:
--   C1-01: Column-level REVOKE on profiles secrets + get_my_session_state() RPC
--   C1-02: Harden legacy generate_next_entry_number(UUID)
--   C1-03: Enable RLS on plans & drop residual permissive policies from 0002/0004
--   C2-02: Role hierarchy & self-update hardening in enforce_profile_security_and_plan_limit()
--   C2-01: Granular RBAC in current_user_has_permission(), split RLS policies, and
--          enforce_service_order_rbac() + enforce_customer_lgpd_anonymization()
--   C5-02: Enforce raster image data URL allowlist inside get_public_order_tracking()
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. C1-01: Column-level protection on public.profiles + get_my_session_state()
-- ----------------------------------------------------------------------------
REVOKE SELECT (password, active_session_token, active_session_ip)
  ON public.profiles FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_my_session_state()
RETURNS TABLE (
  active_session_token TEXT,
  is_active BOOLEAN,
  inactivity_timeout_minutes INT,
  active_session_device TEXT,
  active_session_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    p.active_session_token,
    p.is_active,
    p.inactivity_timeout_minutes,
    p.active_session_device,
    p.active_session_at
  FROM public.profiles p
  WHERE p.id = auth.uid()
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_my_session_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_session_state() TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. C1-02: Harden legacy generate_next_entry_number(UUID)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.generate_next_entry_number(UUID) FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.generate_next_entry_number(p_tenant_id UUID)
RETURNS TABLE (
  out_entry_number VARCHAR(30),
  out_sequence INT,
  out_year INT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_tenant UUID;
  v_caller_role   TEXT;
  current_yr      INT;
  next_seq        INT;
BEGIN
  IF NOT (auth.uid() IS NULL AND (auth.role() = 'service_role' OR current_user IN ('postgres', 'supabase_admin'))) THEN
    v_caller_tenant := public.current_tenant_id();
    v_caller_role := public.current_user_role();
    IF v_caller_tenant IS NULL OR (v_caller_role <> 'SUPER_ADMIN' AND p_tenant_id IS DISTINCT FROM v_caller_tenant) THEN
      RAISE EXCEPTION 'Acesso negado ao tenant solicitado' USING ERRCODE = '42501';
    END IF;
  END IF;

  current_yr := EXTRACT(YEAR FROM NOW())::INT;

  PERFORM pg_advisory_xact_lock(hashtext('entry-' || p_tenant_id::text || '-' || current_yr::text));

  SELECT COALESCE(MAX(entry_sequence), 0) + 1 INTO next_seq
  FROM public.cartridge_entries
  WHERE tenant_id = p_tenant_id AND entry_year = current_yr;

  out_year := current_yr;
  out_sequence := next_seq;
  out_entry_number := current_yr || '-' || LPAD(next_seq::TEXT, 6, '0');

  RETURN NEXT;
END;
$$;

GRANT EXECUTE ON FUNCTION public.generate_next_entry_number(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. C1-03: Ensure RLS enabled on plans & drop legacy policies from 0002/0004
-- ----------------------------------------------------------------------------
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS companies_tenant_select ON public.companies;
DROP POLICY IF EXISTS profiles_tenant_select ON public.profiles;
DROP POLICY IF EXISTS profiles_admin_insert_update ON public.profiles;
DROP POLICY IF EXISTS customers_tenant_isolation ON public.customers;
DROP POLICY IF EXISTS cartridge_brands_tenant_isolation ON public.cartridge_brands;
DROP POLICY IF EXISTS cartridge_models_tenant_isolation ON public.cartridge_models;
DROP POLICY IF EXISTS service_prices_tenant_isolation ON public.service_prices;
DROP POLICY IF EXISTS cartridge_model_prices_tenant_isolation ON public.cartridge_model_prices;
DROP POLICY IF EXISTS cartridge_entries_tenant_isolation ON public.cartridge_entries;
DROP POLICY IF EXISTS cartridges_tenant_isolation ON public.cartridges;
DROP POLICY IF EXISTS status_history_tenant_isolation ON public.cartridge_status_history;
DROP POLICY IF EXISTS deliveries_tenant_isolation ON public.deliveries;
DROP POLICY IF EXISTS audit_logs_tenant_isolation ON public.audit_logs;
DROP POLICY IF EXISTS company_settings_tenant_isolation ON public.company_settings;

DROP POLICY IF EXISTS item_categories_isolation ON public.item_categories;
DROP POLICY IF EXISTS brands_isolation ON public.brands;
DROP POLICY IF EXISTS item_models_isolation ON public.item_models;
DROP POLICY IF EXISTS customer_assets_isolation ON public.customer_assets;
DROP POLICY IF EXISTS services_isolation ON public.services;
DROP POLICY IF EXISTS service_orders_isolation ON public.service_orders;
DROP POLICY IF EXISTS service_order_items_isolation ON public.service_order_items;
DROP POLICY IF EXISTS payments_isolation ON public.payments;

-- ----------------------------------------------------------------------------
-- 4. C2-02: Harden enforce_profile_security_and_plan_limit()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_profile_security_and_plan_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_role   TEXT;
  v_caller_tenant UUID;
  v_active_count  INT;
  v_limit         INT;
BEGIN
  IF auth.uid() IS NULL AND (auth.role() = 'service_role' OR current_user IN ('postgres', 'supabase_admin')) THEN
    RETURN NEW;
  END IF;

  v_caller_role := public.current_user_role();
  v_caller_tenant := public.current_tenant_id();

  IF v_caller_role IS DISTINCT FROM 'SUPER_ADMIN' THEN
    IF NEW.role::TEXT = 'SUPER_ADMIN' THEN
      RAISE EXCEPTION 'Somente SUPER_ADMIN pode atribuir role SUPER_ADMIN' USING ERRCODE = '42501';
    END IF;

    IF TG_OP = 'UPDATE' AND OLD.role::TEXT = 'SUPER_ADMIN' THEN
      RAISE EXCEPTION 'Somente SUPER_ADMIN pode alterar perfil SUPER_ADMIN' USING ERRCODE = '42501';
    END IF;

    IF v_caller_tenant IS NULL OR NEW.tenant_id IS DISTINCT FROM v_caller_tenant THEN
      RAISE EXCEPTION 'Operação cross-tenant bloqueada em profiles' USING ERRCODE = '42501';
    END IF;

    IF v_caller_role IS DISTINCT FROM 'ADMINISTRADOR' THEN
      IF NEW.role::TEXT = 'ADMINISTRADOR' THEN
        RAISE EXCEPTION 'Somente ADMINISTRADOR ou SUPER_ADMIN pode atribuir role ADMINISTRADOR' USING ERRCODE = '42501';
      END IF;
      IF TG_OP = 'UPDATE' AND OLD.role::TEXT IN ('SUPER_ADMIN', 'ADMINISTRADOR') THEN
        RAISE EXCEPTION 'Usuário sem papel administrativo não pode modificar perfil ADMINISTRADOR' USING ERRCODE = '42501';
      END IF;
    END IF;

    IF TG_OP = 'UPDATE' AND auth.uid() = OLD.id THEN
      IF NEW.role IS DISTINCT FROM OLD.role
         OR NEW.custom_permissions IS DISTINCT FROM OLD.custom_permissions
         OR NEW.group_id IS DISTINCT FROM OLD.group_id
         OR NEW.group_name IS DISTINCT FROM OLD.group_name
         OR NEW.max_discount_percent IS DISTINCT FROM OLD.max_discount_percent
         OR NEW.is_active IS DISTINCT FROM OLD.is_active
         OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
         OR NEW.password IS DISTINCT FROM OLD.password
         OR NEW.must_change_password IS DISTINCT FROM OLD.must_change_password
         OR NEW.email IS DISTINCT FROM OLD.email
         OR (NEW.active_session_token IS NOT NULL AND NEW.active_session_token IS DISTINCT FROM OLD.active_session_token) THEN
        RAISE EXCEPTION 'Auto-escalonamento ou alteração própria de credenciais/privilégios bloqueado' USING ERRCODE = '42501';
      END IF;
    END IF;

    IF (TG_OP = 'INSERT' AND COALESCE(NEW.is_active, TRUE))
       OR (TG_OP = 'UPDATE' AND COALESCE(NEW.is_active, TRUE) AND NOT COALESCE(OLD.is_active, TRUE)) THEN
      SELECT COALESCE(s.custom_max_users, p.max_users, 3) + COALESCE(s.extra_users, 0)
      INTO v_limit
      FROM public.subscriptions s
      JOIN public.plans p ON p.id = s.plan_id
      WHERE s.tenant_id = NEW.tenant_id
        AND s.status IN ('ACTIVE', 'TRIAL')
      ORDER BY s.created_at DESC
      LIMIT 1;

      SELECT COUNT(*) INTO v_active_count
      FROM public.profiles
      WHERE tenant_id = NEW.tenant_id
        AND COALESCE(is_active, TRUE) = TRUE
        AND id <> NEW.id;

      IF v_limit IS NOT NULL AND v_active_count >= v_limit THEN
        RAISE EXCEPTION 'Limite máximo de usuários do plano (%) atingido', v_limit USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. C2-01: Upgrade current_user_has_permission() with full role fallback matrix
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_user_has_permission(p_perm TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prof  RECORD;
  v_group JSONB;
  v_val   TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT id, tenant_id, role::TEXT AS role, is_active, custom_permissions, group_id
  INTO v_prof
  FROM public.profiles
  WHERE id = auth.uid()
  LIMIT 1;

  IF NOT FOUND OR v_prof.is_active = FALSE THEN
    RETURN FALSE;
  END IF;

  IF v_prof.role IN ('SUPER_ADMIN', 'ADMINISTRADOR') THEN
    RETURN TRUE;
  END IF;

  IF v_prof.custom_permissions IS NOT NULL AND (v_prof.custom_permissions ? p_perm) THEN
    v_val := v_prof.custom_permissions ->> p_perm;
    IF v_val IN ('true', 'false') THEN
      RETURN v_val::BOOLEAN;
    END IF;
  END IF;

  IF v_prof.group_id IS NOT NULL THEN
    SELECT permissions INTO v_group
    FROM public.permission_groups
    WHERE id::TEXT = v_prof.group_id::TEXT
      AND (tenant_id = v_prof.tenant_id OR is_system_default = TRUE)
    LIMIT 1;

    IF v_group IS NOT NULL AND (v_group ? p_perm) THEN
      v_val := v_group ->> p_perm;
      IF v_val IN ('true', 'false') THEN
        RETURN v_val::BOOLEAN;
      END IF;
    END IF;
  END IF;

  IF v_prof.role = 'ATENDENTE' AND p_perm IN (
    'create_entry',
    'view_entries',
    'view_pickup_reminders',
    'register_delivery',
    'print_ticket',
    'view_customers',
    'create_customer',
    'edit_customer',
    'orders_view',
    'orders_create',
    'orders_print',
    'cash_register_operate',
    'cash_register_sangria',
    'cash_register_close'
  ) THEN
    RETURN TRUE;
  END IF;

  IF v_prof.role = 'TECNICO' AND p_perm IN (
    'technical_workbench',
    'register_weight',
    'register_diagnosis',
    'update_tech_status',
    'technical_update',
    'view_entries',
    'orders_view'
  ) THEN
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. C2-01: Split blanket FOR ALL policies into operation/permission policies
-- ----------------------------------------------------------------------------

-- company_settings
DROP POLICY IF EXISTS tenant_strict_company_settings ON public.company_settings;
DROP POLICY IF EXISTS company_settings_select_tenant ON public.company_settings;
DROP POLICY IF EXISTS company_settings_write_admin ON public.company_settings;
CREATE POLICY company_settings_select_tenant ON public.company_settings
  FOR SELECT TO authenticated
  USING (tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN');
CREATE POLICY company_settings_write_admin ON public.company_settings
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'SUPER_ADMIN' OR (tenant_id = public.current_tenant_id() AND public.current_user_has_permission('manage_company')))
  WITH CHECK (public.current_user_role() = 'SUPER_ADMIN' OR (tenant_id = public.current_tenant_id() AND public.current_user_has_permission('manage_company')));

-- workflow_states
DROP POLICY IF EXISTS tenant_strict_workflow_states ON public.workflow_states;
DROP POLICY IF EXISTS workflow_states_select_tenant ON public.workflow_states;
DROP POLICY IF EXISTS workflow_states_write_authorized ON public.workflow_states;
CREATE POLICY workflow_states_select_tenant ON public.workflow_states
  FOR SELECT TO authenticated
  USING (tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN');
CREATE POLICY workflow_states_write_authorized ON public.workflow_states
  FOR ALL TO authenticated
  USING (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      tenant_id = public.current_tenant_id()
      AND (
        public.current_user_has_permission('customize_kanban')
        OR public.current_user_has_permission('manage_models')
        OR public.current_user_has_permission('catalog_manage')
        OR public.current_user_has_permission('manage_company')
      )
    )
  )
  WITH CHECK (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      tenant_id = public.current_tenant_id()
      AND (
        public.current_user_has_permission('customize_kanban')
        OR public.current_user_has_permission('manage_models')
        OR public.current_user_has_permission('catalog_manage')
        OR public.current_user_has_permission('manage_company')
      )
    )
  );

-- Catalog tables
DO $$
DECLARE
  t TEXT;
  catalog_tables TEXT[] := ARRAY[
    'brands',
    'item_categories',
    'item_models',
    'item_variants',
    'item_attribute_definitions',
    'services',
    'service_categories',
    'service_price_rules',
    'service_prices',
    'service_field_definitions',
    'service_result_definitions',
    'cartridge_brands',
    'cartridge_models',
    'cartridge_model_prices'
  ];
BEGIN
  FOREACH t IN ARRAY catalog_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', 'tenant_strict_' || t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_select_tenant', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_write_catalog', t);

    EXECUTE format('
      CREATE POLICY %I ON public.%I
      FOR SELECT TO authenticated
      USING (tenant_id = public.current_tenant_id() OR public.current_user_role() = ''SUPER_ADMIN'');
    ', t || '_select_tenant', t);

    EXECUTE format('
      CREATE POLICY %I ON public.%I
      FOR ALL TO authenticated
      USING (
        public.current_user_role() = ''SUPER_ADMIN''
        OR (
          tenant_id = public.current_tenant_id()
          AND (
            public.current_user_has_permission(''manage_models'')
            OR public.current_user_has_permission(''manage_services'')
            OR public.current_user_has_permission(''manage_prices'')
            OR public.current_user_has_permission(''catalog_manage'')
            OR public.current_user_has_permission(''manage_company'')
          )
        )
      )
      WITH CHECK (
        public.current_user_role() = ''SUPER_ADMIN''
        OR (
          tenant_id = public.current_tenant_id()
          AND (
            public.current_user_has_permission(''manage_models'')
            OR public.current_user_has_permission(''manage_services'')
            OR public.current_user_has_permission(''manage_prices'')
            OR public.current_user_has_permission(''catalog_manage'')
            OR public.current_user_has_permission(''manage_company'')
          )
        )
      );
    ', t || '_write_catalog', t);
  END LOOP;
END $$;

-- customers
DROP POLICY IF EXISTS tenant_strict_customers ON public.customers;
DROP POLICY IF EXISTS customers_select_tenant ON public.customers;
DROP POLICY IF EXISTS customers_insert_authorized ON public.customers;
DROP POLICY IF EXISTS customers_update_authorized ON public.customers;
DROP POLICY IF EXISTS customers_delete_admin ON public.customers;
CREATE POLICY customers_select_tenant ON public.customers
  FOR SELECT TO authenticated
  USING (tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN');
CREATE POLICY customers_insert_authorized ON public.customers
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      tenant_id = public.current_tenant_id()
      AND (
        public.current_user_has_permission('create_customer')
        OR public.current_user_has_permission('create_entry')
        OR public.current_user_has_permission('orders_create')
      )
    )
  );
CREATE POLICY customers_update_authorized ON public.customers
  FOR UPDATE TO authenticated
  USING (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      tenant_id = public.current_tenant_id()
      AND (
        public.current_user_has_permission('edit_customer')
        OR public.current_user_has_permission('create_customer')
        OR public.current_user_has_permission('manage_company')
      )
    )
  )
  WITH CHECK (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      tenant_id = public.current_tenant_id()
      AND (
        public.current_user_has_permission('edit_customer')
        OR public.current_user_has_permission('create_customer')
        OR public.current_user_has_permission('manage_company')
      )
    )
  );
CREATE POLICY customers_delete_admin ON public.customers
  FOR DELETE TO authenticated
  USING (
    public.current_user_role() IN ('SUPER_ADMIN', 'ADMINISTRADOR')
    AND (public.current_user_role() = 'SUPER_ADMIN' OR tenant_id = public.current_tenant_id())
    OR (tenant_id = public.current_tenant_id() AND public.current_user_has_permission('manage_company'))
  );

CREATE OR REPLACE FUNCTION public.enforce_customer_lgpd_anonymization()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF auth.uid() IS NULL AND (auth.role() = 'service_role' OR current_user IN ('postgres', 'supabase_admin')) THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.is_anonymized, FALSE) = TRUE AND COALESCE(OLD.is_anonymized, FALSE) = FALSE THEN
    v_role := public.current_user_role();
    IF v_role NOT IN ('SUPER_ADMIN', 'ADMINISTRADOR') AND NOT public.current_user_has_permission('manage_company') THEN
      RAISE EXCEPTION 'Somente administradores podem executar anonimização LGPD de clientes' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_customer_lgpd_anonymization ON public.customers;
CREATE TRIGGER trg_enforce_customer_lgpd_anonymization
BEFORE UPDATE ON public.customers
FOR EACH ROW EXECUTE FUNCTION public.enforce_customer_lgpd_anonymization();

-- service_orders
DROP POLICY IF EXISTS tenant_strict_service_orders ON public.service_orders;
DROP POLICY IF EXISTS service_orders_select_tenant ON public.service_orders;
DROP POLICY IF EXISTS service_orders_insert_authorized ON public.service_orders;
DROP POLICY IF EXISTS service_orders_update_authorized ON public.service_orders;
DROP POLICY IF EXISTS service_orders_delete_authorized ON public.service_orders;
CREATE POLICY service_orders_select_tenant ON public.service_orders
  FOR SELECT TO authenticated
  USING (tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN');
CREATE POLICY service_orders_insert_authorized ON public.service_orders
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      tenant_id = public.current_tenant_id()
      AND (
        public.current_user_has_permission('create_entry')
        OR public.current_user_has_permission('orders_create')
      )
    )
  );
CREATE POLICY service_orders_update_authorized ON public.service_orders
  FOR UPDATE TO authenticated
  USING (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      tenant_id = public.current_tenant_id()
      AND (
        public.current_user_has_permission('edit_entry')
        OR public.current_user_has_permission('orders_edit')
        OR public.current_user_has_permission('register_delivery')
        OR public.current_user_has_permission('update_tech_status')
        OR public.current_user_has_permission('technical_update')
        OR public.current_user_has_permission('reopen_entry')
        OR public.current_user_has_permission('orders_reopen')
        OR public.current_user_has_permission('create_entry')
      )
    )
  )
  WITH CHECK (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      tenant_id = public.current_tenant_id()
      AND (
        public.current_user_has_permission('edit_entry')
        OR public.current_user_has_permission('orders_edit')
        OR public.current_user_has_permission('register_delivery')
        OR public.current_user_has_permission('update_tech_status')
        OR public.current_user_has_permission('technical_update')
        OR public.current_user_has_permission('reopen_entry')
        OR public.current_user_has_permission('orders_reopen')
        OR public.current_user_has_permission('create_entry')
      )
    )
  );
CREATE POLICY service_orders_delete_authorized ON public.service_orders
  FOR DELETE TO authenticated
  USING (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      tenant_id = public.current_tenant_id()
      AND (
        public.current_user_has_permission('delete_entry')
        OR public.current_user_has_permission('orders_cancel')
      )
    )
  );

-- service_order_items & service_order_item_services
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['service_order_items', 'service_order_item_services'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', 'tenant_strict_' || t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_select_tenant', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_write_authorized', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_delete_authorized', t);

    EXECUTE format('
      CREATE POLICY %I ON public.%I
      FOR SELECT TO authenticated
      USING (tenant_id = public.current_tenant_id() OR public.current_user_role() = ''SUPER_ADMIN'');
    ', t || '_select_tenant', t);

    EXECUTE format('
      CREATE POLICY %I ON public.%I
      FOR INSERT TO authenticated
      WITH CHECK (
        public.current_user_role() = ''SUPER_ADMIN''
        OR (
          tenant_id = public.current_tenant_id()
          AND (
            public.current_user_has_permission(''create_entry'')
            OR public.current_user_has_permission(''orders_create'')
            OR public.current_user_has_permission(''edit_entry'')
            OR public.current_user_has_permission(''orders_edit'')
            OR public.current_user_has_permission(''adjust_item_services'')
          )
        )
      );
    ', t || '_insert_authorized', t);

    EXECUTE format('
      CREATE POLICY %I ON public.%I
      FOR UPDATE TO authenticated
      USING (
        public.current_user_role() = ''SUPER_ADMIN''
        OR (
          tenant_id = public.current_tenant_id()
          AND (
            public.current_user_has_permission(''create_entry'')
            OR public.current_user_has_permission(''orders_create'')
            OR public.current_user_has_permission(''edit_entry'')
            OR public.current_user_has_permission(''orders_edit'')
            OR public.current_user_has_permission(''register_delivery'')
            OR public.current_user_has_permission(''update_tech_status'')
            OR public.current_user_has_permission(''technical_update'')
            OR public.current_user_has_permission(''adjust_item_services'')
            OR public.current_user_has_permission(''change_item_model'')
          )
        )
      )
      WITH CHECK (
        public.current_user_role() = ''SUPER_ADMIN''
        OR (
          tenant_id = public.current_tenant_id()
          AND (
            public.current_user_has_permission(''create_entry'')
            OR public.current_user_has_permission(''orders_create'')
            OR public.current_user_has_permission(''edit_entry'')
            OR public.current_user_has_permission(''orders_edit'')
            OR public.current_user_has_permission(''register_delivery'')
            OR public.current_user_has_permission(''update_tech_status'')
            OR public.current_user_has_permission(''technical_update'')
            OR public.current_user_has_permission(''adjust_item_services'')
            OR public.current_user_has_permission(''change_item_model'')
          )
        )
      );
    ', t || '_update_authorized', t);

    EXECUTE format('
      CREATE POLICY %I ON public.%I
      FOR DELETE TO authenticated
      USING (
        public.current_user_role() = ''SUPER_ADMIN''
        OR (
          tenant_id = public.current_tenant_id()
          AND (
            public.current_user_has_permission(''delete_entry'')
            OR public.current_user_has_permission(''orders_cancel'')
            OR public.current_user_has_permission(''adjust_item_services'')
            OR public.current_user_has_permission(''edit_entry'')
          )
        )
      );
    ', t || '_delete_authorized', t);
  END LOOP;
END $$;

-- payments
DROP POLICY IF EXISTS tenant_strict_payments ON public.payments;
DROP POLICY IF EXISTS payments_select_tenant ON public.payments;
DROP POLICY IF EXISTS payments_insert_authorized ON public.payments;
DROP POLICY IF EXISTS payments_modify_authorized ON public.payments;
DROP POLICY IF EXISTS payments_delete_authorized ON public.payments;
CREATE POLICY payments_select_tenant ON public.payments
  FOR SELECT TO authenticated
  USING (tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN');
CREATE POLICY payments_insert_authorized ON public.payments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      tenant_id = public.current_tenant_id()
      AND (
        public.current_user_has_permission('register_delivery')
        OR public.current_user_has_permission('create_entry')
        OR public.current_user_has_permission('orders_create')
        OR public.current_user_has_permission('cash_register_operate')
      )
    )
  );
CREATE POLICY payments_modify_authorized ON public.payments
  FOR UPDATE TO authenticated
  USING (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      tenant_id = public.current_tenant_id()
      AND (
        public.current_user_has_permission('delete_entry')
        OR public.current_user_has_permission('reopen_entry')
        OR public.current_user_has_permission('manage_company')
      )
    )
  )
  WITH CHECK (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      tenant_id = public.current_tenant_id()
      AND (
        public.current_user_has_permission('delete_entry')
        OR public.current_user_has_permission('reopen_entry')
        OR public.current_user_has_permission('manage_company')
      )
    )
  );
CREATE POLICY payments_delete_authorized ON public.payments
  FOR DELETE TO authenticated
  USING (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      tenant_id = public.current_tenant_id()
      AND (
        public.current_user_has_permission('delete_entry')
        OR public.current_user_has_permission('reopen_entry')
        OR public.current_user_has_permission('manage_company')
      )
    )
  );

-- cash_registers & cash_register_movements
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['cash_registers', 'cash_register_movements'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', 'tenant_strict_' || t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_select_authorized', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_insert_authorized', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_update_authorized', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_delete_admin', t);

    EXECUTE format('
      CREATE POLICY %I ON public.%I
      FOR SELECT TO authenticated
      USING (
        public.current_user_role() = ''SUPER_ADMIN''
        OR (
          tenant_id = public.current_tenant_id()
          AND (
            public.current_user_has_permission(''cash_register_operate'')
            OR public.current_user_has_permission(''cash_register_view_expected'')
            OR public.current_user_has_permission(''view_financial_reports'')
            OR public.current_user_has_permission(''register_delivery'')
            OR public.current_user_has_permission(''manage_company'')
          )
        )
      );
    ', t || '_select_authorized', t);

    EXECUTE format('
      CREATE POLICY %I ON public.%I
      FOR INSERT TO authenticated
      WITH CHECK (
        public.current_user_role() = ''SUPER_ADMIN''
        OR (
          tenant_id = public.current_tenant_id()
          AND (
            public.current_user_has_permission(''cash_register_operate'')
            OR public.current_user_has_permission(''cash_register_sangria'')
            OR public.current_user_has_permission(''cash_register_close'')
            OR public.current_user_has_permission(''register_delivery'')
          )
        )
      );
    ', t || '_insert_authorized', t);

    EXECUTE format('
      CREATE POLICY %I ON public.%I
      FOR UPDATE TO authenticated
      USING (
        public.current_user_role() = ''SUPER_ADMIN''
        OR (
          tenant_id = public.current_tenant_id()
          AND (
            public.current_user_has_permission(''cash_register_operate'')
            OR public.current_user_has_permission(''cash_register_sangria'')
            OR public.current_user_has_permission(''cash_register_close'')
            OR public.current_user_has_permission(''register_delivery'')
          )
        )
      )
      WITH CHECK (
        public.current_user_role() = ''SUPER_ADMIN''
        OR (
          tenant_id = public.current_tenant_id()
          AND (
            public.current_user_has_permission(''cash_register_operate'')
            OR public.current_user_has_permission(''cash_register_sangria'')
            OR public.current_user_has_permission(''cash_register_close'')
            OR public.current_user_has_permission(''register_delivery'')
          )
        )
      );
    ', t || '_update_authorized', t);

    EXECUTE format('
      CREATE POLICY %I ON public.%I
      FOR DELETE TO authenticated
      USING (
        public.current_user_role() = ''SUPER_ADMIN''
        OR (tenant_id = public.current_tenant_id() AND public.current_user_has_permission(''manage_company''))
      );
    ', t || '_delete_admin', t);
  END LOOP;
END $$;

-- Business-rule trigger on service_orders (reopen, discount limit, zero-value delivery)
CREATE OR REPLACE FUNCTION public.enforce_service_order_rbac()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role            TEXT;
  v_max_discount    NUMERIC;
  v_group_discount  NUMERIC;
  v_effective_pct   NUMERIC;
  v_base_total      NUMERIC;
BEGIN
  IF auth.uid() IS NULL AND (auth.role() = 'service_role' OR current_user IN ('postgres', 'supabase_admin')) THEN
    RETURN NEW;
  END IF;

  v_role := public.current_user_role();
  IF v_role IN ('SUPER_ADMIN', 'ADMINISTRADOR') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.status::TEXT IN ('ENTREGUE', 'CANCELADA')
     AND NEW.status::TEXT NOT IN ('ENTREGUE', 'CANCELADA') THEN
    IF NOT (public.current_user_has_permission('reopen_entry') OR public.current_user_has_permission('orders_reopen')) THEN
      RAISE EXCEPTION 'Sem permissão para reabrir ordem de serviço encerrada' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF (TG_OP = 'INSERT' AND COALESCE(NEW.discount_amount, 0) > 0)
     OR (TG_OP = 'UPDATE' AND COALESCE(NEW.discount_amount, 0) > COALESCE(OLD.discount_amount, 0)) THEN
    IF NOT (
      public.current_user_has_permission('apply_discount_on_delivery')
      OR public.current_user_has_permission('orders_discount')
    ) THEN
      RAISE EXCEPTION 'Sem permissão para aplicar desconto na ordem de serviço' USING ERRCODE = '42501';
    END IF;

    SELECT p.max_discount_percent, pg.default_max_discount_percent
    INTO v_max_discount, v_group_discount
    FROM public.profiles p
    LEFT JOIN public.permission_groups pg ON pg.id::TEXT = p.group_id::TEXT
    WHERE p.id = auth.uid()
    LIMIT 1;

    v_max_discount := COALESCE(v_max_discount, v_group_discount, 10);
    v_base_total := GREATEST(COALESCE(NEW.subtotal_amount, 0) + COALESCE(NEW.surcharge_amount, 0), 0);

    IF v_base_total > 0 THEN
      v_effective_pct := (COALESCE(NEW.discount_amount, 0) / v_base_total) * 100;
      IF v_effective_pct > (v_max_discount + 0.5) THEN
        RAISE EXCEPTION 'Desconto de %%% excede o limite máximo permitido (%%%) para este usuário',
          ROUND(v_effective_pct, 1), ROUND(v_max_discount, 1) USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  IF NEW.status::TEXT = 'ENTREGUE'
     AND COALESCE(NEW.total_amount, 0) <= 0
     AND COALESCE(NEW.subtotal_amount, 0) > 0 THEN
    IF NOT public.current_user_has_permission('allow_zero_value_delivery') THEN
      RAISE EXCEPTION 'Sem permissão para dar baixa com valor zerado' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_service_order_rbac ON public.service_orders;
CREATE TRIGGER trg_enforce_service_order_rbac
BEFORE INSERT OR UPDATE ON public.service_orders
FOR EACH ROW EXECUTE FUNCTION public.enforce_service_order_rbac();

-- ----------------------------------------------------------------------------
-- 7. C5-02: Filter quality_review photos in get_public_order_tracking()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_order_tracking(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_token         TEXT;
  v_order         RECORD;
  v_company       RECORD;
  v_customer_name TEXT;
  v_items         JSONB;
  v_company_json  JSONB;
BEGIN
  v_token := lower(btrim(coalesce(p_token, '')));
  IF v_token !~ '^[0-9a-f]{32}$' THEN
    RETURN NULL;
  END IF;

  SELECT
    so.id,
    so.tenant_id,
    so.order_number,
    so.tracking_token,
    so.customer_id,
    so.status,
    so.financial_status,
    so.opened_at,
    so.expected_at,
    so.closed_at,
    so.delivered_at,
    so.subtotal_amount,
    so.discount_amount,
    so.surcharge_amount,
    so.total_amount,
    so.notes
  INTO v_order
  FROM public.service_orders so
  WHERE so.tracking_token = v_token
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT
    c.id,
    c.trade_name,
    c.city,
    c.state,
    c.phone,
    c.whatsapp,
    c.logo_url
  INTO v_company
  FROM public.companies c
  WHERE c.id = v_order.tenant_id
  LIMIT 1;

  IF FOUND THEN
    v_company_json := jsonb_build_object(
      'id', v_company.id,
      'trade_name', v_company.trade_name,
      'city', v_company.city,
      'state', v_company.state,
      'phone', v_company.phone,
      'whatsapp', v_company.whatsapp,
      'logo_url', v_company.logo_url
    );
  ELSE
    v_company_json := NULL;
  END IF;

  SELECT cu.name
  INTO v_customer_name
  FROM public.customers cu
  WHERE cu.id = v_order.customer_id
  LIMIT 1;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', item_row.id,
        'item_index', item_row.item_index,
        'internal_identifier', item_row.internal_identifier,
        'status', item_row.status,
        'model', CASE
          WHEN item_row.model_name IS NOT NULL THEN jsonb_build_object('name', item_row.model_name)
          ELSE NULL
        END,
        'services', item_row.services_json,
        'quality_review', item_row.qr_json,
        'custom_field_values', CASE
          WHEN item_row.qr_json IS NOT NULL THEN jsonb_build_object('quality_review', item_row.qr_json)
          ELSE NULL
        END
      )
      ORDER BY item_row.item_index ASC, item_row.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_items
  FROM (
    SELECT
      it.id,
      it.item_index,
      it.internal_identifier,
      it.status,
      it.created_at,
      im.name AS model_name,
      (
        SELECT coalesce(
          jsonb_agg(
            jsonb_build_object(
              'id', s.id,
              'service_name', s.service_name,
              'status', s.status,
              'total_amount', s.total_amount,
              'is_courtesy', coalesce(
                s.is_courtesy,
                CASE
                  WHEN lower(coalesce(s.field_data->>'is_courtesy', '')) = 'true' THEN true
                  ELSE false
                END
              )
            )
            ORDER BY s.created_at ASC
          ),
          '[]'::jsonb
        )
        FROM public.service_order_item_services s
        WHERE s.service_order_item_id = it.id
      ) AS services_json,
      CASE
        WHEN it.custom_field_values IS NOT NULL
          AND jsonb_typeof(it.custom_field_values->'quality_review') = 'object'
        THEN jsonb_build_object(
          'request_approval',
            lower(coalesce(it.custom_field_values->'quality_review'->>'request_approval', '')) = 'true',
          'decision', it.custom_field_values->'quality_review'->>'decision',
          'technician_note', it.custom_field_values->'quality_review'->>'technician_note',
          'customer_feedback', it.custom_field_values->'quality_review'->>'customer_feedback',
          'decided_at', it.custom_field_values->'quality_review'->>'decided_at',
          'updated_at', it.custom_field_values->'quality_review'->>'updated_at',
          'photos', (
            SELECT coalesce(
              jsonb_agg(
                jsonb_build_object(
                  'id', ph->>'id',
                  'data_url', ph->>'data_url',
                  'caption', ph->>'caption',
                  'uploaded_at', ph->>'uploaded_at'
                )
              ),
              '[]'::jsonb
            )
            FROM jsonb_array_elements(
              CASE
                WHEN jsonb_typeof(it.custom_field_values->'quality_review'->'photos') = 'array'
                THEN it.custom_field_values->'quality_review'->'photos'
                ELSE '[]'::jsonb
              END
            ) AS ph
            WHERE (ph->>'data_url') ~* '^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$'
          )
        )
        ELSE NULL
      END AS qr_json
    FROM public.service_order_items it
    LEFT JOIN public.item_models im ON im.id = it.model_id
    WHERE it.service_order_id = v_order.id
      AND it.tenant_id = v_order.tenant_id
  ) AS item_row;

  RETURN jsonb_build_object(
    'company', v_company_json,
    'order', jsonb_build_object(
      'id', v_order.id,
      'tenant_id', v_order.tenant_id,
      'order_number', v_order.order_number,
      'tracking_token', v_order.tracking_token,
      'status', v_order.status,
      'financial_status', v_order.financial_status,
      'opened_at', v_order.opened_at,
      'expected_at', v_order.expected_at,
      'closed_at', v_order.closed_at,
      'delivered_at', v_order.delivered_at,
      'subtotal_amount', v_order.subtotal_amount,
      'discount_amount', v_order.discount_amount,
      'surcharge_amount', v_order.surcharge_amount,
      'total_amount', v_order.total_amount,
      'notes', v_order.notes,
      'customer', jsonb_build_object('name', public.mask_public_customer_name(v_customer_name)),
      'items', v_items
    )
  );
END;
$$;

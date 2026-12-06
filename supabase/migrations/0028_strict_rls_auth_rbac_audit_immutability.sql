-- ============================================================================
-- MIGRATION 0028: SECURITY REMEDIATION (PART 1A — AUTH, RBAC, TRIGGERS & AUDIT)
-- Applied to Supabase as:
--   - rls_security_helpers
--   - rls_permission_helper_only
--   - audit_logs_immutability_triggers
--   - profile_anti_escalation_and_sequence_hardening
--   - rls_strict_governance_policies
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_tenant_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT tenant_id
  FROM public.profiles
  WHERE id = auth.uid()
    AND is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT role::TEXT
  FROM public.profiles
  WHERE id = auth.uid()
    AND is_active = TRUE
  LIMIT 1;
$$;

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
      AND tenant_id = v_prof.tenant_id
    LIMIT 1;

    IF v_group IS NOT NULL AND (v_group ? p_perm) THEN
      v_val := v_group ->> p_perm;
      IF v_val IN ('true', 'false') THEN
        RETURN v_val::BOOLEAN;
      END IF;
    END IF;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.current_tenant_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_tenant_id() TO authenticated;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;

REVOKE ALL ON FUNCTION public.current_user_has_permission(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_has_permission(TEXT) TO authenticated;

-- Immutable audit_logs triggers
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs é append-only e imutável: UPDATE e DELETE são proibidos.' USING ERRCODE = '42501';
END;
$$;

CREATE OR REPLACE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON public.audit_logs
FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

CREATE OR REPLACE FUNCTION public.stamp_audit_log_actor()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_name TEXT;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    SELECT full_name INTO v_name
    FROM public.profiles
    WHERE id = auth.uid()
    LIMIT 1;

    NEW.user_id := auth.uid();
    NEW.user_name := COALESCE(v_name, NEW.user_name);
    NEW.created_at := NOW();
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_stamp_audit_log_actor
BEFORE INSERT ON public.audit_logs
FOR EACH ROW EXECUTE FUNCTION public.stamp_audit_log_actor();

-- Anti-escalation & plan user cap triggers on public.profiles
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

    IF v_caller_tenant IS NULL OR NEW.tenant_id IS DISTINCT FROM v_caller_tenant THEN
      RAISE EXCEPTION 'Operação cross-tenant bloqueada em profiles' USING ERRCODE = '42501';
    END IF;

    IF TG_OP = 'UPDATE' AND auth.uid() = OLD.id THEN
      IF NEW.role IS DISTINCT FROM OLD.role
         OR NEW.custom_permissions IS DISTINCT FROM OLD.custom_permissions
         OR NEW.group_id IS DISTINCT FROM OLD.group_id
         OR NEW.group_name IS DISTINCT FROM OLD.group_name
         OR NEW.max_discount_percent IS DISTINCT FROM OLD.max_discount_percent
         OR NEW.is_active IS DISTINCT FROM OLD.is_active
         OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
        RAISE EXCEPTION 'Auto-escalonamento ou alteração própria de privilégios bloqueado' USING ERRCODE = '42501';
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

CREATE OR REPLACE TRIGGER trg_enforce_profile_security
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.enforce_profile_security_and_plan_limit();

CREATE OR REPLACE FUNCTION public.prevent_self_profile_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND OLD.id = auth.uid() THEN
    RAISE EXCEPTION 'Não é permitido excluir o próprio perfil autenticado' USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$$;

CREATE OR REPLACE TRIGGER trg_prevent_self_profile_delete
BEFORE DELETE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.prevent_self_profile_delete();

-- Harden SECURITY DEFINER sequence RPC
REVOKE ALL ON FUNCTION public.generate_next_service_order_number(UUID) FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.generate_next_service_order_number(p_tenant_id UUID)
RETURNS TABLE (
  out_order_number VARCHAR(30),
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
  current_yr      INT := EXTRACT(YEAR FROM NOW())::INT;
  max_existing    INT;
  next_seq        INT;
BEGIN
  IF NOT (auth.uid() IS NULL AND (auth.role() = 'service_role' OR current_user IN ('postgres', 'supabase_admin'))) THEN
    v_caller_tenant := public.current_tenant_id();
    v_caller_role := public.current_user_role();
    IF v_caller_tenant IS NULL OR (v_caller_role <> 'SUPER_ADMIN' AND p_tenant_id <> v_caller_tenant) THEN
      RAISE EXCEPTION 'Acesso negado ao tenant solicitado' USING ERRCODE = '42501';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::text || '-' || current_yr::text));

  SELECT COALESCE(MAX(order_sequence), 0)
  INTO max_existing
  FROM public.service_orders
  WHERE tenant_id = p_tenant_id
    AND order_year = current_yr;

  INSERT INTO public.document_sequences (tenant_id, doc_type, year, last_sequence)
  VALUES (p_tenant_id, 'SERVICE_ORDER', current_yr, max_existing + 1)
  ON CONFLICT (tenant_id, doc_type, year)
  DO UPDATE SET last_sequence = GREATEST(public.document_sequences.last_sequence, max_existing) + 1
  RETURNING public.document_sequences.last_sequence INTO next_seq;

  out_year := current_yr;
  out_sequence := next_seq;
  out_order_number := current_yr || '-' || LPAD(next_seq::TEXT, 6, '0');

  RETURN NEXT;
END;
$$;

GRANT EXECUTE ON FUNCTION public.generate_next_service_order_number(UUID) TO authenticated;

-- Strict governance/auth RLS policies
ALTER POLICY "Allow public access plans" ON public.plans
  TO authenticated
  USING (public.current_user_role() = 'SUPER_ADMIN')
  WITH CHECK (public.current_user_role() = 'SUPER_ADMIN');
ALTER POLICY "Allow public access plans" ON public.plans RENAME TO "plans_super_admin_all";
CREATE POLICY "plans_read_all" ON public.plans FOR SELECT TO anon, authenticated USING (TRUE);

ALTER POLICY "Allow public access platform_settings" ON public.platform_settings
  TO authenticated
  USING (public.current_user_role() = 'SUPER_ADMIN')
  WITH CHECK (public.current_user_role() = 'SUPER_ADMIN');
ALTER POLICY "Allow public access platform_settings" ON public.platform_settings RENAME TO "platform_settings_super_admin_all";
CREATE POLICY "platform_settings_read_all" ON public.platform_settings FOR SELECT TO anon, authenticated USING (TRUE);

ALTER POLICY "Allow public access subscriptions" ON public.subscriptions
  TO authenticated
  USING (public.current_user_role() = 'SUPER_ADMIN')
  WITH CHECK (public.current_user_role() = 'SUPER_ADMIN');
ALTER POLICY "Allow public access subscriptions" ON public.subscriptions RENAME TO "subscriptions_super_admin_all";
CREATE POLICY "subscriptions_select_strict" ON public.subscriptions
  FOR SELECT TO authenticated
  USING (tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN');

ALTER POLICY "Allow public access companies" ON public.companies
  TO authenticated
  USING (public.current_user_role() = 'SUPER_ADMIN')
  WITH CHECK (public.current_user_role() = 'SUPER_ADMIN');
ALTER POLICY "Allow public access companies" ON public.companies RENAME TO "companies_super_admin_all";
CREATE POLICY "companies_select_strict" ON public.companies
  FOR SELECT TO authenticated
  USING (id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN');
CREATE POLICY "companies_update_admin_strict" ON public.companies
  FOR UPDATE TO authenticated
  USING (id = public.current_tenant_id() AND public.current_user_has_permission('manage_company'))
  WITH CHECK (id = public.current_tenant_id() AND public.current_user_has_permission('manage_company'));

ALTER POLICY "Allow public access profiles" ON public.profiles
  TO authenticated
  USING (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      tenant_id = public.current_tenant_id()
      AND (
        public.current_user_role() = 'ADMINISTRADOR'
        OR public.current_user_has_permission('manage_company')
        OR public.current_user_has_permission('manage_users')
      )
    )
  )
  WITH CHECK (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      tenant_id = public.current_tenant_id()
      AND (
        public.current_user_role() = 'ADMINISTRADOR'
        OR public.current_user_has_permission('manage_company')
        OR public.current_user_has_permission('manage_users')
      )
    )
  );
ALTER POLICY "Allow public access profiles" ON public.profiles RENAME TO "profiles_admin_all_strict";
CREATE POLICY "profiles_select_strict" ON public.profiles
  FOR SELECT TO authenticated
  USING (tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN' OR id = auth.uid());
CREATE POLICY "profiles_update_self_strict" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

ALTER POLICY "Allow public access permission_groups" ON public.permission_groups
  TO authenticated
  USING (public.current_user_role() = 'SUPER_ADMIN' OR (tenant_id = public.current_tenant_id() AND public.current_user_has_permission('manage_company')))
  WITH CHECK (public.current_user_role() = 'SUPER_ADMIN' OR (tenant_id = public.current_tenant_id() AND public.current_user_has_permission('manage_company')));
ALTER POLICY "Allow public access permission_groups" ON public.permission_groups RENAME TO "permission_groups_write_admin_strict";
CREATE POLICY "permission_groups_select_strict" ON public.permission_groups
  FOR SELECT TO authenticated
  USING (tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN');

ALTER POLICY "Allow public access workflow_templates" ON public.workflow_templates
  TO authenticated
  USING (tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN')
  WITH CHECK (tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN');
ALTER POLICY "Allow public access workflow_templates" ON public.workflow_templates RENAME TO "workflow_templates_write_strict";
CREATE POLICY "workflow_templates_select_strict" ON public.workflow_templates
  FOR SELECT TO authenticated
  USING (tenant_id IS NULL OR tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN');

ALTER POLICY "Allow public access checklist_templates" ON public.checklist_templates
  TO authenticated
  USING (tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN')
  WITH CHECK (tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN');
ALTER POLICY "Allow public access checklist_templates" ON public.checklist_templates RENAME TO "checklist_templates_write_strict";
CREATE POLICY "checklist_templates_select_strict" ON public.checklist_templates
  FOR SELECT TO authenticated
  USING (tenant_id IS NULL OR tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN');

ALTER POLICY "Allow public access checklist_template_items" ON public.checklist_template_items
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.checklist_templates ct
      WHERE ct.id = checklist_template_items.template_id
        AND (ct.tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.checklist_templates ct
      WHERE ct.id = checklist_template_items.template_id
        AND (ct.tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN')
    )
  );
ALTER POLICY "Allow public access checklist_template_items" ON public.checklist_template_items RENAME TO "checklist_template_items_write_strict";
CREATE POLICY "checklist_template_items_select_strict" ON public.checklist_template_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.checklist_templates ct
      WHERE ct.id = checklist_template_items.template_id
        AND (ct.tenant_id IS NULL OR ct.tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN')
    )
  );

ALTER POLICY "Allow public access audit_logs" ON public.audit_logs
  TO authenticated
  USING (FALSE)
  WITH CHECK (tenant_id = public.current_tenant_id() OR public.current_user_role() = 'SUPER_ADMIN');
ALTER POLICY "Allow public access audit_logs" ON public.audit_logs RENAME TO "audit_logs_insert_strict";
CREATE POLICY "audit_logs_select_authorized" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (tenant_id = public.current_tenant_id() AND public.current_user_has_permission('view_audit_logs'))
  );

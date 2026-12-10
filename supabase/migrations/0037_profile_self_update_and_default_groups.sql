-- ============================================================================
-- MIGRATION 0037: PROFILE SELF-UPDATE REFINEMENT & DEFAULT TENANT PERMISSION GROUPS
-- 1. Allows ADMINISTRADOR to adjust their own custom_permissions / group / max_discount
--    without weakening non-admin protections or credential self-update blocks.
-- 2. Auto-seeds base permission groups (Administrador, Atendente, Técnico) for every
--    newly created company and backfills missing groups + unlinked admin profiles.
-- ============================================================================

-- 1. Refine enforce_profile_security_and_plan_limit()
CREATE OR REPLACE FUNCTION public.enforce_profile_security_and_plan_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
         OR NEW.is_active IS DISTINCT FROM OLD.is_active
         OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
         OR NEW.password IS DISTINCT FROM OLD.password
         OR NEW.must_change_password IS DISTINCT FROM OLD.must_change_password
         OR NEW.email IS DISTINCT FROM OLD.email
         OR (NEW.active_session_token IS NOT NULL AND NEW.active_session_token IS DISTINCT FROM OLD.active_session_token)
         OR (
           v_caller_role IS DISTINCT FROM 'ADMINISTRADOR'
           AND (
             NEW.custom_permissions IS DISTINCT FROM OLD.custom_permissions
             OR NEW.group_id IS DISTINCT FROM OLD.group_id
             OR NEW.group_name IS DISTINCT FROM OLD.group_name
             OR NEW.max_discount_percent IS DISTINCT FROM OLD.max_discount_percent
           )
         ) THEN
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
$function$;

-- 2. Reusable tenant default permission groups seeder
CREATE OR REPLACE FUNCTION public.seed_default_permission_groups_for_tenant(p_tenant_id UUID)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_admin_perms JSONB;
  v_attendant_perms JSONB;
  v_tech_perms JSONB;
  v_admin_group_id VARCHAR;
  v_admin_group_name VARCHAR;
BEGIN
  IF p_tenant_id IS NULL THEN
    RETURN;
  END IF;

  v_admin_perms := jsonb_build_object(
    'create_entry', true,
    'view_entries', true,
    'edit_entry', true,
    'register_delivery', true,
    'close_uncompleted_entry', true,
    'apply_discount_on_delivery', true,
    'allow_zero_value_delivery', true,
    'print_ticket', true,
    'view_customers', true,
    'create_customer', true,
    'edit_customer', true,
    'technical_workbench', true,
    'update_tech_status', true,
    'transfer_assigned_tech_order', true,
    'edit_other_technician_orders', true,
    'adjust_item_services', true,
    'change_item_model', true,
    'customize_kanban', true,
    'reopen_entry', true,
    'delete_entry', true,
    'change_assigned_technician', true,
    'manage_models', true,
    'manage_services', true,
    'view_financial_reports', true,
    'view_dashboard', true,
    'view_audit_logs', true,
    'manage_company', true,
    'manage_users', true,
    'cash_register_operate', true,
    'cash_register_sangria', true,
    'cash_register_close', true,
    'cash_register_view_expected', true,
    'view_pickup_reminders', true,
    'manage_pickup_reminders', true
  );

  v_attendant_perms := jsonb_build_object(
    'create_entry', true,
    'view_entries', true,
    'edit_entry', false,
    'register_delivery', true,
    'close_uncompleted_entry', false,
    'apply_discount_on_delivery', true,
    'allow_zero_value_delivery', false,
    'print_ticket', true,
    'view_customers', true,
    'create_customer', true,
    'edit_customer', true,
    'technical_workbench', false,
    'update_tech_status', false,
    'transfer_assigned_tech_order', false,
    'edit_other_technician_orders', false,
    'adjust_item_services', false,
    'change_item_model', false,
    'customize_kanban', false,
    'reopen_entry', false,
    'delete_entry', false,
    'change_assigned_technician', false,
    'manage_models', false,
    'manage_services', false,
    'view_financial_reports', false,
    'view_dashboard', true,
    'view_audit_logs', false,
    'manage_company', false,
    'manage_users', false,
    'cash_register_operate', true,
    'cash_register_sangria', true,
    'cash_register_close', true,
    'cash_register_view_expected', false,
    'view_pickup_reminders', true,
    'manage_pickup_reminders', false
  );

  v_tech_perms := jsonb_build_object(
    'create_entry', false,
    'view_entries', false,
    'edit_entry', false,
    'register_delivery', false,
    'close_uncompleted_entry', false,
    'apply_discount_on_delivery', false,
    'allow_zero_value_delivery', false,
    'print_ticket', false,
    'view_customers', false,
    'create_customer', false,
    'edit_customer', false,
    'technical_workbench', true,
    'update_tech_status', true,
    'transfer_assigned_tech_order', false,
    'edit_other_technician_orders', false,
    'adjust_item_services', false,
    'change_item_model', false,
    'customize_kanban', false,
    'reopen_entry', false,
    'delete_entry', false,
    'change_assigned_technician', false,
    'manage_models', false,
    'manage_services', false,
    'view_financial_reports', false,
    'view_dashboard', true,
    'view_audit_logs', false,
    'manage_company', false,
    'manage_users', false,
    'cash_register_operate', false,
    'cash_register_sangria', false,
    'cash_register_close', false,
    'cash_register_view_expected', false,
    'view_pickup_reminders', false,
    'manage_pickup_reminders', false
  );

  IF NOT EXISTS (
    SELECT 1 FROM public.permission_groups
    WHERE tenant_id = p_tenant_id AND default_role = 'ADMINISTRADOR'
  ) THEN
    INSERT INTO public.permission_groups (
      id,
      tenant_id,
      name,
      description,
      is_system_default,
      default_role,
      default_max_discount_percent,
      default_inactivity_timeout_minutes,
      permissions
    )
    VALUES (
      'default-admin-' || p_tenant_id::text,
      p_tenant_id,
      'Administrador',
      'Controle total da empresa, gestão financeira, relatórios, equipe e configurações.',
      true,
      'ADMINISTRADOR',
      100,
      0,
      v_admin_perms
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.permission_groups
    WHERE tenant_id = p_tenant_id AND default_role = 'ATENDENTE'
  ) THEN
    INSERT INTO public.permission_groups (
      id,
      tenant_id,
      name,
      description,
      is_system_default,
      default_role,
      default_max_discount_percent,
      default_inactivity_timeout_minutes,
      permissions
    )
    VALUES (
      'default-attendant-' || p_tenant_id::text,
      p_tenant_id,
      'Atendente',
      'Abertura de ordens de serviço, emissão de tickets, cadastro de clientes e baixa de entrega.',
      true,
      'ATENDENTE',
      10,
      0,
      v_attendant_perms
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.permission_groups
    WHERE tenant_id = p_tenant_id AND default_role = 'TECNICO'
  ) THEN
    INSERT INTO public.permission_groups (
      id,
      tenant_id,
      name,
      description,
      is_system_default,
      default_role,
      default_max_discount_percent,
      default_inactivity_timeout_minutes,
      permissions
    )
    VALUES (
      'default-tech-' || p_tenant_id::text,
      p_tenant_id,
      'Técnico',
      'Acesso à bancada técnica Kanban, execução de testes, pesagem e diagnóstico de itens.',
      true,
      'TECNICO',
      0,
      0,
      v_tech_perms
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  SELECT id, name
  INTO v_admin_group_id, v_admin_group_name
  FROM public.permission_groups
  WHERE tenant_id = p_tenant_id AND default_role = 'ADMINISTRADOR'
  ORDER BY is_system_default DESC, created_at ASC
  LIMIT 1;

  IF v_admin_group_id IS NOT NULL THEN
    UPDATE public.profiles
    SET
      group_id = v_admin_group_id,
      group_name = v_admin_group_name,
      updated_at = NOW()
    WHERE tenant_id = p_tenant_id
      AND role = 'ADMINISTRADOR'
      AND (
        group_id IS NULL
        OR NOT EXISTS (
          SELECT 1
          FROM public.permission_groups pg
          WHERE pg.id = profiles.group_id
            AND pg.tenant_id = p_tenant_id
        )
      );
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.seed_default_permission_groups_for_tenant(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seed_default_permission_groups_for_tenant(UUID) TO authenticated, service_role;

-- 3. Trigger on companies AFTER INSERT
CREATE OR REPLACE FUNCTION public.trg_fn_seed_company_default_permission_groups()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.seed_default_permission_groups_for_tenant(NEW.id);
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_seed_company_default_permission_groups ON public.companies;
CREATE TRIGGER trg_seed_company_default_permission_groups
  AFTER INSERT ON public.companies
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_seed_company_default_permission_groups();

-- 4. Update legacy default-admin-group modern permission keys and backfill all existing companies
UPDATE public.permission_groups
SET
  permissions = COALESCE(permissions, '{}'::jsonb) || jsonb_build_object(
    'view_dashboard', true,
    'cash_register_operate', true,
    'cash_register_sangria', true,
    'cash_register_close', true,
    'cash_register_view_expected', true,
    'view_pickup_reminders', true,
    'manage_pickup_reminders', true,
    'adjust_item_services', true,
    'change_item_model', true
  ),
  updated_at = NOW()
WHERE id = 'default-admin-group';

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT id FROM public.companies LOOP
    PERFORM public.seed_default_permission_groups_for_tenant(r.id);
  END LOOP;
END;
$$;

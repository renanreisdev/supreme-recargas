-- ============================================================================
-- MIGRATION 0035: RPC Segura para Linha do Tempo da OS
-- Permite que qualquer usuário autenticado com permissão para visualizar/analisar
-- uma Ordem de Serviço consulte apenas o histórico operacional daquela OS,
-- mantendo o RLS restrito da tabela audit_logs para logs administrativos.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_service_order_timeline(p_order_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  action TEXT,
  resource TEXT,
  resource_id TEXT,
  user_name TEXT,
  details TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_role   TEXT;
  v_caller_tenant UUID;
  v_order         RECORD;
  v_item_ids      TEXT[];
  v_srv_ids       TEXT[];
  v_can_view_os   BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória para consultar histórico da OS' USING ERRCODE = '42501';
  END IF;

  v_caller_role := public.current_user_role();
  v_caller_tenant := public.current_tenant_id();

  IF v_caller_role IS NULL THEN
    RAISE EXCEPTION 'Usuário inválido ou desativado' USING ERRCODE = '42501';
  END IF;

  v_can_view_os :=
    v_caller_role IN ('SUPER_ADMIN', 'ADMINISTRADOR')
    OR public.current_user_has_permission('view_entries')
    OR public.current_user_has_permission('orders_view')
    OR public.current_user_has_permission('create_entry')
    OR public.current_user_has_permission('orders_create')
    OR public.current_user_has_permission('register_delivery')
    OR public.current_user_has_permission('technical_workbench')
    OR public.current_user_has_permission('view_pickup_reminders')
    OR public.current_user_has_permission('view_customers')
    OR public.current_user_has_permission('view_financial_reports')
    OR public.current_user_has_permission('view_audit_logs');

  IF NOT v_can_view_os THEN
    RAISE EXCEPTION 'Sem permissão para visualizar histórico de ordens de serviço' USING ERRCODE = '42501';
  END IF;

  IF p_order_id IS NULL THEN
    RETURN;
  END IF;

  SELECT so.id, so.tenant_id, so.order_number
  INTO v_order
  FROM public.service_orders so
  WHERE so.id = p_order_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_caller_role <> 'SUPER_ADMIN' AND (v_caller_tenant IS NULL OR v_order.tenant_id IS DISTINCT FROM v_caller_tenant) THEN
    RAISE EXCEPTION 'Acesso negado à ordem de serviço de outra empresa' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(ARRAY_AGG(it.id::TEXT), ARRAY[]::TEXT[])
  INTO v_item_ids
  FROM public.service_order_items it
  WHERE it.service_order_id = v_order.id
    AND it.tenant_id = v_order.tenant_id;

  SELECT COALESCE(ARRAY_AGG(s.id::TEXT), ARRAY[]::TEXT[])
  INTO v_srv_ids
  FROM public.service_order_item_services s
  JOIN public.service_order_items it ON it.id = s.service_order_item_id
  WHERE it.service_order_id = v_order.id
    AND s.tenant_id = v_order.tenant_id;

  RETURN QUERY
  SELECT
    al.id,
    al.tenant_id,
    al.action::TEXT,
    al.resource::TEXT,
    al.resource_id::TEXT,
    al.user_name::TEXT,
    al.details::TEXT,
    al.created_at
  FROM public.audit_logs al
  WHERE al.tenant_id = v_order.tenant_id
    AND al.resource::TEXT IN ('service_orders', 'service_order_items', 'service_order_item_services')
    AND (
      al.resource_id::TEXT = v_order.id::TEXT
      OR al.resource_id::TEXT = ANY(v_item_ids)
      OR al.resource_id::TEXT = ANY(v_srv_ids)
      OR (
        v_order.order_number IS NOT NULL
        AND btrim(v_order.order_number::TEXT) <> ''
        AND al.details LIKE '%' || v_order.order_number::TEXT || '%'
      )
    )
  ORDER BY al.created_at ASC
  LIMIT 200;
END;
$$;

REVOKE ALL ON FUNCTION public.get_service_order_timeline(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_service_order_timeline(UUID) TO authenticated;

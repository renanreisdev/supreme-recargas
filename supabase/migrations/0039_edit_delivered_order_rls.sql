-- Migration 0039: Permite correção pós-baixa em OS já entregues (edit_delivered_order)
-- Atualiza políticas RLS de service_orders, payments e cash_register_movements e concede permissão ao grupo Administrador padrão.

-- 1. service_orders: UPDATE
DROP POLICY IF EXISTS service_orders_update_authorized ON public.service_orders;
CREATE POLICY service_orders_update_authorized
ON public.service_orders
FOR UPDATE
TO public
USING (
  (current_user_role() = 'SUPER_ADMIN'::text)
  OR (
    (tenant_id = current_tenant_id())
    AND (
      current_user_has_permission('edit_entry'::text)
      OR current_user_has_permission('edit_delivered_order'::text)
      OR current_user_has_permission('orders_edit'::text)
      OR current_user_has_permission('register_delivery'::text)
      OR current_user_has_permission('update_tech_status'::text)
      OR current_user_has_permission('technical_update'::text)
      OR current_user_has_permission('reopen_entry'::text)
      OR current_user_has_permission('orders_reopen'::text)
      OR current_user_has_permission('create_entry'::text)
    )
  )
)
WITH CHECK (
  (current_user_role() = 'SUPER_ADMIN'::text)
  OR (
    (tenant_id = current_tenant_id())
    AND (
      current_user_has_permission('edit_entry'::text)
      OR current_user_has_permission('edit_delivered_order'::text)
      OR current_user_has_permission('orders_edit'::text)
      OR current_user_has_permission('register_delivery'::text)
      OR current_user_has_permission('update_tech_status'::text)
      OR current_user_has_permission('technical_update'::text)
      OR current_user_has_permission('reopen_entry'::text)
      OR current_user_has_permission('orders_reopen'::text)
      OR current_user_has_permission('create_entry'::text)
    )
  )
);

-- 2. payments: INSERT (para anotar forma de pagamento retroativamente em OS baixada em Outro PDV)
DROP POLICY IF EXISTS payments_insert_authorized ON public.payments;
CREATE POLICY payments_insert_authorized
ON public.payments
FOR INSERT
TO public
WITH CHECK (
  (current_user_role() = 'SUPER_ADMIN'::text)
  OR (
    (tenant_id = current_tenant_id())
    AND (
      current_user_has_permission('register_delivery'::text)
      OR current_user_has_permission('edit_delivered_order'::text)
      OR current_user_has_permission('create_entry'::text)
      OR current_user_has_permission('orders_create'::text)
      OR current_user_has_permission('cash_register_operate'::text)
    )
  )
);

-- 3. payments: UPDATE (para corrigir forma de pagamento em OS já entregue)
DROP POLICY IF EXISTS payments_modify_authorized ON public.payments;
CREATE POLICY payments_modify_authorized
ON public.payments
FOR UPDATE
TO public
USING (
  (current_user_role() = 'SUPER_ADMIN'::text)
  OR (
    (tenant_id = current_tenant_id())
    AND (
      current_user_has_permission('edit_delivered_order'::text)
      OR current_user_has_permission('delete_entry'::text)
      OR current_user_has_permission('reopen_entry'::text)
      OR current_user_has_permission('manage_company'::text)
    )
  )
)
WITH CHECK (
  (current_user_role() = 'SUPER_ADMIN'::text)
  OR (
    (tenant_id = current_tenant_id())
    AND (
      current_user_has_permission('edit_delivered_order'::text)
      OR current_user_has_permission('delete_entry'::text)
      OR current_user_has_permission('reopen_entry'::text)
      OR current_user_has_permission('manage_company'::text)
    )
  )
);

-- 4. cash_register_movements: UPDATE (para sincronizar método de pagamento em caixa ainda aberto)
DROP POLICY IF EXISTS cash_register_movements_update_authorized ON public.cash_register_movements;
CREATE POLICY cash_register_movements_update_authorized
ON public.cash_register_movements
FOR UPDATE
TO public
USING (
  (current_user_role() = 'SUPER_ADMIN'::text)
  OR (
    (tenant_id = current_tenant_id())
    AND (
      current_user_has_permission('edit_delivered_order'::text)
      OR current_user_has_permission('cash_register_operate'::text)
      OR current_user_has_permission('cash_register_sangria'::text)
      OR current_user_has_permission('cash_register_close'::text)
      OR current_user_has_permission('register_delivery'::text)
    )
  )
)
WITH CHECK (
  (current_user_role() = 'SUPER_ADMIN'::text)
  OR (
    (tenant_id = current_tenant_id())
    AND (
      current_user_has_permission('edit_delivered_order'::text)
      OR current_user_has_permission('cash_register_operate'::text)
      OR current_user_has_permission('cash_register_sangria'::text)
      OR current_user_has_permission('cash_register_close'::text)
      OR current_user_has_permission('register_delivery'::text)
    )
  )
);

-- 5. Garantir edit_delivered_order = true nos grupos padrão Administrador já existentes
UPDATE public.permission_groups
SET permissions = jsonb_set(
  COALESCE(permissions, '{}'::jsonb),
  '{edit_delivered_order}',
  'true'::jsonb,
  true
)
WHERE default_role = 'ADMINISTRADOR'
  AND is_system_default = true;

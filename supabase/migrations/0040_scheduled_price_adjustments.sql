-- Migration 0040: Tabela de Reajustes Programados de Preços + pg_cron automático + Permissão manage_prices

-- 1. Habilitar pg_cron (disponível no catálogo do Supabase)
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

-- 2. Tabela de lotes de reajuste (imediatos aplicados para histórico/reversão e agendados para execução automática)
CREATE TABLE IF NOT EXISTS public.scheduled_price_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  title text NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPLIED', 'CANCELLED', 'REVERTED', 'FAILED')),
  scheduled_for timestamptz NOT NULL,
  changes jsonb NOT NULL DEFAULT '[]'::jsonb,
  items_count integer NOT NULL DEFAULT 0,
  created_by uuid,
  created_by_name text,
  applied_at timestamptz,
  applied_by_name text,
  reverted_at timestamptz,
  reverted_by_name text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_scheduled_price_adjustments_tenant_status
  ON public.scheduled_price_adjustments (tenant_id, status, scheduled_for);

CREATE INDEX IF NOT EXISTS idx_scheduled_price_adjustments_pending_due
  ON public.scheduled_price_adjustments (scheduled_for)
  WHERE status = 'PENDING';

-- 3. RLS restrita ao tenant + permissão manage_prices (ou SUPER_ADMIN)
ALTER TABLE public.scheduled_price_adjustments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS scheduled_price_adjustments_select ON public.scheduled_price_adjustments;
CREATE POLICY scheduled_price_adjustments_select
ON public.scheduled_price_adjustments
FOR SELECT
TO public
USING (
  (current_user_role() = 'SUPER_ADMIN'::text)
  OR (
    (tenant_id = current_tenant_id())
    AND (
      current_user_has_permission('manage_prices'::text)
      OR current_user_has_permission('manage_models'::text)
      OR current_user_has_permission('manage_company'::text)
    )
  )
);

DROP POLICY IF EXISTS scheduled_price_adjustments_insert ON public.scheduled_price_adjustments;
CREATE POLICY scheduled_price_adjustments_insert
ON public.scheduled_price_adjustments
FOR INSERT
TO public
WITH CHECK (
  (current_user_role() = 'SUPER_ADMIN'::text)
  OR (
    (tenant_id = current_tenant_id())
    AND (
      current_user_has_permission('manage_prices'::text)
      OR current_user_has_permission('manage_company'::text)
    )
  )
);

DROP POLICY IF EXISTS scheduled_price_adjustments_update ON public.scheduled_price_adjustments;
CREATE POLICY scheduled_price_adjustments_update
ON public.scheduled_price_adjustments
FOR UPDATE
TO public
USING (
  (current_user_role() = 'SUPER_ADMIN'::text)
  OR (
    (tenant_id = current_tenant_id())
    AND (
      current_user_has_permission('manage_prices'::text)
      OR current_user_has_permission('manage_company'::text)
    )
  )
)
WITH CHECK (
  (current_user_role() = 'SUPER_ADMIN'::text)
  OR (
    (tenant_id = current_tenant_id())
    AND (
      current_user_has_permission('manage_prices'::text)
      OR current_user_has_permission('manage_company'::text)
    )
  )
);

DROP POLICY IF EXISTS scheduled_price_adjustments_delete ON public.scheduled_price_adjustments;
CREATE POLICY scheduled_price_adjustments_delete
ON public.scheduled_price_adjustments
FOR DELETE
TO public
USING (
  (current_user_role() = 'SUPER_ADMIN'::text)
  OR (
    (tenant_id = current_tenant_id())
    AND (
      current_user_has_permission('manage_prices'::text)
      OR current_user_has_permission('manage_company'::text)
    )
  )
);

-- 4. Adicionar tabela à publicação Realtime do Supabase (se ainda não estiver)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1
       FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'scheduled_price_adjustments'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.scheduled_price_adjustments;
  END IF;
END $$;

-- 5. Função atômica de aplicação de um lote PENDING
CREATE OR REPLACE FUNCTION public.apply_price_adjustment_batch(
  p_batch_id uuid,
  p_actor_name text DEFAULT 'Agendador Automático'
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch public.scheduled_price_adjustments%ROWTYPE;
  v_elem jsonb;
  v_kind text;
  v_service_id text;
  v_model_id uuid;
  v_new_price numeric;
  v_now timestamptz := now();
  v_actor text := COALESCE(NULLIF(trim(p_actor_name), ''), 'Agendador Automático');
BEGIN
  SELECT *
  INTO v_batch
  FROM public.scheduled_price_adjustments
  WHERE id = p_batch_id
  FOR UPDATE;

  IF NOT FOUND OR v_batch.status <> 'PENDING' THEN
    RETURN false;
  END IF;

  FOR v_elem IN
    SELECT value
    FROM jsonb_array_elements(COALESCE(v_batch.changes, '[]'::jsonb))
  LOOP
    v_kind := v_elem->>'kind';
    v_service_id := NULLIF(trim(COALESCE(v_elem->>'service_id', '')), '');

    IF v_service_id IS NULL THEN
      CONTINUE;
    END IF;

    IF v_kind = 'SERVICE_DEFAULT' THEN
      IF jsonb_typeof(v_elem->'new_price') IN ('number', 'string') THEN
        v_new_price := GREATEST(0, ROUND(((v_elem->>'new_price')::numeric), 2));
        UPDATE public.services
        SET default_price = v_new_price,
            updated_at = v_now
        WHERE id = v_service_id::uuid
          AND tenant_id = v_batch.tenant_id
          AND COALESCE(allow_custom_price, false) = false;
      END IF;
    ELSIF v_kind = 'MODEL_SERVICE_OVERRIDE' THEN
      IF NULLIF(trim(COALESCE(v_elem->>'model_id', '')), '') IS NULL THEN
        CONTINUE;
      END IF;
      v_model_id := (v_elem->>'model_id')::uuid;

      IF v_elem->'new_price' IS NULL OR jsonb_typeof(v_elem->'new_price') = 'null' THEN
        UPDATE public.item_models
        SET service_prices = COALESCE(service_prices, '{}'::jsonb) - v_service_id,
            updated_at = v_now
        WHERE id = v_model_id
          AND tenant_id = v_batch.tenant_id;
      ELSE
        v_new_price := GREATEST(0, ROUND(((v_elem->>'new_price')::numeric), 2));
        UPDATE public.item_models
        SET service_prices = jsonb_set(
              COALESCE(service_prices, '{}'::jsonb),
              ARRAY[v_service_id],
              to_jsonb(v_new_price),
              true
            ),
            updated_at = v_now
        WHERE id = v_model_id
          AND tenant_id = v_batch.tenant_id;
      END IF;
    END IF;
  END LOOP;

  UPDATE public.scheduled_price_adjustments
  SET status = 'APPLIED',
      applied_at = v_now,
      applied_by_name = v_actor,
      error_message = NULL,
      updated_at = v_now
  WHERE id = v_batch.id;

  INSERT INTO public.audit_logs (
    id,
    tenant_id,
    user_name,
    action,
    resource,
    resource_id,
    details,
    created_at
  )
  VALUES (
    gen_random_uuid(),
    v_batch.tenant_id,
    v_actor,
    'REAJUSTE_PRECOS_APLICADO',
    'pricing',
    v_batch.id::text,
    format('Reajuste programado "%s" aplicado automaticamente (%s alterações).', v_batch.title, COALESCE(v_batch.items_count, jsonb_array_length(COALESCE(v_batch.changes, '[]'::jsonb)))),
    v_now
  );

  RETURN true;
END;
$$;

-- 6. Varredura global (executada pelo pg_cron)
CREATE OR REPLACE FUNCTION public.apply_due_price_adjustments()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec record;
  v_applied integer := 0;
BEGIN
  FOR v_rec IN
    SELECT id
    FROM public.scheduled_price_adjustments
    WHERE status = 'PENDING'
      AND scheduled_for <= now()
    ORDER BY scheduled_for ASC
  LOOP
    BEGIN
      IF public.apply_price_adjustment_batch(v_rec.id, 'Agendador Automático') THEN
        v_applied := v_applied + 1;
      END IF;
    EXCEPTION
      WHEN OTHERS THEN
        UPDATE public.scheduled_price_adjustments
        SET status = 'FAILED',
            error_message = LEFT(SQLERRM, 500),
            updated_at = now()
        WHERE id = v_rec.id;
    END;
  END LOOP;

  RETURN v_applied;
END;
$$;

-- 7. Varredura sob demanda por tenant (fallback na sincronização do cliente)
CREATE OR REPLACE FUNCTION public.apply_due_price_adjustments_for_tenant(p_tenant_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec record;
  v_applied integer := 0;
BEGIN
  IF NOT (
    current_user_role() = 'SUPER_ADMIN'::text
    OR p_tenant_id = current_tenant_id()
  ) THEN
    RETURN 0;
  END IF;

  FOR v_rec IN
    SELECT id
    FROM public.scheduled_price_adjustments
    WHERE tenant_id = p_tenant_id
      AND status = 'PENDING'
      AND scheduled_for <= now()
    ORDER BY scheduled_for ASC
  LOOP
    BEGIN
      IF public.apply_price_adjustment_batch(v_rec.id, 'Agendador Automático') THEN
        v_applied := v_applied + 1;
      END IF;
    EXCEPTION
      WHEN OTHERS THEN
        UPDATE public.scheduled_price_adjustments
        SET status = 'FAILED',
            error_message = LEFT(SQLERRM, 500),
            updated_at = now()
        WHERE id = v_rec.id;
    END;
  END LOOP;

  RETURN v_applied;
END;
$$;

-- 8. Permissões estritas de execução RPC
REVOKE ALL ON FUNCTION public.apply_price_adjustment_batch(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_due_price_adjustments() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_due_price_adjustments_for_tenant(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_due_price_adjustments_for_tenant(uuid) TO authenticated;

-- 9. Agendamento pg_cron a cada 5 minutos
DO $$
DECLARE
  v_existing_job_id bigint;
BEGIN
  SELECT jobid
  INTO v_existing_job_id
  FROM cron.job
  WHERE jobname = 'agilos_apply_due_price_adjustments'
  LIMIT 1;

  IF v_existing_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(v_existing_job_id);
  END IF;

  PERFORM cron.schedule(
    'agilos_apply_due_price_adjustments',
    '*/5 * * * *',
    'SELECT public.apply_due_price_adjustments();'
  );
END $$;

-- 10. Garantir manage_prices = true nos grupos padrão Administrador existentes
UPDATE public.permission_groups
SET permissions = jsonb_set(
  COALESCE(permissions, '{}'::jsonb),
  '{manage_prices}',
  'true'::jsonb,
  true
)
WHERE default_role = 'ADMINISTRADOR'
  AND is_system_default = true;

-- ============================================================================
-- MIGRATION 0033: PRE-PRODUCTION SECURITY HARDENING
-- Addresses remaining pre-production audit findings:
--   #2 / #4 / #16: Rate-limiting table & atomic RPC (`check_rate_limit`)
--   #16: Rate-limit + replay lock on public tracking RPCs + restrict platform_settings from anon
--   #12: Server-side JSONB payload size cap on service_order_items
--   #19: Fix mutable search_path on legacy SECURITY DEFINER trigger function
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Rate-limiting storage (service_role / SECURITY DEFINER internal only)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.security_rate_limits (
  bucket_key   TEXT PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  hit_count    INT NOT NULL DEFAULT 1,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.security_rate_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.security_rate_limits FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.check_rate_limit(
  p_bucket TEXT,
  p_max_hits INT,
  p_window_seconds INT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now      TIMESTAMPTZ := clock_timestamp();
  v_clean    TEXT := left(btrim(coalesce(p_bucket, '')), 200);
  v_window   INTERVAL;
  v_hits     INT;
BEGIN
  IF v_clean = '' OR p_max_hits <= 0 OR p_window_seconds <= 0 THEN
    RETURN FALSE;
  END IF;

  v_window := make_interval(secs => p_window_seconds);

  INSERT INTO public.security_rate_limits (bucket_key, window_start, hit_count, updated_at)
  VALUES (v_clean, v_now, 1, v_now)
  ON CONFLICT (bucket_key) DO UPDATE
  SET
    hit_count = CASE
      WHEN public.security_rate_limits.window_start + v_window <= v_now THEN 1
      ELSE public.security_rate_limits.hit_count + 1
    END,
    window_start = CASE
      WHEN public.security_rate_limits.window_start + v_window <= v_now THEN v_now
      ELSE public.security_rate_limits.window_start
    END,
    updated_at = v_now
  RETURNING hit_count INTO v_hits;

  -- Periodic lightweight cleanup of stale buckets (> 24h)
  IF random() < 0.01 THEN
    DELETE FROM public.security_rate_limits
    WHERE updated_at < (v_now - INTERVAL '24 hours');
  END IF;

  RETURN v_hits <= p_max_hits;
END;
$$;

REVOKE ALL ON FUNCTION public.check_rate_limit(TEXT, INT, INT) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Harden public tracking RPCs with rate limiting and idempotency lock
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

  IF NOT public.check_rate_limit('pub_track:' || v_token, 60, 60) THEN
    RAISE EXCEPTION 'Muitas solicitações. Aguarde um instante.' USING ERRCODE = 'P0001';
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

REVOKE ALL ON FUNCTION public.get_public_order_tracking(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_order_tracking(TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_public_quality_decision(
  p_token TEXT,
  p_item_id UUID,
  p_decision TEXT,
  p_feedback TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_token         TEXT;
  v_decision      TEXT;
  v_feedback      TEXT;
  v_order         RECORD;
  v_item          RECORD;
  v_now           TIMESTAMPTZ := clock_timestamp();
  v_now_iso       TEXT;
  v_now_br        TEXT;
  v_raw_qr        JSONB;
  v_updated_qr    JSONB;
  v_updated_cf    JSONB;
  v_action_tag    TEXT;
  v_decision_line TEXT;
  v_prev_notes    TEXT;
  v_updated_notes TEXT;
BEGIN
  v_token := lower(btrim(coalesce(p_token, '')));
  IF v_token !~ '^[0-9a-f]{32}$' THEN
    RAISE EXCEPTION 'Token de acompanhamento inválido.' USING ERRCODE = '22023';
  END IF;

  IF NOT public.check_rate_limit('pub_qual:' || v_token, 10, 300) THEN
    RAISE EXCEPTION 'Muitas tentativas registradas. Aguarde alguns minutos.' USING ERRCODE = 'P0001';
  END IF;

  v_decision := upper(btrim(coalesce(p_decision, '')));
  IF v_decision NOT IN ('APPROVED', 'REJECTED') THEN
    RAISE EXCEPTION 'Decisão inválida.' USING ERRCODE = '22023';
  END IF;

  v_feedback := nullif(left(btrim(coalesce(p_feedback, '')), 500), '');

  SELECT so.id, so.tenant_id, so.order_number, so.status
  INTO v_order
  FROM public.service_orders so
  WHERE so.tracking_token = v_token
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Atendimento não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.status::TEXT IN ('ENTREGUE', 'CANCELADA') THEN
    RAISE EXCEPTION 'Esta ordem de serviço já foi encerrada e não aceita alterações.' USING ERRCODE = 'P0001';
  END IF;

  SELECT
    it.id,
    it.internal_identifier,
    it.custom_field_values,
    it.technical_notes
  INTO v_item
  FROM public.service_order_items it
  WHERE it.id = p_item_id
    AND it.service_order_id = v_order.id
    AND it.tenant_id = v_order.tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Item não encontrado para este atendimento.' USING ERRCODE = 'P0002';
  END IF;

  v_raw_qr := v_item.custom_field_values->'quality_review';
  IF v_raw_qr IS NULL
     OR jsonb_typeof(v_raw_qr) <> 'object'
     OR lower(coalesce(v_raw_qr->>'request_approval', '')) <> 'true'
  THEN
    RAISE EXCEPTION 'Aprovação de qualidade não solicitada para este item.' USING ERRCODE = '42501';
  END IF;

  IF upper(coalesce(v_raw_qr->>'decision', '')) IN ('APPROVED', 'REJECTED') THEN
    RAISE EXCEPTION 'Decisão de qualidade já registrada para este item.' USING ERRCODE = 'P0001';
  END IF;

  v_now_iso := to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_now_br := to_char(v_now AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI');

  v_updated_qr := (v_raw_qr - 'customer_feedback') || jsonb_build_object(
    'decision', v_decision,
    'decided_at', v_now_iso,
    'updated_at', v_now_iso
  );

  IF v_feedback IS NOT NULL THEN
    v_updated_qr := v_updated_qr || jsonb_build_object('customer_feedback', v_feedback);
  END IF;

  v_updated_cf := coalesce(v_item.custom_field_values, '{}'::jsonb) || jsonb_build_object('quality_review', v_updated_qr);

  v_action_tag := CASE
    WHEN v_decision = 'APPROVED' THEN 'CLIENTE ACEITOU A QUALIDADE PELO SITE'
    ELSE 'CLIENTE NÃO ACEITOU A QUALIDADE PELO SITE'
  END;

  v_decision_line := '[' || v_action_tag
    || CASE WHEN v_feedback IS NOT NULL THEN ' - Obs: ' || v_feedback ELSE '' END
    || ' em ' || v_now_br || ']';

  SELECT nullif(btrim(string_agg(line, E'\n')), '')
  INTO v_prev_notes
  FROM unnest(string_to_array(coalesce(v_item.technical_notes, ''), E'\n')) WITH ORDINALITY AS t(line, ord)
  WHERE line NOT LIKE '[CLIENTE ACEITOU A QUALIDADE%'
    AND line NOT LIKE '[CLIENTE NÃO ACEITOU A QUALIDADE%';

  v_updated_notes := CASE
    WHEN v_prev_notes IS NOT NULL THEN v_prev_notes || E'\n' || v_decision_line
    ELSE v_decision_line
  END;

  UPDATE public.service_order_items
  SET
    custom_field_values = v_updated_cf,
    technical_notes = v_updated_notes,
    updated_at = v_now
  WHERE id = v_item.id
    AND service_order_id = v_order.id
    AND tenant_id = v_order.tenant_id;

  UPDATE public.service_orders
  SET updated_at = v_now
  WHERE id = v_order.id
    AND tenant_id = v_order.tenant_id;

  INSERT INTO public.audit_logs (
    id,
    tenant_id,
    user_id,
    user_name,
    action,
    resource,
    resource_id,
    details,
    created_at
  ) VALUES (
    gen_random_uuid(),
    v_order.tenant_id,
    NULL,
    'Cliente (Portal Público)',
    CASE WHEN v_decision = 'APPROVED' THEN 'ACEITE_QUALIDADE_CLIENTE' ELSE 'RECUSA_QUALIDADE_CLIENTE' END,
    'service_order_items',
    v_item.id::text,
    CASE WHEN v_decision = 'APPROVED' THEN 'Cliente aceitou' ELSE 'Cliente recusou' END
      || ' a qualidade da foto técnica na OS nº ' || coalesce(v_order.order_number, '')
      || ' (Item: ' || coalesce(v_item.internal_identifier, '') || ')'
      || CASE WHEN v_feedback IS NOT NULL THEN ' - "' || v_feedback || '"' ELSE '' END,
    v_now
  );

  RETURN public.get_public_order_tracking(v_token);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_public_quality_decision(TEXT, UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_public_quality_decision(TEXT, UUID, TEXT, TEXT) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Restrict platform_settings (pix_key / contacts) from anon
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "platform_settings_read_all" ON public.platform_settings;
DROP POLICY IF EXISTS "platform_settings_read_authenticated" ON public.platform_settings;

CREATE POLICY "platform_settings_read_authenticated"
  ON public.platform_settings FOR SELECT
  TO authenticated
  USING (TRUE);

CREATE OR REPLACE FUNCTION public.get_public_platform_info()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'platform_name', ps.platform_name,
    'default_trial_days', ps.default_trial_days,
    'annual_discount_percent', ps.annual_discount_percent,
    'global_announcement', ps.global_announcement,
    'global_announcement_type', ps.global_announcement_type
  )
  FROM public.platform_settings ps
  WHERE ps.id = 'global'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_platform_info() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_platform_info() TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. JSONB payload size cap on service_order_items (1 MB)
-- ----------------------------------------------------------------------------
ALTER TABLE public.service_order_items
  DROP CONSTRAINT IF EXISTS chk_service_order_items_custom_fields_size;

ALTER TABLE public.service_order_items
  ADD CONSTRAINT chk_service_order_items_custom_fields_size
  CHECK (custom_field_values IS NULL OR pg_column_size(custom_field_values) <= 1048576)
  NOT VALID;

-- ----------------------------------------------------------------------------
-- 5. Fix search_path on legacy SECURITY DEFINER trigger function
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regprocedure('public.audit_cartridge_status_change()') IS NOT NULL THEN
    ALTER FUNCTION public.audit_cartridge_status_change() SET search_path = public, pg_temp;
  END IF;
END $$;

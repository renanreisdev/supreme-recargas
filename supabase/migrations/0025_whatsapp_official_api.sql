-- ============================================================================
-- MIGRATION 0025: OFFICIAL WHATSAPP CLOUD API (META) — PHASE 1
-- Zero-cost multi-tenant structure (BYO Meta credentials per company),
-- strict RLS isolating access_token server-side, customer opt-in, and logs.
-- ============================================================================

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS public.whatsapp_tenant_configs (
  tenant_id UUID PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  phone_number_id TEXT NOT NULL DEFAULT '',
  waba_id TEXT NOT NULL DEFAULT '',
  access_token TEXT NOT NULL DEFAULT '',
  webhook_verify_token TEXT NOT NULL DEFAULT encode(gen_random_bytes(16), 'hex'),
  api_version TEXT NOT NULL DEFAULT 'v21.0',
  trigger_on_open BOOLEAN NOT NULL DEFAULT FALSE,
  trigger_on_ready BOOLEAN NOT NULL DEFAULT TRUE,
  trigger_on_quality_review BOOLEAN NOT NULL DEFAULT TRUE,
  trigger_on_delivered BOOLEAN NOT NULL DEFAULT FALSE,
  template_order_opened TEXT NOT NULL DEFAULT 'agilos_os_aberta',
  template_order_ready TEXT NOT NULL DEFAULT 'agilos_os_pronta',
  template_quality_review TEXT NOT NULL DEFAULT 'agilos_aprovacao_qualidade',
  template_order_delivered TEXT NOT NULL DEFAULT 'agilos_os_entregue',
  template_language TEXT NOT NULL DEFAULT 'pt_BR',
  verified_phone_display TEXT,
  verified_business_name TEXT,
  last_tested_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Security: Never expose Meta access tokens to browser anon/authenticated clients.
-- Only Edge Functions using SERVICE_ROLE_KEY read/write this table.
ALTER TABLE public.whatsapp_tenant_configs ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.whatsapp_message_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  service_order_id UUID,
  order_number TEXT,
  customer_name TEXT,
  recipient_phone TEXT NOT NULL,
  event_type TEXT NOT NULL,
  template_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'QUEUED',
  meta_message_id TEXT,
  error_message TEXT,
  triggered_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_logs_tenant_created
  ON public.whatsapp_message_logs (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wa_logs_order
  ON public.whatsapp_message_logs (service_order_id);

CREATE INDEX IF NOT EXISTS idx_wa_logs_meta_msg
  ON public.whatsapp_message_logs (meta_message_id);

ALTER TABLE public.whatsapp_message_logs ENABLE ROW LEVEL SECURITY;

-- Migration 0031: Store per-tenant Meta App Secret (server-only) for HMAC X-Hub-Signature-256 webhook verification
ALTER TABLE public.whatsapp_tenant_configs
  ADD COLUMN IF NOT EXISTS app_secret TEXT;

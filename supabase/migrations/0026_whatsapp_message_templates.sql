-- Add customizable per-tenant WhatsApp message templates to company_settings
ALTER TABLE public.company_settings
ADD COLUMN IF NOT EXISTS whatsapp_message_templates JSONB;

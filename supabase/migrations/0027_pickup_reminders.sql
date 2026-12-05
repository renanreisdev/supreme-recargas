-- Pickup reminder rule config, per-order pickup reminder history, and official WhatsApp API trigger
ALTER TABLE public.company_settings
ADD COLUMN IF NOT EXISTS pickup_reminder_config JSONB;

ALTER TABLE public.service_orders
ADD COLUMN IF NOT EXISTS pickup_reminders JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.whatsapp_tenant_configs
ADD COLUMN IF NOT EXISTS trigger_on_pickup_reminder BOOLEAN NOT NULL DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS template_pickup_reminder TEXT NOT NULL DEFAULT 'agilos_lembrete_retirada';

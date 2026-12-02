-- ============================================================================
-- MIGRATION 0018: CONFIGURAÇÕES DE IMPRESSÃO DIRETA & IMPRESSORA PADRÃO
-- Suporta térmica de rede (IP:9100), térmica Windows (RAW) e GDI (qualquer A4/Laser)
-- ============================================================================

ALTER TABLE public.company_settings
  ADD COLUMN IF NOT EXISTS print_dispatch_mode text DEFAULT 'BROWSER',
  ADD COLUMN IF NOT EXISTS direct_print_on_button_click boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS allow_per_terminal_printer boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS default_printer_mode text DEFAULT 'ESC_POS_NETWORK',
  ADD COLUMN IF NOT EXISTS default_printer_name text,
  ADD COLUMN IF NOT EXISTS default_printer_host text,
  ADD COLUMN IF NOT EXISTS default_printer_port integer DEFAULT 9100,
  ADD COLUMN IF NOT EXISTS printer_auto_cut boolean DEFAULT true;

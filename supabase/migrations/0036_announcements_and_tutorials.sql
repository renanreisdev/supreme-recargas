-- ============================================================================
-- MIGRATION 0036: Avisos de Novidades Relevantes & Leitura por Usuário
-- Gerenciado pelo Super Admin para comunicar novidades relevantes de uso
-- segmentadas por perfil/permissão, com controle persistente de leitura.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.system_announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  bullets JSONB NOT NULL DEFAULT '[]'::jsonb,
  category TEXT NOT NULL DEFAULT 'NOVIDADE' CHECK (category IN ('NOVIDADE', 'MELHORIA', 'IMPORTANTE')),
  display_mode TEXT NOT NULL DEFAULT 'BADGE_ONLY' CHECK (display_mode IN ('BADGE_ONLY', 'POPUP_ONCE')),
  target_roles TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  required_permissions TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  image_url TEXT,
  tutorial_id TEXT,
  action_url TEXT,
  action_label TEXT,
  version_tag TEXT,
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  published_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_system_announcements_published
  ON public.system_announcements (is_published, published_at DESC);

ALTER TABLE public.system_announcements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "system_announcements_select_published_or_super_admin" ON public.system_announcements;
CREATE POLICY "system_announcements_select_published_or_super_admin"
  ON public.system_announcements
  FOR SELECT
  USING (
    public.current_user_role() = 'SUPER_ADMIN'
    OR (
      auth.uid() IS NOT NULL
      AND is_published = TRUE
      AND (published_at IS NULL OR published_at <= NOW())
      AND (expires_at IS NULL OR expires_at > NOW())
    )
  );

DROP POLICY IF EXISTS "system_announcements_insert_super_admin" ON public.system_announcements;
CREATE POLICY "system_announcements_insert_super_admin"
  ON public.system_announcements
  FOR INSERT
  WITH CHECK (public.current_user_role() = 'SUPER_ADMIN');

DROP POLICY IF EXISTS "system_announcements_update_super_admin" ON public.system_announcements;
CREATE POLICY "system_announcements_update_super_admin"
  ON public.system_announcements
  FOR UPDATE
  USING (public.current_user_role() = 'SUPER_ADMIN')
  WITH CHECK (public.current_user_role() = 'SUPER_ADMIN');

DROP POLICY IF EXISTS "system_announcements_delete_super_admin" ON public.system_announcements;
CREATE POLICY "system_announcements_delete_super_admin"
  ON public.system_announcements
  FOR DELETE
  USING (public.current_user_role() = 'SUPER_ADMIN');

CREATE TABLE IF NOT EXISTS public.user_announcement_reads (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  announcement_id UUID NOT NULL REFERENCES public.system_announcements(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, announcement_id)
);

CREATE INDEX IF NOT EXISTS idx_user_announcement_reads_announcement
  ON public.user_announcement_reads (announcement_id);

ALTER TABLE public.user_announcement_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_announcement_reads_select_own_or_super_admin" ON public.user_announcement_reads;
CREATE POLICY "user_announcement_reads_select_own_or_super_admin"
  ON public.user_announcement_reads
  FOR SELECT
  USING (user_id = auth.uid() OR public.current_user_role() = 'SUPER_ADMIN');

DROP POLICY IF EXISTS "user_announcement_reads_insert_own" ON public.user_announcement_reads;
CREATE POLICY "user_announcement_reads_insert_own"
  ON public.user_announcement_reads
  FOR INSERT
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "user_announcement_reads_delete_own" ON public.user_announcement_reads;
CREATE POLICY "user_announcement_reads_delete_own"
  ON public.user_announcement_reads
  FOR DELETE
  USING (user_id = auth.uid());

REVOKE ALL ON TABLE public.system_announcements FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.system_announcements TO authenticated;

REVOKE ALL ON TABLE public.user_announcement_reads FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.user_announcement_reads TO authenticated;

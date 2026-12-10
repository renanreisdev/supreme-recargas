import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  TUTORIAL_CATALOG,
  getAccessibleTutorials,
  getCompletedTutorialIds,
  getTutorialsForRoute,
  markTutorialCompleted,
  resetTutorialProgress,
  sanitizeSafeUrl
} from '@/lib/tutorials';
import {
  ANNOUNCEMENT_TEMPLATES,
  getNextAutoPopupAnnouncement,
  isAnnouncementVisibleForUser
} from '@/lib/announcements';
import type { SystemAnnouncement, UserRole } from '@/types';

function makeAnnouncement(overrides: Partial<SystemAnnouncement> = {}): SystemAnnouncement {
  return {
    id: 'ann-1',
    title: 'Novidade de Teste',
    summary: 'Resumo objetivo da mudança.',
    bullets: ['Ponto 1', 'Ponto 2'],
    category: 'NOVIDADE',
    display_mode: 'POPUP_ONCE',
    target_roles: [],
    required_permissions: [],
    image_url: null,
    tutorial_id: null,
    action_url: null,
    action_label: null,
    version_tag: 'v1.4.0',
    is_published: true,
    published_at: '2026-12-09T12:00:00Z',
    expires_at: null,
    created_at: '2026-12-09T12:00:00Z',
    ...overrides
  };
}

describe('Central de Tutoriais & Avisos de Novidades', () => {
  const memStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;

  beforeEach(() => {
    memStorage.clear();
    const fakeStorage = {
      getItem: (k: string) => memStorage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memStorage.set(k, String(v));
      },
      removeItem: (k: string) => {
        memStorage.delete(k);
      },
      clear: () => memStorage.clear()
    };
    (globalThis as any).window = { dispatchEvent: () => true };
    (globalThis as any).localStorage = fakeStorage;
  });

  afterEach(() => {
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
  });

  it('filtra tutoriais por permissão/cargo e prioriza tutoriais da rota atual', () => {
    const adminPerms = () => true;
    const allAdmin = getAccessibleTutorials({ role: 'ADMINISTRADOR' }, adminPerms);
    expect(allAdmin.length).toBe(TUTORIAL_CATALOG.length);

    // Técnico com acesso apenas à bancada e visualização de OS não vê tutoriais de config/retirada
    const techPerms = (p: string) => p === 'technical_workbench' || p === 'view_entries';
    const techList = getAccessibleTutorials({ role: 'TECNICO' }, techPerms);
    const techIds = techList.map((t) => t.id);
    expect(techIds).toContain('primeiros-passos-navegacao');
    expect(techIds).toContain('bancada-tecnica-kanban');
    expect(techIds).toContain('consultar-os-linha-tempo');
    expect(techIds).not.toContain('hub-local-servidor');
    expect(techIds).not.toContain('equipe-permissoes-email');
    expect(techIds).not.toContain('retirada-entrega-pagamento');

    // Priorização contextual por rota
    const onWorkbench = getTutorialsForRoute('/bancada', { role: 'TECNICO' }, techPerms);
    expect(onWorkbench.contextual[0].id).toBe('bancada-tecnica-kanban');
    expect(onWorkbench.contextual.some((g) => g.id === 'primeiros-passos-navegacao')).toBe(true);
    expect(onWorkbench.others.some((g) => g.id === 'consultar-os-linha-tempo')).toBe(true);
  });

  it('salva, consulta e limpa progresso local de tutoriais por usuário', () => {
    const userId = 'usr-tutorial-1';
    expect(getCompletedTutorialIds(userId)).toEqual([]);

    markTutorialCompleted(userId, 'abrir-nova-os');
    markTutorialCompleted(userId, 'abrir-nova-os'); // idempotente
    markTutorialCompleted(userId, 'bancada-tecnica-kanban');

    expect(getCompletedTutorialIds(userId)).toEqual([
      'abrir-nova-os',
      'bancada-tecnica-kanban'
    ]);

    resetTutorialProgress(userId);
    expect(getCompletedTutorialIds(userId)).toEqual([]);
  });

  it('valida publicação, expiração e segmentação por cargo/permissão em isAnnouncementVisibleForUser', () => {
    const now = new Date('2026-12-09T15:00:00Z');
    const balcaoUser = { role: 'ATENDENTE' as UserRole, created_at: '2026-01-01T00:00:00Z' };
    const adminUser = { role: 'ADMINISTRADOR' as UserRole, created_at: '2026-01-01T00:00:00Z' };
    const balcaoHasPerm = (p: string) => p === 'create_entry' || p === 'view_entries';
    const adminHasPerm = () => true;

    // Rascunho nunca aparece
    expect(
      isAnnouncementVisibleForUser(makeAnnouncement({ is_published: false }), adminUser, adminHasPerm, now)
    ).toBe(false);

    // Expirado não aparece
    expect(
      isAnnouncementVisibleForUser(
        makeAnnouncement({ expires_at: '2026-12-09T14:59:59Z' }),
        adminUser,
        adminHasPerm,
        now
      )
    ).toBe(false);

    // Agendado no futuro não aparece
    expect(
      isAnnouncementVisibleForUser(
        makeAnnouncement({ published_at: '2026-12-10T00:00:00Z' }),
        adminUser,
        adminHasPerm,
        now
      )
    ).toBe(false);

    // Aviso exclusivo de ADMINISTRADOR com manage_company
    const hubAnnouncement = makeAnnouncement({
      target_roles: ['ADMINISTRADOR'],
      required_permissions: ['manage_company']
    });
    expect(isAnnouncementVisibleForUser(hubAnnouncement, balcaoUser, balcaoHasPerm, now)).toBe(false);
    expect(isAnnouncementVisibleForUser(hubAnnouncement, adminUser, adminHasPerm, now)).toBe(true);

    // Aviso para ATENDENTE exigindo permissão de criar/ver OS
    const timelineAnnouncement = makeAnnouncement({
      target_roles: ['ADMINISTRADOR', 'ATENDENTE', 'TECNICO'],
      required_permissions: ['view_entries', 'create_entry']
    });
    expect(isAnnouncementVisibleForUser(timelineAnnouncement, balcaoUser, balcaoHasPerm, now)).toBe(true);
    expect(isAnnouncementVisibleForUser(timelineAnnouncement, balcaoUser, () => false, now)).toBe(false);

    // Mesmo usuário ADMINISTRADOR com override negando view_dashboard não recebe aviso do Dashboard
    const dashboardAnnouncement = makeAnnouncement({
      target_roles: ['ADMINISTRADOR', 'ATENDENTE', 'TECNICO'],
      required_permissions: ['view_dashboard']
    });
    expect(isAnnouncementVisibleForUser(dashboardAnnouncement, adminUser, () => false, now)).toBe(false);
    expect(
      ANNOUNCEMENT_TEMPLATES.some(
        (t) => t.key === 'novo-dashboard-radar' && t.data.required_permissions.includes('view_dashboard')
      )
    ).toBe(true);
    expect(
      ANNOUNCEMENT_TEMPLATES.some(
        (t) => t.key === 'filtro-encerramento-entradas' && t.data.required_permissions.includes('view_entries')
      )
    ).toBe(true);
  });

  it('seleciona apenas o pop-up único elegante, respeita leitura e não spamma usuários recém-criados', () => {
    const now = new Date('2026-12-09T18:00:00Z');
    const veteranAdmin = { role: 'ADMINISTRADOR' as UserRole, created_at: '2026-06-01T00:00:00Z' };
    const brandNewAdmin = { role: 'ADMINISTRADOR' as UserRole, created_at: '2026-12-09T17:00:00Z' };
    const hasPerm = () => true;

    const badgeOnly = makeAnnouncement({
      id: 'ann-badge',
      display_mode: 'BADGE_ONLY',
      published_at: '2026-12-09T16:00:00Z'
    });
    const oldPopup = makeAnnouncement({
      id: 'ann-old-popup',
      display_mode: 'POPUP_ONCE',
      published_at: '2026-10-01T10:00:00Z'
    });
    const recentPopup = makeAnnouncement({
      id: 'ann-recent-popup',
      display_mode: 'POPUP_ONCE',
      published_at: '2026-12-09T12:00:00Z'
    });

    const list = [badgeOnly, oldPopup, recentPopup];

    // Usuário veterano vê o popup mais recente elegível
    const first = getNextAutoPopupAnnouncement(list, [], veteranAdmin, hasPerm, now);
    expect(first?.id).toBe('ann-recent-popup');

    // Após marcar ann-recent-popup como lido, retorna ann-old-popup (se também não lido)
    const second = getNextAutoPopupAnnouncement(list, ['ann-recent-popup'], veteranAdmin, hasPerm, now);
    expect(second?.id).toBe('ann-old-popup');

    // Usuário novo criado em 2026-12-09T17:00Z ignora oldPopup (>24h antes do cadastro),
    // mas vê recentPopup (publicado dentro das 24h anteriores ao cadastro)
    const forNewUser = getNextAutoPopupAnnouncement(list, [], brandNewAdmin, hasPerm, now);
    expect(forNewUser?.id).toBe('ann-recent-popup');

    const afterNewUserRead = getNextAutoPopupAnnouncement(
      list,
      ['ann-recent-popup'],
      brandNewAdmin,
      hasPerm,
      now
    );
    expect(afterNewUserRead).toBeNull();
  });

  it('sanitiza URLs de prints e botões contra esquemas inseguros (XSS)', () => {
    expect(sanitizeSafeUrl('https://cdn.agilos.com/guides/os.gif')).toBe(
      'https://cdn.agilos.com/guides/os.gif'
    );
    expect(sanitizeSafeUrl('/empresa?tab=sincronizacao')).toBe('/empresa?tab=sincronizacao');

    expect(sanitizeSafeUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeSafeUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeSafeUrl('http://insecure.example.com/img.png')).toBeNull();
    expect(sanitizeSafeUrl('//evil.example.com/phish')).toBeNull();
    expect(sanitizeSafeUrl('   ')).toBeNull();
  });
});

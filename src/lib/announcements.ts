import { supabase } from '@/lib/supabase';
import type {
  AnnouncementCategory,
  AnnouncementDisplayMode,
  Profile,
  SystemAnnouncement,
  UserRole
} from '@/types';
import { sanitizeSafeUrl } from '@/lib/tutorials';

export const ANNOUNCEMENTS_UPDATED_EVENT = 'agilos_announcements_updated';

const ANNOUNCEMENTS_CACHE_KEY = 'agilos_announcements_cache_v1';
const READS_CACHE_PREFIX = 'agilos_announcement_reads_v1_';
const NEW_USER_GRACE_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface AnnouncementTemplate {
  key: string;
  label: string;
  data: {
    title: string;
    summary: string;
    bullets: string[];
    category: AnnouncementCategory;
    display_mode: AnnouncementDisplayMode;
    target_roles: UserRole[];
    required_permissions: string[];
    tutorial_id?: string;
    action_url?: string;
    action_label?: string;
    version_tag?: string;
  };
}

export const ANNOUNCEMENT_TEMPLATES: AnnouncementTemplate[] = [
  {
    key: 'novo-dashboard-radar',
    label: 'Novo Dashboard Executivo & Radar',
    data: {
      title: 'Novo Dashboard: Painel Executivo & Radar da Oficina',
      summary:
        'A Visão Geral foi reformulada para mostrar em segundos o ritmo de OS abertas e encerradas, gargalos da bancada e alertas de retirada.',
      bullets: [
        'Gráfico dos últimos 7 dias comparando OS abertas e OS encerradas.',
        'Distribuição em tempo real da bancada por etapa do Kanban e carga por técnico.',
        'Radares Top 5 com os itens há mais tempo na bancada e OS prontas aguardando retirada.',
        'Atalho de 1 clique para conferir OS encerradas hoje (valores financeiros visíveis apenas para perfis autorizados).'
      ],
      category: 'NOVIDADE',
      display_mode: 'POPUP_ONCE',
      target_roles: ['ADMINISTRADOR', 'ATENDENTE', 'TECNICO'],
      required_permissions: ['view_dashboard'],
      tutorial_id: 'primeiros-passos-navegacao',
      action_url: '/dashboard',
      action_label: 'Abrir Novo Dashboard',
      version_tag: 'v1.5'
    }
  },
  {
    key: 'filtro-encerramento-entradas',
    label: 'Filtro por Encerramento em Entradas',
    data: {
      title: 'Novo filtro por Data de Encerramento em Entradas & Histórico',
      summary:
        'Agora você pode alternar entre Abertura e Encerramento em Entradas & Histórico para conferir no fim do dia todas as OS entregues na data.',
      bullets: [
        'Alterne entre Abertura e Encerramento direto na barra de período em Entradas & Histórico.',
        'No modo Encerramento, as OS entregues aparecem ordenadas da mais recente para a mais antiga, com o total conferido no período.',
        'Salve Encerramento + Hoje como seu filtro padrão ou defina como padrão da empresa em Configurações.'
      ],
      category: 'MELHORIA',
      display_mode: 'POPUP_ONCE',
      target_roles: ['ADMINISTRADOR', 'ATENDENTE', 'TECNICO'],
      required_permissions: ['view_entries', 'orders_view'],
      tutorial_id: 'consultar-os-linha-tempo',
      action_url: '/entradas?dateField=CLOSED_AT&datePreset=HOJE',
      action_label: 'Conferir Encerradas Hoje',
      version_tag: 'v1.5'
    }
  },
  {
    key: 'hub-windows-service',
    label: 'Hub Local como Serviço Windows',
    data: {
      title: 'Agil OS Hub agora inicia antes mesmo do login no Windows',
      summary:
        'Para lojas que usam servidor dedicado sem sessão logada, o instalador oficial agora registra o Hub como Serviço do Windows automático no boot.',
      bullets: [
        'Inicia no boot do servidor antes de qualquer usuário fazer login.',
        'Migra automaticamente seu pareamento e dados anteriores durante a atualização.',
        'Baixe e execute o novo AgilOS-Hub-Setup.exe no computador servidor.'
      ],
      category: 'IMPORTANTE',
      display_mode: 'POPUP_ONCE',
      target_roles: ['ADMINISTRADOR'],
      required_permissions: ['manage_company'],
      tutorial_id: 'hub-local-servidor',
      action_url: '/empresa?tab=sincronizacao',
      action_label: 'Abrir Sincronização & Hub Local',
      version_tag: 'v1.4.0'
    }
  },
  {
    key: 'os-timeline-balcao',
    label: 'Linha do Tempo da OS para Equipe',
    data: {
      title: 'Linha do Tempo da OS disponível para toda a equipe de atendimento',
      summary:
        'Agora atendentes e técnicos autorizados a visualizar Ordens de Serviço conseguem acompanhar todo o histórico da OS direto nos detalhes.',
      bullets: [
        'Veja quem abriu, movimentou etapas na bancada, alterou status ou entregou a OS.',
        'Funciona de forma independente do log completo de auditoria administrativa.'
      ],
      category: 'NOVIDADE',
      display_mode: 'BADGE_ONLY',
      target_roles: ['ADMINISTRADOR', 'ATENDENTE', 'TECNICO'],
      required_permissions: ['view_entries', 'create_entry', 'technical_workbench'],
      tutorial_id: 'consultar-os-linha-tempo',
      action_url: '/entradas',
      action_label: 'Ver Ordens de Serviço'
    }
  },
  {
    key: 'external-pdv-payment',
    label: 'Forma de Pagamento em PDV Externo',
    data: {
      title: 'Opção para anotar forma de pagamento mesmo usando PDV externo',
      summary:
        'Empresas que operam o financeiro fora do Agil OS agora podem configurar se desejam anotar a forma de pagamento na entrega para sair nos relatórios.',
      bullets: [
        'Configure em Minha Empresa → Regras Operacionais entre Não exibir, Opcional ou Obrigatória.',
        'As formas anotadas passam a compor os relatórios gerenciais sem exigir abertura de caixa.'
      ],
      category: 'MELHORIA',
      display_mode: 'BADGE_ONLY',
      target_roles: ['ADMINISTRADOR'],
      required_permissions: ['manage_company'],
      action_url: '/empresa?tab=operacional',
      action_label: 'Configurar Regra Operacional'
    }
  },
  {
    key: 'change-employee-email',
    label: 'Troca de E-mail de Colaborador',
    data: {
      title: 'Agora você pode corrigir o e-mail de acesso de colaboradores',
      summary:
        'Administradores com permissão de gestão de usuários podem alterar o e-mail de login de funcionários caso tenha sido cadastrado errado.',
      bullets: [
        'Acesse Minha Empresa → Usuários & Equipe e clique no botão E-mail do colaborador.',
        'A alteração atualiza o acesso imediatamente e preserva todo o histórico e permissões.'
      ],
      category: 'MELHORIA',
      display_mode: 'BADGE_ONLY',
      target_roles: ['ADMINISTRADOR'],
      required_permissions: ['manage_users'],
      tutorial_id: 'equipe-permissoes-email',
      action_url: '/empresa?tab=usuarios',
      action_label: 'Gerenciar Equipe'
    }
  }
];

function normalizeAnnouncementRow(row: any): SystemAnnouncement {
  const bulletsRaw = Array.isArray(row?.bullets)
    ? row.bullets
    : typeof row?.bullets === 'string'
      ? (() => {
          try {
            const parsed = JSON.parse(row.bullets);
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        })()
      : [];

  return {
    id: String(row?.id || ''),
    title: String(row?.title || ''),
    summary: String(row?.summary || ''),
    bullets: bulletsRaw.map((b: any) => String(b || '').trim()).filter(Boolean),
    category:
      row?.category === 'MELHORIA' || row?.category === 'IMPORTANTE'
        ? row.category
        : 'NOVIDADE',
    display_mode: row?.display_mode === 'POPUP_ONCE' ? 'POPUP_ONCE' : 'BADGE_ONLY',
    target_roles: Array.isArray(row?.target_roles)
      ? row.target_roles.filter((r: any) => typeof r === 'string')
      : [],
    required_permissions: Array.isArray(row?.required_permissions)
      ? row.required_permissions.filter((p: any) => typeof p === 'string')
      : [],
    image_url: sanitizeSafeUrl(row?.image_url),
    tutorial_id: typeof row?.tutorial_id === 'string' && row.tutorial_id.trim() ? row.tutorial_id.trim() : null,
    action_url: sanitizeSafeUrl(row?.action_url),
    action_label: typeof row?.action_label === 'string' && row.action_label.trim() ? row.action_label.trim() : null,
    version_tag: typeof row?.version_tag === 'string' && row.version_tag.trim() ? row.version_tag.trim() : null,
    is_published: Boolean(row?.is_published),
    published_at: row?.published_at || null,
    expires_at: row?.expires_at || null,
    created_by: row?.created_by || null,
    created_at: String(row?.created_at || new Date().toISOString()),
    updated_at: row?.updated_at || null
  };
}

export function isAnnouncementVisibleForUser(
  announcement: SystemAnnouncement,
  user: Pick<Profile, 'role' | 'created_at'> | null | undefined,
  hasPermission: (perm: string) => boolean,
  now: Date = new Date()
): boolean {
  if (!user || !announcement.is_published) return false;

  const nowMs = now.getTime();
  if (announcement.published_at) {
    const pubMs = new Date(announcement.published_at).getTime();
    if (!Number.isNaN(pubMs) && pubMs > nowMs) return false;
  }
  if (announcement.expires_at) {
    const expMs = new Date(announcement.expires_at).getTime();
    if (!Number.isNaN(expMs) && expMs <= nowMs) return false;
  }

  // Super Admin sempre visualiza todas as novidades publicadas para validação
  if (user.role === 'SUPER_ADMIN') {
    return true;
  }

  if (announcement.target_roles.length > 0 && !announcement.target_roles.includes(user.role)) {
    return false;
  }

  if (
    announcement.required_permissions.length > 0 &&
    !announcement.required_permissions.some((perm) => hasPermission(perm))
  ) {
    return false;
  }

  return true;
}

export function getNextAutoPopupAnnouncement(
  announcements: SystemAnnouncement[],
  readIds: string[],
  user: Pick<Profile, 'role' | 'created_at'> | null | undefined,
  hasPermission: (perm: string) => boolean,
  now: Date = new Date()
): SystemAnnouncement | null {
  if (!user) return null;
  const readSet = new Set(readIds);
  const userCreatedMs = user.created_at ? new Date(user.created_at).getTime() : NaN;

  const eligible = announcements.filter((item) => {
    if (item.display_mode !== 'POPUP_ONCE') return false;
    if (readSet.has(item.id)) return false;
    if (!isAnnouncementVisibleForUser(item, user, hasPermission, now)) return false;

    // Usuários novos não recebem pop-ups antigos publicados >24h antes do cadastro
    if (!Number.isNaN(userCreatedMs)) {
      const refDateStr = item.published_at || item.created_at;
      const itemMs = new Date(refDateStr).getTime();
      if (!Number.isNaN(itemMs) && itemMs < userCreatedMs - NEW_USER_GRACE_WINDOW_MS) {
        return false;
      }
    }

    return true;
  });

  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    const aMs = new Date(a.published_at || a.created_at).getTime();
    const bMs = new Date(b.published_at || b.created_at).getTime();
    return bMs - aMs;
  });

  return eligible[0];
}

function readCachedAnnouncements(): SystemAnnouncement[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(ANNOUNCEMENTS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(normalizeAnnouncementRow) : [];
  } catch {
    return [];
  }
}

function writeCachedAnnouncements(items: SystemAnnouncement[]): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(ANNOUNCEMENTS_CACHE_KEY, JSON.stringify(items));
  } catch {
    // Ignorar falha de cache
  }
}

export function getCachedUserReadIds(userId?: string | null): string[] {
  if (!userId || typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${READS_CACHE_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function writeCachedUserReadIds(userId: string, readIds: string[]): void {
  if (!userId || typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${READS_CACHE_PREFIX}${userId}`, JSON.stringify(Array.from(new Set(readIds))));
  } catch {
    // Ignorar falha de cache
  }
}

export async function fetchPublishedAnnouncements(): Promise<SystemAnnouncement[]> {
  try {
    const { data, error } = await supabase
      .from('system_announcements')
      .select('*')
      .eq('is_published', true)
      .order('published_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(40);

    if (error) {
      return readCachedAnnouncements();
    }

    const normalized = (data || []).map(normalizeAnnouncementRow);
    writeCachedAnnouncements(normalized);
    return normalized;
  } catch {
    return readCachedAnnouncements();
  }
}

export async function fetchUserReadAnnouncementIds(userId?: string | null): Promise<string[]> {
  if (!userId) return [];
  const localCached = getCachedUserReadIds(userId);
  try {
    const { data, error } = await supabase
      .from('user_announcement_reads')
      .select('announcement_id')
      .eq('user_id', userId);

    if (error) {
      return localCached;
    }

    const remoteIds = (data || [])
      .map((r: any) => String(r?.announcement_id || ''))
      .filter(Boolean);
    const merged = Array.from(new Set([...localCached, ...remoteIds]));
    writeCachedUserReadIds(userId, merged);
    return merged;
  } catch {
    return localCached;
  }
}

export async function markAnnouncementAsRead(userId: string, announcementId: string): Promise<string[]> {
  const current = getCachedUserReadIds(userId);
  const next = Array.from(new Set([...current, announcementId]));
  writeCachedUserReadIds(userId, next);

  try {
    await supabase
      .from('user_announcement_reads')
      .upsert(
        {
          user_id: userId,
          announcement_id: announcementId,
          read_at: new Date().toISOString()
        },
        { onConflict: 'user_id,announcement_id' }
      );
  } catch {
    // Cache local já preserva estado offline
  }

  return next;
}

export async function markAllAnnouncementsAsRead(
  userId: string,
  announcementIds: string[]
): Promise<string[]> {
  const cleanIds = Array.from(new Set(announcementIds.filter(Boolean)));
  const current = getCachedUserReadIds(userId);
  const next = Array.from(new Set([...current, ...cleanIds]));
  writeCachedUserReadIds(userId, next);

  if (cleanIds.length === 0) return next;

  try {
    const nowIso = new Date().toISOString();
    await supabase.from('user_announcement_reads').upsert(
      cleanIds.map((announcementId) => ({
        user_id: userId,
        announcement_id: announcementId,
        read_at: nowIso
      })),
      { onConflict: 'user_id,announcement_id' }
    );
  } catch {
    // Cache local já preserva estado offline
  }

  return next;
}

export async function fetchAllAnnouncementsForSuperAdmin(): Promise<{
  items: SystemAnnouncement[];
  readCounts: Record<string, number>;
}> {
  const { data, error } = await supabase
    .from('system_announcements')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    throw error;
  }

  const items = (data || []).map(normalizeAnnouncementRow);
  const readCounts: Record<string, number> = {};

  if (items.length > 0) {
    const { data: readsData } = await supabase
      .from('user_announcement_reads')
      .select('announcement_id');
    for (const row of readsData || []) {
      const aid = String((row as any)?.announcement_id || '');
      if (aid) {
        readCounts[aid] = (readCounts[aid] || 0) + 1;
      }
    }
  }

  return { items, readCounts };
}

export interface SaveAnnouncementInput {
  id?: string;
  title: string;
  summary: string;
  bullets: string[];
  category: AnnouncementCategory;
  display_mode: AnnouncementDisplayMode;
  target_roles: UserRole[];
  required_permissions: string[];
  image_url?: string | null;
  tutorial_id?: string | null;
  action_url?: string | null;
  action_label?: string | null;
  version_tag?: string | null;
  is_published: boolean;
  published_at?: string | null;
  expires_at?: string | null;
  created_by?: string | null;
}

export async function saveAnnouncement(input: SaveAnnouncementInput): Promise<SystemAnnouncement> {
  const nowIso = new Date().toISOString();
  const payload: Record<string, any> = {
    title: input.title.trim(),
    summary: input.summary.trim(),
    bullets: input.bullets.map((b) => b.trim()).filter(Boolean),
    category: input.category,
    display_mode: input.display_mode,
    target_roles: input.target_roles,
    required_permissions: input.required_permissions,
    image_url: sanitizeSafeUrl(input.image_url),
    tutorial_id: input.tutorial_id?.trim() || null,
    action_url: sanitizeSafeUrl(input.action_url),
    action_label: input.action_label?.trim() || null,
    version_tag: input.version_tag?.trim() || null,
    is_published: Boolean(input.is_published),
    published_at: input.is_published ? input.published_at || nowIso : null,
    expires_at: input.expires_at?.trim() || null,
    updated_at: nowIso
  };

  let res;
  if (input.id) {
    res = await supabase
      .from('system_announcements')
      .update(payload)
      .eq('id', input.id)
      .select('*')
      .single();
  } else {
    if (input.created_by) {
      payload.created_by = input.created_by;
    }
    res = await supabase
      .from('system_announcements')
      .insert(payload)
      .select('*')
      .single();
  }

  if (res.error) {
    throw res.error;
  }

  const saved = normalizeAnnouncementRow(res.data);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ANNOUNCEMENTS_UPDATED_EVENT));
  }
  return saved;
}

export async function deleteAnnouncement(id: string): Promise<void> {
  const { error } = await supabase.from('system_announcements').delete().eq('id', id);
  if (error) {
    throw error;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ANNOUNCEMENTS_UPDATED_EVENT));
  }
}

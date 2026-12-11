import {
  KanbanCardLayoutConfig,
  normalizeKanbanCardLayout
} from './kanban-card-layout';

export type SidebarMode = 'EXPANDED' | 'COMPACT' | 'HIDDEN';

export type ShortcutActionId =
  | 'global_save'
  | 'toggle_sidebar'
  | 'new_order_add_item'
  | 'kanban_status_next'
  | 'kanban_status_prev'
  | 'kanban_status_focus'
  | 'kanban_verdict_next'
  | 'kanban_verdict_prev';

export interface ShortcutDefinition {
  id: ShortcutActionId;
  category: 'Geral' | 'Nova OS' | 'Bancada Técnica';
  label: string;
  description: string;
}

export const DEFAULT_KEYBOARD_SHORTCUTS: Record<ShortcutActionId, string> = {
  global_save: 'Ctrl+Enter',
  toggle_sidebar: 'Ctrl+B',
  new_order_add_item: 'Ctrl+I',
  kanban_status_next: 'Alt+ArrowRight',
  kanban_status_prev: 'Alt+ArrowLeft',
  kanban_status_focus: 'Alt+S',
  kanban_verdict_next: 'Alt+ArrowDown',
  kanban_verdict_prev: 'Alt+ArrowUp'
};

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  {
    id: 'global_save',
    category: 'Geral',
    label: 'Salvar / Finalizar / Emitir',
    description: 'Aciona o botão principal de salvar, finalizar baixa ou emitir OS na tela/janela aberta.'
  },
  {
    id: 'toggle_sidebar',
    category: 'Geral',
    label: 'Alternar Menu Lateral',
    description: 'Alterna o menu esquerdo entre Expandido, Ícones (Compacto) e Oculto (Largura Total).'
  },
  {
    id: 'new_order_add_item',
    category: 'Nova OS',
    label: 'Adicionar Novo Item na OS',
    description: 'Inclui mais um equipamento/cartucho ao abrir uma nova Ordem de Serviço.'
  },
  {
    id: 'kanban_status_next',
    category: 'Bancada Técnica',
    label: 'Avançar Situação da OS',
    description: 'Move a situação selecionada no modal da bancada para a próxima etapa do Kanban.'
  },
  {
    id: 'kanban_status_prev',
    category: 'Bancada Técnica',
    label: 'Voltar Situação da OS',
    description: 'Retorna a situação selecionada no modal da bancada para a etapa anterior.'
  },
  {
    id: 'kanban_status_focus',
    category: 'Bancada Técnica',
    label: 'Focar Seletor de Situação da OS',
    description: 'Leva o cursor diretamente ao campo de Situação / Etapa da OS na bancada.'
  },
  {
    id: 'kanban_verdict_next',
    category: 'Bancada Técnica',
    label: 'Próximo Parecer Técnico',
    description: 'Seleciona o próximo parecer técnico da lista na bancada.'
  },
  {
    id: 'kanban_verdict_prev',
    category: 'Bancada Técnica',
    label: 'Parecer Técnico Anterior',
    description: 'Seleciona o parecer técnico anterior da lista na bancada.'
  }
];

export interface TableColumnConfig {
  order: string[];
  hidden: string[];
}

export type DashboardWidgetId =
  | 'kpi_financial_extras'
  | 'payment_and_cash'
  | 'sla_and_lead_time'
  | 'tech_productivity'
  | 'commercial_intelligence'
  | 'warranty_returns';

export interface DashboardWidgetsConfig {
  hidden: DashboardWidgetId[];
  monthlyRevenueGoal?: number;
}

export const DASHBOARD_WIDGET_DEFINITIONS: Array<{
  id: DashboardWidgetId;
  label: string;
  description: string;
}> = [
  {
    id: 'kpi_financial_extras',
    label: 'Ticket Médio, Descontos & Meta Mensal',
    description: 'Indicadores financeiros complementares e projeção de meta do mês.'
  },
  {
    id: 'payment_and_cash',
    label: 'Formas de Pagamento & Status do Caixa',
    description: 'Distribuição por Pix/Cartão/Dinheiro e situação ao vivo do caixa.'
  },
  {
    id: 'sla_and_lead_time',
    label: 'SLA de Prazo, Tempo Médio & Aproveitamento',
    description: 'OS com prazo vencido/hoje, lead time bancada/retirada e taxa de pareceres.'
  },
  {
    id: 'tech_productivity',
    label: 'Produtividade por Técnico',
    description: 'Itens concluídos no período comparados com a fila atual na bancada.'
  },
  {
    id: 'commercial_intelligence',
    label: 'Comercial: Retenção & Top 5',
    description: 'Clientes novos vs. recorrentes, top 5 modelos e top 5 serviços.'
  },
  {
    id: 'warranty_returns',
    label: 'Radar de Retornos / Garantia (30d)',
    description: 'Alertas de itens com o mesmo número de série e modelo retornando em até 30 dias.'
  }
];

const VALID_DASHBOARD_WIDGET_IDS = new Set<DashboardWidgetId>(
  DASHBOARD_WIDGET_DEFINITIONS.map(d => d.id)
);

export interface UserUiPreferences {
  sidebarMode: SidebarMode;
  shortcuts: Record<ShortcutActionId, string>;
  tableColumns: {
    entradas?: TableColumnConfig;
    dashboard?: TableColumnConfig;
  };
  dashboardWidgets?: DashboardWidgetsConfig;
  kanbanCardLayout?: KanbanCardLayoutConfig;
}

export const DEFAULT_USER_UI_PREFS: UserUiPreferences = {
  sidebarMode: 'EXPANDED',
  shortcuts: { ...DEFAULT_KEYBOARD_SHORTCUTS },
  tableColumns: {}
};

const MODIFIER_KEYS = new Set(['Control', 'Ctrl', 'Shift', 'Alt', 'Meta', 'OS', 'Super']);
const SPECIAL_KEY_MAP: Record<string, string> = {
  enter: 'Enter',
  return: 'Enter',
  escape: 'Escape',
  esc: 'Escape',
  tab: 'Tab',
  space: 'Space',
  ' ': 'Space',
  arrowup: 'ArrowUp',
  up: 'ArrowUp',
  arrowdown: 'ArrowDown',
  down: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  left: 'ArrowLeft',
  arrowright: 'ArrowRight',
  right: 'ArrowRight',
  backspace: 'Backspace',
  delete: 'Delete',
  insert: 'Insert',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown'
};

function canonicalizePrimaryKey(rawKey: string, code?: string): string {
  if (code) {
    const letterMatch = /^Key([A-Z])$/.exec(code);
    if (letterMatch) return letterMatch[1];
    const digitMatch = /^(?:Digit|Numpad)([0-9])$/.exec(code);
    if (digitMatch) return digitMatch[1];
    if (code === 'Space') return 'Space';
    if (code === 'Enter' || code === 'NumpadEnter') return 'Enter';
  }

  const trimmed = (rawKey || '').trim();
  if (!trimmed || MODIFIER_KEYS.has(trimmed)) return '';
  const lower = trimmed.toLowerCase();
  if (SPECIAL_KEY_MAP[lower]) return SPECIAL_KEY_MAP[lower];
  if (/^f([1-9]|1[0-2])$/.test(lower)) return lower.toUpperCase();
  if (trimmed.length === 1) return trimmed.toUpperCase();
  return trimmed;
}

export function normalizeShortcutCombo(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const parts = raw
    .split('+')
    .map(p => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';

  let hasCtrl = false;
  let hasAlt = false;
  let hasShift = false;
  let primary = '';

  for (const part of parts) {
    const low = part.toLowerCase();
    if (low === 'ctrl' || low === 'control' || low === 'cmd' || low === 'meta' || low === 'command') {
      hasCtrl = true;
    } else if (low === 'alt' || low === 'option') {
      hasAlt = true;
    } else if (low === 'shift') {
      hasShift = true;
    } else {
      primary = canonicalizePrimaryKey(part);
    }
  }

  if (!primary) return '';

  // Require at least a modifier OR a function key (F1-F12) so single letters don't block typing
  const isFunctionKey = /^F([1-9]|1[0-2])$/.test(primary);
  if (!hasCtrl && !hasAlt && !isFunctionKey) {
    return '';
  }

  const tokens: string[] = [];
  if (hasCtrl) tokens.push('Ctrl');
  if (hasAlt) tokens.push('Alt');
  if (hasShift) tokens.push('Shift');
  tokens.push(primary);
  return tokens.join('+');
}

export function eventToShortcutCombo(e: {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): string | null {
  if (!e || MODIFIER_KEYS.has(e.key)) return null;
  const primary = canonicalizePrimaryKey(e.key, e.code);
  if (!primary) return null;

  const isFunctionKey = /^F([1-9]|1[0-2])$/.test(primary);
  const hasCtrl = Boolean(e.ctrlKey || e.metaKey);
  const hasAlt = Boolean(e.altKey);
  const hasShift = Boolean(e.shiftKey);

  if (!hasCtrl && !hasAlt && !isFunctionKey) {
    return null;
  }

  const tokens: string[] = [];
  if (hasCtrl) tokens.push('Ctrl');
  if (hasAlt) tokens.push('Alt');
  if (hasShift) tokens.push('Shift');
  tokens.push(primary);
  return tokens.join('+');
}

export function matchesShortcutEvent(
  e: {
    key: string;
    code?: string;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
  },
  configuredCombo?: string | null
): boolean {
  const normalizedTarget = normalizeShortcutCombo(configuredCombo);
  if (!normalizedTarget) return false;
  const pressedCombo = eventToShortcutCombo(e);
  if (!pressedCombo) return false;
  return pressedCombo === normalizedTarget;
}

export function formatShortcutForDisplay(combo?: string | null): string {
  const normalized = normalizeShortcutCombo(combo) || '';
  if (!normalized) return 'Desativado';
  return normalized
    .replace(/\bArrowRight\b/g, '→')
    .replace(/\bArrowLeft\b/g, '←')
    .replace(/\bArrowUp\b/g, '↑')
    .replace(/\bArrowDown\b/g, '↓')
    .replace(/\bSpace\b/g, 'Espaço');
}

export function findShortcutConflict(
  shortcuts: Record<ShortcutActionId, string>,
  targetId: ShortcutActionId,
  candidateCombo: string
): ShortcutActionId | null {
  const normalized = normalizeShortcutCombo(candidateCombo);
  if (!normalized) return null;
  for (const def of SHORTCUT_DEFINITIONS) {
    if (def.id === targetId) continue;
    if (normalizeShortcutCombo(shortcuts[def.id]) === normalized) {
      return def.id;
    }
  }
  return null;
}

export function cycleSidebarMode(current: SidebarMode): SidebarMode {
  if (current === 'EXPANDED') return 'COMPACT';
  if (current === 'COMPACT') return 'HIDDEN';
  return 'EXPANDED';
}

export function normalizeTableColumnConfig(
  raw: unknown,
  allowedIds: string[],
  defaultHidden: string[] = []
): TableColumnConfig {
  const allowedSet = new Set(allowedIds);
  const defaultHiddenSet = new Set(defaultHidden.filter(id => allowedSet.has(id)));
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;

  const rawOrder = Array.isArray(obj?.order) ? obj!.order.map(String) : [];
  const savedOrderSet = new Set(rawOrder);
  const seen = new Set<string>();
  const order: string[] = [];

  for (const id of rawOrder) {
    if (allowedSet.has(id) && !seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  for (const id of allowedIds) {
    if (!seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }

  let hidden: string[];
  if (Array.isArray(obj?.hidden)) {
    const savedHidden = obj!.hidden.map(String).filter(id => allowedSet.has(id));
    // Colunas recém-introduzidas que ainda não existiam na preferência salva entram ocultas por padrão
    const newDefaultHidden = obj?.order
      ? allowedIds.filter(id => !savedOrderSet.has(id) && defaultHiddenSet.has(id))
      : [];
    hidden = Array.from(new Set([...savedHidden, ...newDefaultHidden]));
  } else {
    hidden = defaultHidden.filter(id => allowedSet.has(id));
  }

  return {
    order,
    hidden
  };
}

export function getOrderedVisibleColumnIds(
  allowedIds: string[],
  config?: TableColumnConfig,
  defaultHidden: string[] = []
): string[] {
  const normalized = normalizeTableColumnConfig(config, allowedIds, defaultHidden);
  const hiddenSet = new Set(normalized.hidden);
  return normalized.order.filter(id => !hiddenSet.has(id));
}

export function normalizeUserUiPreferences(raw?: unknown): UserUiPreferences {
  if (!raw || typeof raw !== 'object') {
    return {
      sidebarMode: 'EXPANDED',
      shortcuts: { ...DEFAULT_KEYBOARD_SHORTCUTS },
      tableColumns: {}
    };
  }
  const obj = raw as Record<string, unknown>;
  const rawMode = typeof obj.sidebarMode === 'string' ? obj.sidebarMode.toUpperCase() : 'EXPANDED';
  const sidebarMode: SidebarMode =
    rawMode === 'COMPACT' || rawMode === 'HIDDEN' ? (rawMode as SidebarMode) : 'EXPANDED';

  const shortcuts: Record<ShortcutActionId, string> = { ...DEFAULT_KEYBOARD_SHORTCUTS };
  const rawShortcuts = obj.shortcuts && typeof obj.shortcuts === 'object' ? (obj.shortcuts as Record<string, unknown>) : null;
  if (rawShortcuts) {
    for (const def of SHORTCUT_DEFINITIONS) {
      const val = rawShortcuts[def.id];
      if (val === '') {
        shortcuts[def.id] = '';
      } else if (typeof val === 'string') {
        const norm = normalizeShortcutCombo(val);
        if (norm) shortcuts[def.id] = norm;
      }
    }
  }

  const tableColumns: UserUiPreferences['tableColumns'] = {};
  const rawCols =
    obj.tableColumns && typeof obj.tableColumns === 'object'
      ? (obj.tableColumns as Record<string, unknown>)
      : null;

  if (rawCols?.entradas && typeof rawCols.entradas === 'object') {
    const e = rawCols.entradas as Record<string, unknown>;
    tableColumns.entradas = {
      order: Array.isArray(e.order) ? e.order.map(String) : [],
      hidden: Array.isArray(e.hidden) ? e.hidden.map(String) : []
    };
  }
  if (rawCols?.dashboard && typeof rawCols.dashboard === 'object') {
    const d = rawCols.dashboard as Record<string, unknown>;
    tableColumns.dashboard = {
      order: Array.isArray(d.order) ? d.order.map(String) : [],
      hidden: Array.isArray(d.hidden) ? d.hidden.map(String) : []
    };
  }

  let dashboardWidgets: DashboardWidgetsConfig | undefined;
  const rawDash =
    obj.dashboardWidgets && typeof obj.dashboardWidgets === 'object'
      ? (obj.dashboardWidgets as Record<string, unknown>)
      : null;
  if (rawDash) {
    const hidden = Array.isArray(rawDash.hidden)
      ? Array.from(
          new Set(
            rawDash.hidden
              .map(String)
              .filter((id): id is DashboardWidgetId =>
                VALID_DASHBOARD_WIDGET_IDS.has(id as DashboardWidgetId)
              )
          )
        )
      : [];
    const goalNum = Number(rawDash.monthlyRevenueGoal);
    const monthlyRevenueGoal =
      Number.isFinite(goalNum) && goalNum > 0 ? Math.round(goalNum * 100) / 100 : undefined;
    dashboardWidgets = {
      hidden,
      ...(monthlyRevenueGoal !== undefined ? { monthlyRevenueGoal } : {})
    };
  }

  let kanbanCardLayout: KanbanCardLayoutConfig | undefined;
  if (obj.kanbanCardLayout && typeof obj.kanbanCardLayout === 'object') {
    kanbanCardLayout = normalizeKanbanCardLayout(obj.kanbanCardLayout);
  }

  return {
    sidebarMode,
    shortcuts,
    tableColumns,
    ...(dashboardWidgets ? { dashboardWidgets } : {}),
    ...(kanbanCardLayout ? { kanbanCardLayout } : {})
  };
}

import { matchesDateRange, toLocalDateYMD } from '@/lib/utils';

export type ShortDatePreset = 'TODOS' | 'HOJE' | 'ONTEM' | '7_DIAS' | 'ESTE_MES';
export type ReportsDatePreset = 'TODOS' | 'HOJE' | 'ONTEM' | '7_DIAS' | '30_DIAS' | 'ESTE_MES' | 'MES_ANTERIOR';

export type DashboardStatusFilter = 'NAO_FINALIZADOS' | 'FINALIZADO' | 'ENTREGUE' | 'TODOS';
export type EntriesStatusFilter = 'ALL' | 'PROCESSING' | 'READY' | 'DELIVERED';
export type EntriesDateField = 'OPENED_AT' | 'CLOSED_AT';
export type ReportsOperationalStatusFilter =
  | ''
  | 'NAO_ENTREGUES'
  | 'ABERTA'
  | 'EM_ANDAMENTO'
  | 'AGUARDANDO_APROVACAO'
  | 'PRONTA'
  | 'ENTREGUE'
  | 'CANCELADA';
export type ReportsPaymentStatusFilter = '' | 'PAGO' | 'PAGO_PARCIAL' | 'PENDENTE' | 'ISENTO';

export type ScreenFilterKey = 'dashboard' | 'entradas' | 'relatorios';

export interface DashboardFilterDefaults {
  status?: DashboardStatusFilter;
  datePreset?: ShortDatePreset;
}

export interface EntriesFilterDefaults {
  status?: EntriesStatusFilter;
  datePreset?: ShortDatePreset;
  dateField?: EntriesDateField;
}

export interface ReportsFilterDefaults {
  datePreset?: ReportsDatePreset;
  operationalStatus?: ReportsOperationalStatusFilter;
  paymentStatus?: ReportsPaymentStatusFilter;
}

export interface ScreenFilterDefaults {
  dashboard?: DashboardFilterDefaults;
  entradas?: EntriesFilterDefaults;
  relatorios?: ReportsFilterDefaults;
}

export interface ResolvedScreenFilters {
  dashboard: Required<DashboardFilterDefaults>;
  entradas: Required<EntriesFilterDefaults>;
  relatorios: Required<ReportsFilterDefaults>;
}

export const DEFAULT_SCREEN_FILTERS: ResolvedScreenFilters = {
  dashboard: {
    status: 'NAO_FINALIZADOS',
    datePreset: 'TODOS'
  },
  entradas: {
    status: 'ALL',
    datePreset: 'TODOS',
    dateField: 'OPENED_AT'
  },
  relatorios: {
    datePreset: 'TODOS',
    operationalStatus: '',
    paymentStatus: ''
  }
};

export const SHORT_DATE_PRESET_OPTIONS: Array<{ value: ShortDatePreset; label: string }> = [
  { value: 'TODOS', label: 'Todo o Período' },
  { value: 'HOJE', label: 'Hoje' },
  { value: 'ONTEM', label: 'Ontem' },
  { value: '7_DIAS', label: 'Últimos 7 Dias' },
  { value: 'ESTE_MES', label: 'Este Mês' }
];

export const REPORTS_DATE_PRESET_OPTIONS: Array<{ value: ReportsDatePreset; label: string }> = [
  { value: 'TODOS', label: 'Todo o Período' },
  { value: 'HOJE', label: 'Hoje' },
  { value: 'ONTEM', label: 'Ontem' },
  { value: '7_DIAS', label: 'Últimos 7 Dias' },
  { value: '30_DIAS', label: 'Últimos 30 Dias' },
  { value: 'ESTE_MES', label: 'Este Mês' },
  { value: 'MES_ANTERIOR', label: 'Mês Anterior' }
];

export const DASHBOARD_STATUS_OPTIONS: Array<{ value: DashboardStatusFilter; label: string }> = [
  { value: 'NAO_FINALIZADOS', label: 'Na Bancada / Em Andamento' },
  { value: 'FINALIZADO', label: 'Prontos p/ Retirada' },
  { value: 'ENTREGUE', label: 'Entregues ao Cliente' },
  { value: 'TODOS', label: 'Todos os Itens' }
];

export const ENTRIES_STATUS_OPTIONS: Array<{ value: EntriesStatusFilter; label: string }> = [
  { value: 'ALL', label: 'Todas' },
  { value: 'PROCESSING', label: 'Em Andamento' },
  { value: 'READY', label: 'Prontas p/ Retirada' },
  { value: 'DELIVERED', label: 'Entregues' }
];

export const ENTRIES_DATE_FIELD_OPTIONS: Array<{ value: EntriesDateField; label: string }> = [
  { value: 'OPENED_AT', label: 'Data de Abertura' },
  { value: 'CLOSED_AT', label: 'Data de Encerramento' }
];

export const REPORTS_OPERATIONAL_STATUS_OPTIONS: Array<{ value: ReportsOperationalStatusFilter; label: string }> = [
  { value: '', label: 'Todos os Status' },
  { value: 'NAO_ENTREGUES', label: 'Em Aberto (Não Entregues)' },
  { value: 'ABERTA', label: 'Aberta' },
  { value: 'EM_ANDAMENTO', label: 'Em Andamento' },
  { value: 'AGUARDANDO_APROVACAO', label: 'Aguardando Aprovação' },
  { value: 'PRONTA', label: 'Pronta p/ Entrega' },
  { value: 'ENTREGUE', label: 'Entregue' },
  { value: 'CANCELADA', label: 'Cancelada' }
];

export const REPORTS_PAYMENT_STATUS_OPTIONS: Array<{ value: ReportsPaymentStatusFilter; label: string }> = [
  { value: '', label: 'Todos os Status' },
  { value: 'PAGO', label: 'Pago' },
  { value: 'PAGO_PARCIAL', label: 'Pago Parcial' },
  { value: 'PENDENTE', label: 'Pendente' },
  { value: 'ISENTO', label: 'Isento' }
];

const SHORT_DATE_SET = new Set<string>(SHORT_DATE_PRESET_OPTIONS.map(o => o.value));
const REPORTS_DATE_SET = new Set<string>(REPORTS_DATE_PRESET_OPTIONS.map(o => o.value));
const DASHBOARD_STATUS_SET = new Set<string>(DASHBOARD_STATUS_OPTIONS.map(o => o.value));
const ENTRIES_STATUS_SET = new Set<string>(ENTRIES_STATUS_OPTIONS.map(o => o.value));
const ENTRIES_DATE_FIELD_SET = new Set<string>(ENTRIES_DATE_FIELD_OPTIONS.map(o => o.value));
const REPORTS_OP_STATUS_SET = new Set<string>(REPORTS_OPERATIONAL_STATUS_OPTIONS.map(o => o.value));
const REPORTS_PAY_STATUS_SET = new Set<string>(REPORTS_PAYMENT_STATUS_OPTIONS.map(o => o.value));

export function normalizeScreenFilterDefaults(raw?: unknown): ScreenFilterDefaults {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const result: ScreenFilterDefaults = {};

  if (obj.dashboard && typeof obj.dashboard === 'object') {
    const d = obj.dashboard as Record<string, unknown>;
    const normalizedDash: DashboardFilterDefaults = {};
    if (typeof d.status === 'string' && DASHBOARD_STATUS_SET.has(d.status)) {
      normalizedDash.status = d.status as DashboardStatusFilter;
    }
    if (typeof d.datePreset === 'string' && SHORT_DATE_SET.has(d.datePreset)) {
      normalizedDash.datePreset = d.datePreset as ShortDatePreset;
    }
    if (Object.keys(normalizedDash).length > 0) {
      result.dashboard = normalizedDash;
    }
  }

  if (obj.entradas && typeof obj.entradas === 'object') {
    const e = obj.entradas as Record<string, unknown>;
    const normalizedEntries: EntriesFilterDefaults = {};
    if (typeof e.status === 'string' && ENTRIES_STATUS_SET.has(e.status)) {
      normalizedEntries.status = e.status as EntriesStatusFilter;
    }
    if (typeof e.datePreset === 'string' && SHORT_DATE_SET.has(e.datePreset)) {
      normalizedEntries.datePreset = e.datePreset as ShortDatePreset;
    }
    if (typeof e.dateField === 'string' && ENTRIES_DATE_FIELD_SET.has(e.dateField)) {
      normalizedEntries.dateField = e.dateField as EntriesDateField;
    }
    if (Object.keys(normalizedEntries).length > 0) {
      result.entradas = normalizedEntries;
    }
  }

  if (obj.relatorios && typeof obj.relatorios === 'object') {
    const r = obj.relatorios as Record<string, unknown>;
    const normalizedReports: ReportsFilterDefaults = {};
    if (typeof r.datePreset === 'string' && REPORTS_DATE_SET.has(r.datePreset)) {
      normalizedReports.datePreset = r.datePreset as ReportsDatePreset;
    }
    if (typeof r.operationalStatus === 'string' && REPORTS_OP_STATUS_SET.has(r.operationalStatus)) {
      normalizedReports.operationalStatus = r.operationalStatus as ReportsOperationalStatusFilter;
    }
    if (typeof r.paymentStatus === 'string' && REPORTS_PAY_STATUS_SET.has(r.paymentStatus)) {
      normalizedReports.paymentStatus = r.paymentStatus as ReportsPaymentStatusFilter;
    }
    if (Object.keys(normalizedReports).length > 0) {
      result.relatorios = normalizedReports;
    }
  }

  return result;
}

export function mergeScreenFilterDefaults(
  companyDefaults?: ScreenFilterDefaults | null,
  userDefaults?: ScreenFilterDefaults | null
): ResolvedScreenFilters {
  const company = normalizeScreenFilterDefaults(companyDefaults);
  const user = normalizeScreenFilterDefaults(userDefaults);

  return {
    dashboard: {
      ...DEFAULT_SCREEN_FILTERS.dashboard,
      ...(company.dashboard || {}),
      ...(user.dashboard || {})
    },
    entradas: {
      ...DEFAULT_SCREEN_FILTERS.entradas,
      ...(company.entradas || {}),
      ...(user.entradas || {})
    },
    relatorios: {
      ...DEFAULT_SCREEN_FILTERS.relatorios,
      ...(company.relatorios || {}),
      ...(user.relatorios || {})
    }
  };
}

export function computeDateRangeFromPreset(
  preset: ReportsDatePreset | 'CUSTOM',
  now: Date = new Date()
): { startDate: string; endDate: string } {
  const todayYmd = toLocalDateYMD(now);

  if (preset === 'TODOS' || preset === 'CUSTOM') {
    return { startDate: '', endDate: '' };
  }
  if (preset === 'HOJE') {
    return { startDate: todayYmd, endDate: todayYmd };
  }
  if (preset === 'ONTEM') {
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const d = toLocalDateYMD(yesterday);
    return { startDate: d, endDate: d };
  }
  if (preset === '7_DIAS') {
    const past7 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
    return { startDate: toLocalDateYMD(past7), endDate: todayYmd };
  }
  if (preset === '30_DIAS') {
    const past30 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30);
    return { startDate: toLocalDateYMD(past30), endDate: todayYmd };
  }
  if (preset === 'ESTE_MES') {
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return { startDate: toLocalDateYMD(firstDay), endDate: toLocalDateYMD(lastDay) };
  }
  if (preset === 'MES_ANTERIOR') {
    const firstDay = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastDay = new Date(now.getFullYear(), now.getMonth(), 0);
    return { startDate: toLocalDateYMD(firstDay), endDate: toLocalDateYMD(lastDay) };
  }

  return { startDate: '', endDate: '' };
}

export function matchesEntriesStatusFilter(
  orderStatus: string | undefined,
  filter: EntriesStatusFilter
): boolean {
  const normalized = (orderStatus || '').trim().toUpperCase();
  if (filter === 'READY') return normalized === 'PRONTA';
  if (filter === 'DELIVERED') return normalized === 'ENTREGUE';
  if (filter === 'PROCESSING') {
    return normalized !== 'PRONTA' && normalized !== 'ENTREGUE' && normalized !== 'CANCELADA';
  }
  return true;
}

export interface OrderDateCandidate {
  status?: string;
  opened_at?: string;
  created_at?: string;
  closed_at?: string;
  delivered_at?: string;
  delivery_info?: {
    delivered_at?: string;
  };
}

export function getOrderClosingDate(order: OrderDateCandidate): string | undefined {
  const normalizedStatus = (order.status || '').trim().toUpperCase();
  if (normalizedStatus === 'ENTREGUE') {
    return order.delivery_info?.delivered_at || order.delivered_at || order.closed_at || undefined;
  }
  if (normalizedStatus === 'CANCELADA') {
    return order.closed_at || undefined;
  }
  return undefined;
}

export function matchesEntriesDateFilter(
  order: OrderDateCandidate,
  dateField: EntriesDateField,
  startDate: string,
  endDate: string
): boolean {
  if (dateField === 'CLOSED_AT') {
    const closingDate = getOrderClosingDate(order);
    if (!closingDate) return false;
    return matchesDateRange(closingDate, startDate, endDate);
  }
  return matchesDateRange(order.opened_at || order.created_at, startDate, endDate);
}

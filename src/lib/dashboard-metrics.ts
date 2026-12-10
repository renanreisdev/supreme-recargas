import { getPendingPickupOrders, PendingPickupOrderItem } from '@/lib/pickup-reminders';
import { getOrderClosingDate, matchesEntriesDateFilter } from '@/lib/screen-filters';
import { shouldWaiveChargeForVerdict } from '@/lib/verdicts';
import { formatCurrency, toLocalDateYMD } from '@/lib/utils';
import type {
  CashRegisterSession,
  Customer,
  ItemCategory,
  KanbanColumnColor,
  Payment,
  PickupReminderConfig,
  Profile,
  ServiceOrder,
  ServiceOrderItem,
  WorkflowState
} from '@/types';

export interface DailyTrendPoint {
  ymd: string;
  label: string;
  weekdayLabel: string;
  openedCount: number;
  closedCount: number;
}

export interface StageDistributionItem {
  code: string;
  name: string;
  color: KanbanColumnColor;
  count: number;
  percent: number;
}

export interface TechnicianLoadItem {
  technicianId?: string;
  name: string;
  count: number;
  percent: number;
}

export interface WorkbenchBottleneckItem {
  item: ServiceOrderItem;
  daysWaiting: number;
  stageLabel: string;
}

export interface MetricDelta {
  current: number;
  previous: number;
  diff: number;
  percent: number | null;
  direction: 'UP' | 'DOWN' | 'FLAT';
}

export interface PaymentMethodBreakdownItem {
  method: string;
  label: string;
  total: number;
  count: number;
  percent: number;
}

export interface CashRegisterLiveSummary {
  enabled: boolean;
  externalPaymentMode: boolean;
  openCount: number;
  primaryOpen: {
    id: string;
    openedByName: string;
    openedAt: string;
    hoursOpen: number;
    currentBalance: number;
    movementsCount: number;
  } | null;
}

export interface MonthlyGoalSummary {
  currentMonthRevenue: number;
  monthlyGoal: number;
  progressPercent: number;
  remainingToGoal: number;
  projectedMonthRevenue: number;
  dayOfMonth: number;
  daysInMonth: number;
  onTrack: boolean;
}

export interface SlaOrderAlertItem {
  order: ServiceOrder;
  expectedAt: string;
  overdueDays: number;
  dueToday: boolean;
}

export interface SlaSummary {
  overdueCount: number;
  dueTodayCount: number;
  overdueOrders: SlaOrderAlertItem[];
  dueTodayOrders: SlaOrderAlertItem[];
}

export interface LeadTimeSummary {
  avgBenchHours: number | null;
  benchSampleCount: number;
  avgPickupHours: number | null;
  pickupSampleCount: number;
  avgTotalHours: number | null;
  totalSampleCount: number;
}

export interface TechnicianProductivityItem {
  technicianId?: string;
  name: string;
  activeCount: number;
  completedInPeriod: number;
  revenueInPeriod: number;
}

export interface VerdictSummary {
  totalEvaluated: number;
  successCount: number;
  condemnedCount: number;
  successRatePercent: number;
  condemnedRatePercent: number;
  topCondemnedReasons: Array<{ reason: string; count: number }>;
}

export interface CustomerRetentionSummary {
  totalActiveCustomers: number;
  newCustomersCount: number;
  returningCustomersCount: number;
  returningRatePercent: number;
}

export interface TopRankingItem {
  name: string;
  count: number;
  revenue: number;
  percent: number;
}

export interface WarrantyReturnAlertItem {
  order: ServiceOrder;
  item: ServiceOrderItem;
  previousOrderNumber: string;
  daysSincePrevious: number;
  matchReason: 'SERIAL' | 'CLIENTE_MODELO';
}

export interface WarrantyReturnsSummary {
  totalReturnsInPeriod: number;
  items: WarrantyReturnAlertItem[];
}

export interface DashboardExecutiveMetrics {
  comparisonLabel: string | null;
  openedDelta: MetricDelta | null;
  closedDelta: MetricDelta | null;
  revenueDelta: MetricDelta | null;
  averageTicket: number;
  avgTicketDelta: MetricDelta | null;
  totalDiscountInPeriod: number;
  discountPercentOfGross: number;
  discountedOrdersCount: number;
  paymentMethodBreakdown: PaymentMethodBreakdownItem[];
  cashRegisterStatus: CashRegisterLiveSummary;
  monthlyGoal: MonthlyGoalSummary;
  slaAlerts: SlaSummary;
  leadTime: LeadTimeSummary;
  technicianProductivity: TechnicianProductivityItem[];
  verdictSummary: VerdictSummary;
  customerRetention: CustomerRetentionSummary;
  topModels: TopRankingItem[];
  topServices: TopRankingItem[];
  warrantyReturns: WarrantyReturnsSummary;
}

export interface DashboardMetrics {
  openedInPeriod: number;
  closedInPeriod: number;
  activeWorkbenchCount: number;
  readyForPickupCount: number;
  overduePickupCount: number;
  revenueClosedInPeriod: number;
  paidClosedInPeriod: number;
  totalPendingReceivable: number;
  dailyTrend: DailyTrendPoint[];
  stageDistribution: StageDistributionItem[];
  technicianLoad: TechnicianLoadItem[];
  oldestWorkbenchItems: WorkbenchBottleneckItem[];
  topPendingPickups: PendingPickupOrderItem[];
  executive: DashboardExecutiveMetrics;
}

export interface ComputeDashboardMetricsInput {
  orders: ServiceOrder[];
  items: ServiceOrderItem[];
  workflowStates: WorkflowState[];
  pickupConfig?: Partial<PickupReminderConfig> | null;
  startDate: string;
  endDate: string;
  isItemCompleted: (status?: string) => boolean;
  isItemCancelled: (status?: string) => boolean;
  now?: Date;
  payments?: Payment[];
  cashRegisters?: CashRegisterSession[];
  customers?: Customer[];
  categories?: ItemCategory[];
  monthlyRevenueGoal?: number;
  externalPaymentMode?: boolean;
  cashRegisterPolicy?: 'AUTO_OPEN' | 'REQUIRE_OPEN' | 'OPTIONAL' | 'DISABLED';
}

const WEEKDAY_SHORT_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  PIX: 'Pix',
  CARTAO_CREDITO: 'Cartão Crédito',
  CARTAO_DEBITO: 'Cartão Débito',
  CREDITO: 'Cartão Crédito',
  DEBITO: 'Cartão Débito',
  DINHEIRO: 'Dinheiro',
  A_PRAZO: 'A Prazo / Fiado',
  TRANSFERENCIA: 'Transferência',
  BOLETO: 'Boleto',
  ISENTO: 'Isento / Cortesia',
  OUTROS: 'Outros'
};

const GENERIC_SERIAL_PLACEHOLDERS = new Set([
  'S/N',
  'SN',
  'N/A',
  'NA',
  'SEM SERIE',
  'SEM SÉRIE',
  '000',
  '0000'
]);

const CONDEMNED_VERDICT_REGEX =
  /cid|queimad|sem reparo|condenad|invi[aá]vel|recusad|reprovad|irrecuper/i;

export function canUserViewDashboardFinancials(
  user: Pick<Profile, 'role'> | null | undefined,
  hasPermission: (perm: string) => boolean
): boolean {
  if (!user) return false;
  if (user.role === 'SUPER_ADMIN' || user.role === 'ADMINISTRADOR') {
    return true;
  }
  return hasPermission('view_financial_reports');
}

export function formatDurationCompact(hours: number | null): string {
  if (hours === null || !Number.isFinite(hours) || hours < 0) return '—';
  const totalMinutes = Math.round(hours * 60);
  if (totalMinutes < 60) {
    return `${Math.max(1, totalMinutes)}min`;
  }
  if (hours < 24) {
    const wholeHours = Math.floor(hours);
    const remMinutes = Math.round((hours - wholeHours) * 60);
    return remMinutes > 0 && remMinutes < 60 ? `${wholeHours}h ${remMinutes}m` : `${Math.round(hours)}h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = Math.round(hours % 24);
  return remHours > 0 && remHours < 24 ? `${days}d ${remHours}h` : `${days}d`;
}

function parseYmdToLocalDate(ymd: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((ymd || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const dt = new Date(year, month, day);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function diffYmdDays(earlierYmd: string, laterYmd: string): number {
  const d1 = parseYmdToLocalDate(earlierYmd);
  const d2 = parseYmdToLocalDate(laterYmd);
  if (!d1 || !d2) return 0;
  return Math.round((d2.getTime() - d1.getTime()) / 86400000);
}

function addDaysYmd(ymd: string, deltaDays: number): string {
  const d = parseYmdToLocalDate(ymd);
  if (!d) return '';
  d.setDate(d.getDate() + deltaDays);
  return toLocalDateYMD(d);
}

function buildMetricDelta(current: number, previous: number): MetricDelta {
  const diff = current - previous;
  const percent =
    previous > 0
      ? Math.round(((current - previous) / previous) * 100)
      : current === 0
        ? 0
        : null;
  const direction: 'UP' | 'DOWN' | 'FLAT' =
    Math.abs(diff) < 0.005 ? 'FLAT' : diff > 0 ? 'UP' : 'DOWN';
  return { current, previous, diff, percent, direction };
}

function matchesIsoDateRange(iso: string | undefined | null, startDate: string, endDate: string): boolean {
  const ymd = toLocalDateYMD(iso ?? undefined);
  if (!ymd) return false;
  if (startDate && ymd < startDate) return false;
  if (endDate && ymd > endDate) return false;
  return true;
}

export function computeDashboardMetrics({
  orders,
  items,
  workflowStates,
  pickupConfig,
  startDate,
  endDate,
  isItemCompleted,
  isItemCancelled,
  now = new Date(),
  payments = [],
  cashRegisters = [],
  categories = [],
  monthlyRevenueGoal = 0,
  externalPaymentMode = false,
  cashRegisterPolicy = 'AUTO_OPEN'
}: ComputeDashboardMetricsInput): DashboardMetrics {
  const nonCancelledOrders = orders.filter(
    (o) => (o.status || '').trim().toUpperCase() !== 'CANCELADA'
  );

  const openedOrdersInPeriod = nonCancelledOrders.filter((o) =>
    matchesEntriesDateFilter(o, 'OPENED_AT', startDate, endDate)
  );

  const closedOrdersInPeriod = orders.filter(
    (o) =>
      (o.status || '').trim().toUpperCase() === 'ENTREGUE' &&
      matchesEntriesDateFilter(o, 'CLOSED_AT', startDate, endDate)
  );

  const revenueClosedInPeriod = closedOrdersInPeriod.reduce(
    (acc, o) => acc + (Number(o.total_amount) || 0),
    0
  );
  const paidClosedInPeriod = closedOrdersInPeriod.reduce(
    (acc, o) => acc + (Number(o.paid_amount) || 0),
    0
  );
  const totalPendingReceivable = nonCancelledOrders.reduce((acc, o) => {
    const remaining =
      o.remaining_amount !== undefined && o.remaining_amount !== null
        ? Number(o.remaining_amount)
        : (Number(o.total_amount) || 0) - (Number(o.paid_amount) || 0);
    return acc + Math.max(0, Number.isFinite(remaining) ? remaining : 0);
  }, 0);

  // Snapshot vivo da bancada e retiradas (independente do período selecionado)
  const activeItems = items.filter(
    (it) => !isItemCompleted(it.status) && !isItemCancelled(it.status)
  );

  const pendingPickups = getPendingPickupOrders(orders, pickupConfig, now);
  const overduePickupCount = pendingPickups.filter(
    (p) => p.evaluation.stage === 'ALERT' || p.evaluation.stage === 'CRITICAL'
  ).length;

  // Tendência dos últimos 7 dias (Abertas × Encerradas)
  const openedByDay = new Map<string, number>();
  for (const o of nonCancelledOrders) {
    const ymd = toLocalDateYMD(o.opened_at || o.created_at);
    if (ymd) openedByDay.set(ymd, (openedByDay.get(ymd) || 0) + 1);
  }

  const closedByDay = new Map<string, number>();
  for (const o of orders) {
    if ((o.status || '').trim().toUpperCase() !== 'ENTREGUE') continue;
    const closingIso = getOrderClosingDate(o);
    const ymd = toLocalDateYMD(closingIso);
    if (ymd) closedByDay.set(ymd, (closedByDay.get(ymd) || 0) + 1);
  }

  const dailyTrend: DailyTrendPoint[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const dayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const ymd = toLocalDateYMD(dayDate);
    const dd = String(dayDate.getDate()).padStart(2, '0');
    const mm = String(dayDate.getMonth() + 1).padStart(2, '0');
    dailyTrend.push({
      ymd,
      label: `${dd}/${mm}`,
      weekdayLabel: WEEKDAY_SHORT_PT[dayDate.getDay()] || '',
      openedCount: openedByDay.get(ymd) || 0,
      closedCount: closedByDay.get(ymd) || 0
    });
  }

  // Distribuição por etapa ativa do Kanban
  const sortedStates = [...workflowStates].sort((a, b) => a.sort_order - b.sort_order);
  const stageNameMap = new Map<string, WorkflowState>();
  for (const st of sortedStates) {
    stageNameMap.set(st.code, st);
  }

  const stageCounts = new Map<string, number>();
  for (const it of activeItems) {
    const code = (it.status || '').trim() || 'OUTRAS';
    stageCounts.set(code, (stageCounts.get(code) || 0) + 1);
  }

  const activeTotal = activeItems.length;
  const stageDistribution: StageDistributionItem[] = [];
  const consumedCodes = new Set<string>();

  for (const st of sortedStates) {
    const isEndStage =
      st.is_final ||
      st.stage_type === 'CONCLUIDO' ||
      st.stage_type === 'CANCELADO';
    const count = stageCounts.get(st.code) || 0;
    if (isEndStage && count === 0) continue;

    consumedCodes.add(st.code);
    stageDistribution.push({
      code: st.code,
      name: st.name,
      color: st.color || 'slate',
      count,
      percent: activeTotal > 0 ? Math.round((count / activeTotal) * 100) : 0
    });
  }

  let otherStageCount = 0;
  for (const [code, count] of stageCounts.entries()) {
    if (!consumedCodes.has(code)) {
      otherStageCount += count;
    }
  }
  if (otherStageCount > 0) {
    stageDistribution.push({
      code: 'OUTRAS',
      name: 'Outras etapas',
      color: 'slate',
      count: otherStageCount,
      percent: activeTotal > 0 ? Math.round((otherStageCount / activeTotal) * 100) : 0
    });
  }

  // Carga atual por técnico
  const techCounts = new Map<string, { technicianId?: string; name: string; count: number }>();
  for (const it of activeItems) {
    const techId = (it.assigned_technician_id || '').trim() || undefined;
    const techName = (it.assigned_technician_name || '').trim() || 'Sem técnico atribuído';
    const key = techId || `NAME:${techName.toLowerCase()}`;
    const current = techCounts.get(key);
    if (current) {
      current.count += 1;
    } else {
      techCounts.set(key, { technicianId: techId, name: techName, count: 1 });
    }
  }
  const technicianLoad: TechnicianLoadItem[] = Array.from(techCounts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
    .map((entry) => ({
      technicianId: entry.technicianId,
      name: entry.name,
      count: entry.count,
      percent: activeTotal > 0 ? Math.round((entry.count / activeTotal) * 100) : 0
    }));

  // Top 5 itens parados há mais tempo na bancada
  const nowMs = now.getTime();
  const oldestWorkbenchItems: WorkbenchBottleneckItem[] = [...activeItems]
    .map((item) => {
      const refIso = item.received_at || item.created_at;
      const refMs = new Date(refIso).getTime();
      const daysWaiting = Number.isFinite(refMs)
        ? Math.max(0, Math.floor((nowMs - refMs) / 86400000))
        : 0;
      const st = stageNameMap.get(item.status);
      return {
        item,
        daysWaiting,
        stageLabel: st?.name || item.status
      };
    })
    .sort((a, b) => {
      if (b.daysWaiting !== a.daysWaiting) return b.daysWaiting - a.daysWaiting;
      return (
        new Date(a.item.received_at || a.item.created_at).getTime() -
        new Date(b.item.received_at || b.item.created_at).getTime()
      );
    })
    .slice(0, 5);

  // ==========================================================================
  // EXECUTIVE ANALYTICS (Gated in UI by canViewFinancials)
  // ==========================================================================

  // 1. Deltas comparativos vs. período anterior equivalente
  const todayYmd = toLocalDateYMD(now);
  const averageTicket =
    closedOrdersInPeriod.length > 0 ? revenueClosedInPeriod / closedOrdersInPeriod.length : 0;

  let comparisonLabel: string | null = null;
  let openedDelta: MetricDelta | null = null;
  let closedDelta: MetricDelta | null = null;
  let revenueDelta: MetricDelta | null = null;
  let avgTicketDelta: MetricDelta | null = null;

  if (startDate || endDate) {
    const effStart = startDate || endDate || todayYmd;
    const effEnd = endDate || startDate || todayYmd;
    const spanDays = Math.max(1, diffYmdDays(effStart, effEnd) + 1);
    const prevEnd = addDaysYmd(effStart, -1);
    const prevStart = addDaysYmd(prevEnd, -(spanDays - 1));

    if (prevStart && prevEnd) {
      comparisonLabel =
        spanDays === 1
          ? `vs. dia anterior (${prevStart.split('-').reverse().slice(0, 2).join('/')})`
          : `vs. ${spanDays}d anteriores`;

      const prevOpened = nonCancelledOrders.filter((o) =>
        matchesEntriesDateFilter(o, 'OPENED_AT', prevStart, prevEnd)
      );
      const prevClosed = orders.filter(
        (o) =>
          (o.status || '').trim().toUpperCase() === 'ENTREGUE' &&
          matchesEntriesDateFilter(o, 'CLOSED_AT', prevStart, prevEnd)
      );
      const prevRevenue = prevClosed.reduce((acc, o) => acc + (Number(o.total_amount) || 0), 0);
      const prevAvgTicket = prevClosed.length > 0 ? prevRevenue / prevClosed.length : 0;

      openedDelta = buildMetricDelta(openedOrdersInPeriod.length, prevOpened.length);
      closedDelta = buildMetricDelta(closedOrdersInPeriod.length, prevClosed.length);
      revenueDelta = buildMetricDelta(revenueClosedInPeriod, prevRevenue);
      avgTicketDelta = buildMetricDelta(averageTicket, prevAvgTicket);
    }
  }

  // 2. Descontos concedidos no período
  let totalDiscountInPeriod = 0;
  let totalSubtotalInPeriod = 0;
  let discountedOrdersCount = 0;
  for (const o of closedOrdersInPeriod) {
    const disc = Math.max(0, Number(o.discount_amount) || 0);
    const sub = Math.max(0, Number(o.subtotal_amount) || Number(o.total_amount) || 0);
    totalDiscountInPeriod += disc;
    totalSubtotalInPeriod += sub;
    if (disc > 0) discountedOrdersCount += 1;
  }
  const grossBasis =
    totalSubtotalInPeriod > 0
      ? totalSubtotalInPeriod
      : revenueClosedInPeriod + totalDiscountInPeriod;
  const discountPercentOfGross =
    grossBasis > 0 ? Math.round((totalDiscountInPeriod / grossBasis) * 1000) / 10 : 0;

  // 3. Faturamento por forma de pagamento (deduplicando payments[] e order.payments[])
  const orderById = new Map<string, ServiceOrder>();
  for (const o of orders) {
    orderById.set(o.id, o);
  }
  const closedOrderIds = new Set(closedOrdersInPeriod.map((o) => o.id));
  const mergedPayments = new Map<string, Payment>();
  for (const p of payments) {
    if (p?.id) mergedPayments.set(p.id, p);
  }
  for (const o of orders) {
    for (const p of o.payments || []) {
      if (p?.id && !mergedPayments.has(p.id)) {
        mergedPayments.set(p.id, p);
      }
    }
  }

  const paymentMethodAgg = new Map<string, { total: number; count: number }>();
  for (const p of mergedPayments.values()) {
    const linkedOrder = orderById.get(p.service_order_id);
    if (linkedOrder && (linkedOrder.status || '').trim().toUpperCase() === 'CANCELADA') continue;

    // Quando filtro de período está ativo, alinha ao pagamento no período OU às OS encerradas no período
    const paidMatch = matchesIsoDateRange(p.paid_at, startDate, endDate);
    const closedMatch = closedOrderIds.has(p.service_order_id);
    if ((startDate || endDate) && !paidMatch && !closedMatch) continue;

    const methodKey = (p.payment_method || 'OUTROS').trim().toUpperCase() || 'OUTROS';
    const amt = Math.max(0, Number(p.amount) || 0);
    if (amt <= 0) continue;
    const prev = paymentMethodAgg.get(methodKey) || { total: 0, count: 0 };
    prev.total += amt;
    prev.count += 1;
    paymentMethodAgg.set(methodKey, prev);
  }

  const totalPaymentsAmount = Array.from(paymentMethodAgg.values()).reduce(
    (acc, v) => acc + v.total,
    0
  );
  const paymentMethodBreakdown: PaymentMethodBreakdownItem[] = Array.from(
    paymentMethodAgg.entries()
  )
    .sort((a, b) => b[1].total - a[1].total)
    .map(([method, agg]) => ({
      method,
      label: PAYMENT_METHOD_LABELS[method] || method,
      total: agg.total,
      count: agg.count,
      percent:
        totalPaymentsAmount > 0 ? Math.round((agg.total / totalPaymentsAmount) * 100) : 0
    }));

  // 4. Status ao vivo do caixa
  const cashEnabled = !externalPaymentMode && cashRegisterPolicy !== 'DISABLED';
  const openRegisters = cashEnabled
    ? cashRegisters.filter((r) => r.status === 'ABERTO')
    : [];
  const firstOpen = openRegisters[0] || null;
  let primaryOpenSummary: CashRegisterLiveSummary['primaryOpen'] = null;
  if (firstOpen) {
    const movements = firstOpen.movements || [];
    const hasAberturaMov = movements.some((m) => m.type === 'ABERTURA');
    let balance = hasAberturaMov ? 0 : Number(firstOpen.initial_amount) || 0;
    for (const m of movements) {
      const amt = Number(m.amount) || 0;
      if (m.type === 'SANGRIA') {
        balance -= amt;
      } else {
        balance += amt;
      }
    }
    const openedMs = new Date(firstOpen.opened_at).getTime();
    const hoursOpen = Number.isFinite(openedMs)
      ? Math.max(0, Math.round(((nowMs - openedMs) / 3600000) * 10) / 10)
      : 0;
    primaryOpenSummary = {
      id: firstOpen.id,
      openedByName: firstOpen.opened_by_name,
      openedAt: firstOpen.opened_at,
      hoursOpen,
      currentBalance: Math.max(0, balance),
      movementsCount: movements.length
    };
  }
  const cashRegisterStatus: CashRegisterLiveSummary = {
    enabled: cashEnabled,
    externalPaymentMode: Boolean(externalPaymentMode),
    openCount: openRegisters.length,
    primaryOpen: primaryOpenSummary
  };

  // 5. Meta mensal & projeção (sempre avaliado no mês corrente do calendário)
  const monthStartYmd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const dayOfMonth = Math.max(1, now.getDate());
  const currentMonthRevenue = orders
    .filter(
      (o) =>
        (o.status || '').trim().toUpperCase() === 'ENTREGUE' &&
        matchesEntriesDateFilter(o, 'CLOSED_AT', monthStartYmd, todayYmd)
    )
    .reduce((acc, o) => acc + (Number(o.total_amount) || 0), 0);
  const cleanGoal = Number.isFinite(monthlyRevenueGoal) && monthlyRevenueGoal > 0 ? monthlyRevenueGoal : 0;
  const projectedMonthRevenue = (currentMonthRevenue / dayOfMonth) * daysInMonth;
  const monthlyGoal: MonthlyGoalSummary = {
    currentMonthRevenue,
    monthlyGoal: cleanGoal,
    progressPercent: cleanGoal > 0 ? Math.min(999, Math.round((currentMonthRevenue / cleanGoal) * 100)) : 0,
    remainingToGoal: Math.max(0, cleanGoal - currentMonthRevenue),
    projectedMonthRevenue,
    dayOfMonth,
    daysInMonth,
    onTrack: cleanGoal > 0 ? projectedMonthRevenue >= cleanGoal : true
  };

  // 6. SLA: OS com prazo vencido ou vencendo hoje
  const overdueOrdersList: SlaOrderAlertItem[] = [];
  const dueTodayOrdersList: SlaOrderAlertItem[] = [];
  for (const o of orders) {
    const st = (o.status || '').trim().toUpperCase();
    if (st === 'ENTREGUE' || st === 'CANCELADA' || st === 'PRONTA') continue;
    if (!o.expected_at) continue;
    const expectedYmd = toLocalDateYMD(o.expected_at);
    if (!expectedYmd) continue;
    if (expectedYmd < todayYmd) {
      overdueOrdersList.push({
        order: o,
        expectedAt: o.expected_at,
        overdueDays: Math.max(1, diffYmdDays(expectedYmd, todayYmd)),
        dueToday: false
      });
    } else if (expectedYmd === todayYmd) {
      dueTodayOrdersList.push({
        order: o,
        expectedAt: o.expected_at,
        overdueDays: 0,
        dueToday: true
      });
    }
  }
  overdueOrdersList.sort((a, b) => b.overdueDays - a.overdueDays);
  dueTodayOrdersList.sort(
    (a, b) => new Date(a.expectedAt).getTime() - new Date(b.expectedAt).getTime()
  );

  // 7. Lead time médio (Bancada, Retirada, Total)
  const benchDurations: number[] = [];
  const pickupDurations: number[] = [];
  const totalDurations: number[] = [];

  for (const it of items) {
    if (!isItemCompleted(it.status) || !it.completed_at) continue;
    if (!matchesIsoDateRange(it.completed_at, startDate, endDate)) continue;
    const startMs = new Date(it.received_at || it.created_at).getTime();
    const endMs = new Date(it.completed_at).getTime();
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      const h = (endMs - startMs) / 3600000;
      if (h <= 8760) benchDurations.push(h);
    }
  }

  const itemsByOrderId = new Map<string, ServiceOrderItem[]>();
  for (const it of items) {
    const arr = itemsByOrderId.get(it.service_order_id) || [];
    arr.push(it);
    itemsByOrderId.set(it.service_order_id, arr);
  }

  for (const o of closedOrdersInPeriod) {
    const closingIso = getOrderClosingDate(o);
    const closingMs = closingIso ? new Date(closingIso).getTime() : NaN;
    const openedMs = new Date(o.opened_at || o.created_at).getTime();
    if (Number.isFinite(closingMs) && Number.isFinite(openedMs) && closingMs >= openedMs) {
      const h = (closingMs - openedMs) / 3600000;
      if (h <= 8760) totalDurations.push(h);
    }

    const orderItems = (o.items && o.items.length > 0 ? o.items : itemsByOrderId.get(o.id)) || [];
    const completedTimestamps = orderItems
      .map((it) => (it.completed_at ? new Date(it.completed_at).getTime() : NaN))
      .filter((ms) => Number.isFinite(ms));
    if (completedTimestamps.length > 0 && Number.isFinite(closingMs)) {
      const readyMs = Math.max(...completedTimestamps);
      if (closingMs >= readyMs) {
        const h = (closingMs - readyMs) / 3600000;
        if (h <= 8760) pickupDurations.push(h);
      }
    }
  }

  const avg = (arr: number[]): number | null =>
    arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

  const leadTime: LeadTimeSummary = {
    avgBenchHours: avg(benchDurations),
    benchSampleCount: benchDurations.length,
    avgPickupHours: avg(pickupDurations),
    pickupSampleCount: pickupDurations.length,
    avgTotalHours: avg(totalDurations),
    totalSampleCount: totalDurations.length
  };

  // 8. Produtividade por técnico (Concluídos no período × Fila ativa atual)
  const techProdMap = new Map<
    string,
    { technicianId?: string; name: string; activeCount: number; completedInPeriod: number; revenueInPeriod: number }
  >();
  const ensureTechBucket = (it: ServiceOrderItem) => {
    const techId = (it.assigned_technician_id || '').trim() || undefined;
    const name = (it.assigned_technician_name || '').trim() || 'Sem técnico atribuído';
    const key = techId || `NAME:${name.toLowerCase()}`;
    let entry = techProdMap.get(key);
    if (!entry) {
      entry = { technicianId: techId, name, activeCount: 0, completedInPeriod: 0, revenueInPeriod: 0 };
      techProdMap.set(key, entry);
    }
    return entry;
  };

  for (const it of activeItems) {
    ensureTechBucket(it).activeCount += 1;
  }
  for (const it of items) {
    if (!isItemCompleted(it.status) || isItemCancelled(it.status)) continue;
    const compIso = it.completed_at || it.updated_at;
    if (!matchesIsoDateRange(compIso, startDate, endDate)) continue;
    const bucket = ensureTechBucket(it);
    bucket.completedInPeriod += 1;
    bucket.revenueInPeriod += Math.max(0, Number(it.total_amount) || 0);
  }
  const technicianProductivity: TechnicianProductivityItem[] = Array.from(techProdMap.values())
    .sort((a, b) => {
      if (b.completedInPeriod !== a.completedInPeriod) {
        return b.completedInPeriod - a.completedInPeriod;
      }
      return b.activeCount - a.activeCount;
    })
    .slice(0, 8);

  // 9. Taxa de aproveitamento / pareceres técnicos
  const categoryMap = new Map<string, ItemCategory>();
  for (const c of categories) {
    categoryMap.set(c.id, c);
  }

  let totalEvaluated = 0;
  let condemnedCount = 0;
  const condemnedReasonCounts = new Map<string, number>();

  for (const it of items) {
    if (!isItemCompleted(it.status) || isItemCancelled(it.status)) continue;
    const compIso = it.completed_at || it.updated_at;
    if (!matchesIsoDateRange(compIso, startDate, endDate)) continue;
    const parentOrder = orderById.get(it.service_order_id);
    if (parentOrder && (parentOrder.status || '').trim().toUpperCase() === 'CANCELADA') continue;

    totalEvaluated += 1;
    const cat = categoryMap.get(it.category_id || it.model?.category_id || '');
    const isWaivedByCategory = shouldWaiveChargeForVerdict(cat?.technical_verdicts, it.result_code);
    const isCondemnedByName = CONDEMNED_VERDICT_REGEX.test(it.result_code || '');

    if (isWaivedByCategory || isCondemnedByName) {
      condemnedCount += 1;
      const reason = (it.result_code || 'Sem Reparo / Isento').trim();
      condemnedReasonCounts.set(reason, (condemnedReasonCounts.get(reason) || 0) + 1);
    }
  }
  const successCount = Math.max(0, totalEvaluated - condemnedCount);
  const verdictSummary: VerdictSummary = {
    totalEvaluated,
    successCount,
    condemnedCount,
    successRatePercent: totalEvaluated > 0 ? Math.round((successCount / totalEvaluated) * 100) : 0,
    condemnedRatePercent: totalEvaluated > 0 ? Math.round((condemnedCount / totalEvaluated) * 100) : 0,
    topCondemnedReasons: Array.from(condemnedReasonCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([reason, count]) => ({ reason, count }))
  };

  // 10. Clientes Novos vs. Recorrentes no período
  const earliestOrderYmdByCustomer = new Map<string, string>();
  const orderCountByCustomer = new Map<string, number>();
  for (const o of nonCancelledOrders) {
    if (!o.customer_id) continue;
    orderCountByCustomer.set(o.customer_id, (orderCountByCustomer.get(o.customer_id) || 0) + 1);
    const ymd = toLocalDateYMD(o.opened_at || o.created_at);
    if (!ymd) continue;
    const prevEarliest = earliestOrderYmdByCustomer.get(o.customer_id);
    if (!prevEarliest || ymd < prevEarliest) {
      earliestOrderYmdByCustomer.set(o.customer_id, ymd);
    }
  }

  const periodCustomerIds = new Set<string>();
  for (const o of openedOrdersInPeriod) {
    if (o.customer_id) periodCustomerIds.add(o.customer_id);
  }
  let newCustomersCount = 0;
  let returningCustomersCount = 0;
  for (const custId of periodCustomerIds) {
    const earliest = earliestOrderYmdByCustomer.get(custId);
    const isReturning = startDate
      ? Boolean(earliest && earliest < startDate)
      : (orderCountByCustomer.get(custId) || 0) >= 2;
    if (isReturning) {
      returningCustomersCount += 1;
    } else {
      newCustomersCount += 1;
    }
  }
  const totalActiveCustomers = periodCustomerIds.size;
  const customerRetention: CustomerRetentionSummary = {
    totalActiveCustomers,
    newCustomersCount,
    returningCustomersCount,
    returningRatePercent:
      totalActiveCustomers > 0
        ? Math.round((returningCustomersCount / totalActiveCustomers) * 100)
        : 0
  };

  // 11. Top 5 Modelos & Top 5 Serviços (itens das OS abertas no período)
  const openedOrderIds = new Set(openedOrdersInPeriod.map((o) => o.id));
  const periodItemsMap = new Map<string, ServiceOrderItem>();
  for (const o of openedOrdersInPeriod) {
    for (const it of o.items || []) {
      if (it?.id) periodItemsMap.set(it.id, it);
    }
  }
  for (const it of items) {
    if (openedOrderIds.has(it.service_order_id) && !periodItemsMap.has(it.id)) {
      periodItemsMap.set(it.id, it);
    }
  }

  const modelAgg = new Map<string, { count: number; revenue: number }>();
  const serviceAgg = new Map<string, { count: number; revenue: number }>();
  let totalPeriodItemCount = 0;
  let totalPeriodServiceCount = 0;

  for (const it of periodItemsMap.values()) {
    totalPeriodItemCount += 1;
    const modelName = (it.model?.name || '').trim() || it.model_id || 'Modelo não informado';
    const prevM = modelAgg.get(modelName) || { count: 0, revenue: 0 };
    prevM.count += 1;
    prevM.revenue += Math.max(0, Number(it.total_amount) || 0);
    modelAgg.set(modelName, prevM);

    for (const svc of it.services || []) {
      totalPeriodServiceCount += 1;
      const svcName = (svc.service_name || '').trim() || 'Serviço';
      const prevS = serviceAgg.get(svcName) || { count: 0, revenue: 0 };
      prevS.count += 1;
      prevS.revenue += Math.max(0, Number(svc.total_amount ?? svc.unit_price) || 0);
      serviceAgg.set(svcName, prevS);
    }
  }

  const topModels: TopRankingItem[] = Array.from(modelAgg.entries())
    .sort((a, b) => b[1].count - a[1].count || b[1].revenue - a[1].revenue)
    .slice(0, 5)
    .map(([name, agg]) => ({
      name,
      count: agg.count,
      revenue: agg.revenue,
      percent: totalPeriodItemCount > 0 ? Math.round((agg.count / totalPeriodItemCount) * 100) : 0
    }));

  const topServices: TopRankingItem[] = Array.from(serviceAgg.entries())
    .sort((a, b) => b[1].count - a[1].count || b[1].revenue - a[1].revenue)
    .slice(0, 5)
    .map(([name, agg]) => ({
      name,
      count: agg.count,
      revenue: agg.revenue,
      percent: totalPeriodServiceCount > 0 ? Math.round((agg.count / totalPeriodServiceCount) * 100) : 0
    }));

  // 12. Radar de Retornos / Garantia (<= 30 dias)
  const historyRecords: Array<{
    order: ServiceOrder;
    item: ServiceOrderItem;
    openedMs: number;
    normSerial: string;
    custModelKey: string;
  }> = [];

  const allItemsUnique = new Map<string, ServiceOrderItem>();
  for (const it of items) {
    if (it?.id) allItemsUnique.set(it.id, it);
  }
  for (const o of nonCancelledOrders) {
    for (const it of o.items || []) {
      if (it?.id && !allItemsUnique.has(it.id)) allItemsUnique.set(it.id, it);
    }
  }

  for (const it of allItemsUnique.values()) {
    const ord = orderById.get(it.service_order_id);
    if (!ord || (ord.status || '').trim().toUpperCase() === 'CANCELADA') continue;
    const openedMs = new Date(ord.opened_at || ord.created_at).getTime();
    if (!Number.isFinite(openedMs)) continue;
    const rawSerial = (it.internal_identifier || '').trim().toUpperCase();
    const normSerial =
      rawSerial.length >= 3 && !GENERIC_SERIAL_PLACEHOLDERS.has(rawSerial) ? rawSerial : '';
    const custModelKey =
      ord.customer_id && it.model_id ? `${ord.customer_id}::${it.model_id}` : '';
    historyRecords.push({ order: ord, item: it, openedMs, normSerial, custModelKey });
  }

  const returnAlertsByItemId = new Map<string, WarrantyReturnAlertItem>();
  for (const it of periodItemsMap.values()) {
    const currentOrder = orderById.get(it.service_order_id);
    if (!currentOrder) continue;
    const currentOpenedMs = new Date(currentOrder.opened_at || currentOrder.created_at).getTime();
    if (!Number.isFinite(currentOpenedMs)) continue;

    const rawSerial = (it.internal_identifier || '').trim().toUpperCase();
    const normSerial =
      rawSerial.length >= 3 && !GENERIC_SERIAL_PLACEHOLDERS.has(rawSerial) ? rawSerial : '';
    const custModelKey =
      currentOrder.customer_id && it.model_id ? `${currentOrder.customer_id}::${it.model_id}` : '';

    if (!normSerial && !custModelKey) continue;

    let bestMatch: WarrantyReturnAlertItem | null = null;
    for (const prev of historyRecords) {
      if (prev.order.id === currentOrder.id) continue;
      if (prev.openedMs >= currentOpenedMs) continue;
      const daysDiff = Math.floor((currentOpenedMs - prev.openedMs) / 86400000);
      if (daysDiff <= 0 || daysDiff > 30) continue;

      const serialMatch = Boolean(normSerial && prev.normSerial && prev.normSerial === normSerial);
      const prevSt = (prev.order.status || '').trim().toUpperCase();
      const custModelMatch = Boolean(
        !serialMatch &&
          custModelKey &&
          prev.custModelKey === custModelKey &&
          (prevSt === 'ENTREGUE' || prevSt === 'PRONTA')
      );
      if (!serialMatch && !custModelMatch) continue;

      if (!bestMatch || daysDiff < bestMatch.daysSincePrevious) {
        bestMatch = {
          order: currentOrder,
          item: it,
          previousOrderNumber: prev.order.order_number,
          daysSincePrevious: daysDiff,
          matchReason: serialMatch ? 'SERIAL' : 'CLIENTE_MODELO'
        };
      }
    }

    if (bestMatch) {
      returnAlertsByItemId.set(it.id, bestMatch);
    }
  }

  const sortedReturnAlerts = Array.from(returnAlertsByItemId.values()).sort(
    (a, b) => a.daysSincePrevious - b.daysSincePrevious
  );

  return {
    openedInPeriod: openedOrdersInPeriod.length,
    closedInPeriod: closedOrdersInPeriod.length,
    activeWorkbenchCount: activeItems.length,
    readyForPickupCount: pendingPickups.length,
    overduePickupCount,
    revenueClosedInPeriod,
    paidClosedInPeriod,
    totalPendingReceivable,
    dailyTrend,
    stageDistribution,
    technicianLoad,
    oldestWorkbenchItems,
    topPendingPickups: pendingPickups.slice(0, 5),
    executive: {
      comparisonLabel,
      openedDelta,
      closedDelta,
      revenueDelta,
      averageTicket,
      avgTicketDelta,
      totalDiscountInPeriod,
      discountPercentOfGross,
      discountedOrdersCount,
      paymentMethodBreakdown,
      cashRegisterStatus,
      monthlyGoal,
      slaAlerts: {
        overdueCount: overdueOrdersList.length,
        dueTodayCount: dueTodayOrdersList.length,
        overdueOrders: overdueOrdersList.slice(0, 5),
        dueTodayOrders: dueTodayOrdersList.slice(0, 5)
      },
      leadTime,
      technicianProductivity,
      verdictSummary,
      customerRetention,
      topModels,
      topServices,
      warrantyReturns: {
        totalReturnsInPeriod: sortedReturnAlerts.length,
        items: sortedReturnAlerts.slice(0, 5)
      }
    }
  };
}

function formatDeltaSuffix(delta: MetricDelta | null): string {
  if (!delta || delta.percent === null) return '';
  const sign = delta.percent > 0 ? '+' : '';
  return ` (${sign}${delta.percent}%)`;
}

export function buildDashboardWhatsAppSummary(params: {
  companyName: string;
  periodLabel: string;
  metrics: DashboardMetrics;
}): string {
  const { companyName, periodLabel, metrics } = params;
  const ex = metrics.executive;

  const lines: string[] = [
    `*Resumo Executivo — ${companyName}*`,
    `Período: *${periodLabel}*`,
    '',
    '*Movimento & Financeiro*',
    `• OS Abertas: *${metrics.openedInPeriod}*${formatDeltaSuffix(ex.openedDelta)}`,
    `• OS Encerradas: *${metrics.closedInPeriod}*${formatDeltaSuffix(ex.closedDelta)}`,
    `• Faturado (Encerr.): *${formatCurrency(metrics.revenueClosedInPeriod)}*${formatDeltaSuffix(ex.revenueDelta)}`,
    `• Recebido: *${formatCurrency(metrics.paidClosedInPeriod)}* | A Receber Geral: *${formatCurrency(metrics.totalPendingReceivable)}*`,
    `• Ticket Médio: *${formatCurrency(ex.averageTicket)}* | Descontos: *${formatCurrency(ex.totalDiscountInPeriod)}* (${ex.discountPercentOfGross}%)`
  ];

  if (ex.paymentMethodBreakdown.length > 0) {
    lines.push('', '*Formas de Pagamento*');
    for (const pm of ex.paymentMethodBreakdown) {
      lines.push(`• ${pm.label}: ${formatCurrency(pm.total)} (${pm.percent}%)`);
    }
  }

  lines.push(
    '',
    '*Radar Operacional (Agora)*',
    `• Na Bancada: *${metrics.activeWorkbenchCount}* | Prontas p/ Retirada: *${metrics.readyForPickupCount}* (${metrics.overduePickupCount} há vários dias)`,
    `• SLA Prazos: *${ex.slaAlerts.overdueCount}* vencida(s) | *${ex.slaAlerts.dueTodayCount}* vence(m) hoje`,
    `• Tempo Médio: Bancada *${formatDurationCompact(ex.leadTime.avgBenchHours)}* | Retirada *${formatDurationCompact(ex.leadTime.avgPickupHours)}*`
  );

  if (ex.verdictSummary.totalEvaluated > 0) {
    lines.push(
      `• Aproveitamento: *${ex.verdictSummary.successRatePercent}%* OK / *${ex.verdictSummary.condemnedRatePercent}%* condenado/isento`
    );
  }

  if (ex.warrantyReturns.totalReturnsInPeriod > 0) {
    lines.push(`• Alertas de Retorno (30d): *${ex.warrantyReturns.totalReturnsInPeriod}*`);
  }

  return lines.join('\n');
}

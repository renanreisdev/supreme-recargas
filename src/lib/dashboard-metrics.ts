import { getPendingPickupOrders, PendingPickupOrderItem } from '@/lib/pickup-reminders';
import { getOrderClosingDate, matchesEntriesDateFilter } from '@/lib/screen-filters';
import { toLocalDateYMD } from '@/lib/utils';
import type {
  KanbanColumnColor,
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
  name: string;
  count: number;
  percent: number;
}

export interface WorkbenchBottleneckItem {
  item: ServiceOrderItem;
  daysWaiting: number;
  stageLabel: string;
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
}

const WEEKDAY_SHORT_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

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

export function computeDashboardMetrics({
  orders,
  items,
  workflowStates,
  pickupConfig,
  startDate,
  endDate,
  isItemCompleted,
  isItemCancelled,
  now = new Date()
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
  const techCounts = new Map<string, number>();
  for (const it of activeItems) {
    const techName = (it.assigned_technician_name || '').trim() || 'Sem técnico atribuído';
    techCounts.set(techName, (techCounts.get(techName) || 0) + 1);
  }
  const technicianLoad: TechnicianLoadItem[] = Array.from(techCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, count]) => ({
      name,
      count,
      percent: activeTotal > 0 ? Math.round((count / activeTotal) * 100) : 0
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
    topPendingPickups: pendingPickups.slice(0, 5)
  };
}

import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  canUserViewDashboardFinancials,
  computeDashboardMetrics
} from '@/lib/dashboard-metrics';
import { evaluateUserPermission, resolveDefaultHomeRoute } from '@/lib/auth-context';
import { AppStore } from '@/lib/store';
import type { PermissionGroup, Profile, ServiceOrder, ServiceOrderItem, WorkflowState } from '@/types';

const WORKFLOW_STATES: WorkflowState[] = [
  {
    id: 'ws-1',
    workflow_id: 'wf-1',
    code: 'RECEBIDO',
    name: 'Recebido / Triagem',
    color: 'slate',
    stage_type: 'RECEBIDO',
    sort_order: 1,
    is_initial: true,
    is_final: false
  },
  {
    id: 'ws-2',
    workflow_id: 'wf-1',
    code: 'EM_BANCADA',
    name: 'Em Bancada',
    color: 'amber',
    stage_type: 'EM_ANDAMENTO',
    sort_order: 2,
    is_initial: false,
    is_final: false
  },
  {
    id: 'ws-3',
    workflow_id: 'wf-1',
    code: 'FINALIZADO',
    name: 'Finalizado',
    color: 'emerald',
    stage_type: 'CONCLUIDO',
    sort_order: 3,
    is_initial: false,
    is_final: true
  }
];

function makeOrder(overrides: Partial<ServiceOrder> = {}): ServiceOrder {
  return {
    id: 'ord-1',
    tenant_id: 'ten-1',
    order_number: '2026-000001',
    order_sequence: 1,
    order_year: 2026,
    customer_id: 'cust-1',
    opened_by: 'usr-1',
    opened_at: '2026-12-09T10:00:00-03:00',
    status: 'EM_ANDAMENTO',
    financial_status: 'PENDENTE',
    subtotal_amount: 100,
    discount_amount: 0,
    surcharge_amount: 0,
    total_amount: 100,
    paid_amount: 0,
    remaining_amount: 100,
    tracking_token: 'TOK1',
    created_at: '2026-12-09T10:00:00-03:00',
    updated_at: '2026-12-09T10:00:00-03:00',
    ...overrides
  };
}

function makeItem(overrides: Partial<ServiceOrderItem> = {}): ServiceOrderItem {
  return {
    id: 'item-1',
    tenant_id: 'ten-1',
    service_order_id: 'ord-1',
    order_number: '2026-000001',
    model_id: 'mod-1',
    item_index: 1,
    internal_identifier: 'ID-01',
    current_state_id: 'ws-2',
    status: 'EM_BANCADA',
    subtotal_amount: 100,
    discount_amount: 0,
    total_amount: 100,
    received_at: '2026-12-09T10:00:00-03:00',
    created_at: '2026-12-09T10:00:00-03:00',
    updated_at: '2026-12-09T10:00:00-03:00',
    ...overrides
  };
}

describe('Dashboard Executivo & Radar Operacional', () => {
  it('restringe exibição de indicadores financeiros a Administradores, Super Admin ou usuários com view_financial_reports', () => {
    expect(canUserViewDashboardFinancials({ role: 'ADMINISTRADOR' }, () => false)).toBe(true);
    expect(canUserViewDashboardFinancials({ role: 'SUPER_ADMIN' }, () => false)).toBe(true);

    expect(canUserViewDashboardFinancials({ role: 'ATENDENTE' }, () => false)).toBe(false);
    expect(canUserViewDashboardFinancials({ role: 'TECNICO' }, () => false)).toBe(false);

    expect(
      canUserViewDashboardFinancials({ role: 'ATENDENTE' }, (p) => p === 'view_financial_reports')
    ).toBe(true);
    expect(canUserViewDashboardFinancials(null, () => true)).toBe(false);
  });

  it('calcula métricas separadas de Abertas, Encerradas, Snapshot Vivo, Tendência de 7 dias e Gargalos', () => {
    const now = new Date('2026-12-09T18:00:00-03:00');
    const orders: ServiceOrder[] = [
      // Aberta há 4 dias e entregue hoje (conta em Encerradas hoje, NÃO em Abertas hoje)
      makeOrder({
        id: 'ord-closed-today',
        order_number: '2026-000010',
        status: 'ENTREGUE',
        opened_at: '2026-12-05T09:00:00-03:00',
        delivered_at: '2026-12-09T15:00:00-03:00',
        delivery_info: {
          delivered_at: '2026-12-09T15:00:00-03:00',
          delivered_by: 'usr-1',
          receiver_name: 'Cliente Teste'
        },
        total_amount: 180,
        paid_amount: 180,
        remaining_amount: 0
      }),
      // Aberta hoje e ainda em bancada
      makeOrder({
        id: 'ord-open-today',
        order_number: '2026-000011',
        status: 'EM_ANDAMENTO',
        opened_at: '2026-12-09T11:00:00-03:00',
        total_amount: 90,
        paid_amount: 0,
        remaining_amount: 90
      }),
      // Pronta há 10 dias aguardando retirada (dispara alerta de retirada)
      makeOrder({
        id: 'ord-ready-old',
        order_number: '2026-000005',
        status: 'PRONTA',
        opened_at: '2026-11-28T09:00:00-03:00',
        items: [
          makeItem({
            id: 'it-ready-old',
            service_order_id: 'ord-ready-old',
            status: 'FINALIZADO',
            completed_at: '2026-11-29T16:00:00-03:00'
          })
        ],
        total_amount: 250,
        paid_amount: 50,
        remaining_amount: 200
      }),
      // Cancelada (não deve contar em abertas nem em saldo a receber)
      makeOrder({
        id: 'ord-cancelled',
        order_number: '2026-000008',
        status: 'CANCELADA',
        opened_at: '2026-12-09T08:00:00-03:00',
        total_amount: 500,
        paid_amount: 0,
        remaining_amount: 500
      })
    ];

    const items: ServiceOrderItem[] = [
      makeItem({
        id: 'it-ancient',
        service_order_id: 'ord-open-today',
        order_number: '2026-000011',
        status: 'EM_BANCADA',
        assigned_technician_name: 'Rafael',
        received_at: '2026-12-03T10:00:00-03:00'
      }),
      makeItem({
        id: 'it-fresh',
        service_order_id: 'ord-open-today',
        order_number: '2026-000011',
        status: 'RECEBIDO',
        assigned_technician_name: 'Rafael',
        received_at: '2026-12-09T11:00:00-03:00'
      }),
      makeItem({
        id: 'it-ready-old',
        service_order_id: 'ord-ready-old',
        order_number: '2026-000005',
        status: 'FINALIZADO',
        completed_at: '2026-11-29T16:00:00-03:00'
      })
    ];

    const metrics = computeDashboardMetrics({
      orders,
      items,
      workflowStates: WORKFLOW_STATES,
      pickupConfig: { first_alert_days: 7, critical_days: 30 },
      startDate: '2026-12-09',
      endDate: '2026-12-09',
      isItemCompleted: (s) => s === 'FINALIZADO' || s === 'ENTREGUE',
      isItemCancelled: (s) => s === 'CANCELADA',
      now
    });

    // KPIs filtrados por Hoje
    expect(metrics.openedInPeriod).toBe(1);
    expect(metrics.closedInPeriod).toBe(1);
    expect(metrics.revenueClosedInPeriod).toBe(180);
    expect(metrics.paidClosedInPeriod).toBe(180);

    // Snapshot vivo (independe do filtro Hoje)
    expect(metrics.activeWorkbenchCount).toBe(2);
    expect(metrics.readyForPickupCount).toBe(1);
    expect(metrics.overduePickupCount).toBe(1);
    expect(metrics.totalPendingReceivable).toBe(290); // 90 + 200 (exclui cancelada)

    // Tendência 7 dias (03/12 .. 09/12)
    expect(metrics.dailyTrend).toHaveLength(7);
    const todayPoint = metrics.dailyTrend[6];
    expect(todayPoint.ymd).toBe('2026-12-09');
    expect(todayPoint.openedCount).toBe(1);
    expect(todayPoint.closedCount).toBe(1);
    const day05 = metrics.dailyTrend.find((d) => d.ymd === '2026-12-05');
    expect(day05?.openedCount).toBe(1);

    // Distribuição e carga
    expect(metrics.stageDistribution.find((s) => s.code === 'EM_BANCADA')?.count).toBe(1);
    expect(metrics.stageDistribution.find((s) => s.code === 'RECEBIDO')?.count).toBe(1);
    expect(metrics.technicianLoad[0]).toEqual({ name: 'Rafael', count: 2, percent: 100 });

    // Radar de gargalos (item mais antigo primeiro + OS pronta há 10 dias)
    expect(metrics.oldestWorkbenchItems[0].item.id).toBe('it-ancient');
    expect(metrics.oldestWorkbenchItems[0].daysWaiting).toBe(6);
    expect(metrics.topPendingPickups[0].order.id).toBe('ord-ready-old');
    expect(metrics.topPendingPickups[0].evaluation.daysReady).toBe(10);
  });

  describe('Permissão granular view_dashboard e rota inicial automática', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('avalia view_dashboard considerando grupos legados, bloqueio de grupo e override individual', () => {
      const legacyGroup: PermissionGroup = {
        id: 'grp-legacy',
        name: 'Balcão Legado',
        default_role: 'ATENDENTE',
        permissions: { view_entries: true } // sem view_dashboard explícito
      };
      const allowGroup: PermissionGroup = {
        id: 'grp-allow',
        name: 'Com Dashboard',
        default_role: 'ATENDENTE',
        permissions: { view_dashboard: true, view_entries: true }
      };
      const denyGroup: PermissionGroup = {
        id: 'grp-deny',
        name: 'Sem Dashboard',
        default_role: 'TECNICO',
        permissions: { view_dashboard: false, technical_workbench: true }
      };

      vi.spyOn(AppStore, 'getPermissionGroups').mockReturnValue([legacyGroup, allowGroup, denyGroup]);

      const makeUser = (overrides: Partial<Profile>): Profile => ({
        id: 'u-1',
        tenant_id: 'ten-1',
        full_name: 'Usuário Teste',
        email: 'teste@loja.com',
        role: 'ATENDENTE',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        ...overrides
      });

      // Grupo legado mantém acesso por compatibilidade
      expect(evaluateUserPermission(makeUser({ group_id: 'grp-legacy' }), 'view_dashboard')).toBe(true);

      // Grupo explicitamente com view_dashboard = false bloqueia
      expect(evaluateUserPermission(makeUser({ role: 'TECNICO', group_id: 'grp-deny' }), 'view_dashboard')).toBe(false);

      // Override individual (false) sobrescreve grupo true
      expect(
        evaluateUserPermission(
          makeUser({ group_id: 'grp-allow', custom_permissions: { view_dashboard: false } }),
          'view_dashboard'
        )
      ).toBe(false);

      // Override individual (true) sobrescreve grupo false
      expect(
        evaluateUserPermission(
          makeUser({ role: 'TECNICO', group_id: 'grp-deny', custom_permissions: { view_dashboard: true } }),
          'view_dashboard'
        )
      ).toBe(true);
    });

    it('resolveDefaultHomeRoute direciona para a primeira tela liberada quando view_dashboard está desabilitado', () => {
      const baseUser = (role: Profile['role'], perms: Record<string, boolean>): Profile => ({
        id: 'u-2',
        tenant_id: 'ten-1',
        full_name: 'Operador',
        email: 'op@loja.com',
        role,
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        custom_permissions: perms
      });

      expect(resolveDefaultHomeRoute(baseUser('SUPER_ADMIN', {}))).toBe('/super-admin');
      expect(resolveDefaultHomeRoute(baseUser('ATENDENTE', { view_dashboard: true, view_entries: true }))).toBe('/dashboard');
      expect(resolveDefaultHomeRoute(baseUser('ATENDENTE', { view_dashboard: false, view_entries: true }))).toBe('/entradas');
      expect(resolveDefaultHomeRoute(baseUser('ATENDENTE', { view_dashboard: false, view_entries: false, orders_view: false, create_entry: true }))).toBe('/entradas/nova');
      expect(resolveDefaultHomeRoute(baseUser('TECNICO', { view_dashboard: false, view_entries: false, technical_workbench: true }))).toBe('/bancada');
    });
  });
});

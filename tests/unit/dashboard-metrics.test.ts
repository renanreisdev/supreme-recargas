import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  buildDashboardWhatsAppSummary,
  canUserViewDashboardFinancials,
  computeDashboardMetrics,
  formatDurationCompact
} from '@/lib/dashboard-metrics';
import { evaluateUserPermission, resolveDefaultHomeRoute } from '@/lib/auth-context';
import { AppStore } from '@/lib/store';
import { normalizeUserUiPreferences } from '@/lib/user-ui-preferences';
import type {
  CashRegisterSession,
  ItemCategory,
  Payment,
  PermissionGroup,
  Profile,
  ServiceOrder,
  ServiceOrderItem,
  WorkflowState
} from '@/types';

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

  describe('Métricas Executivas & Financeiras Avançadas (view_financial_reports)', () => {
    it('calcula deltas vs período anterior, ticket médio, descontos, formas de pagamento, caixa, meta mensal, SLA, lead time, produtividade, pareceres, retenção, rankings e retornos', () => {
      const now = new Date('2026-12-10T14:00:00-03:00');
      const categories: ItemCategory[] = [
        {
          id: 'cat-1',
          tenant_id: 'ten-1',
          name: 'Cartucho Jato de Tinta',
          slug: 'cartucho-jato',
          is_system: false,
          is_active: true,
          technical_verdicts: [
            { label: '100% OK / Concluído', waive_charge: false },
            { label: 'CID / Circuito Queimado', waive_charge: true }
          ],
          created_at: '2026-01-01T00:00:00Z'
        }
      ];

      const orders: ServiceOrder[] = [
        // Dia anterior (2026-12-09): 1 aberta e 1 entregue de R$ 100
        makeOrder({
          id: 'ord-prev',
          order_number: '2026-000010',
          customer_id: 'cust-recorrente',
          status: 'ENTREGUE',
          opened_at: '2026-12-09T09:00:00-03:00',
          delivered_at: '2026-12-09T11:00:00-03:00',
          subtotal_amount: 100,
          discount_amount: 0,
          total_amount: 100,
          paid_amount: 100,
          remaining_amount: 0
        }),
        // OS entregue anteriormente há 10 dias para acionar radar de retorno (mesmo serial HP-SER-999)
        makeOrder({
          id: 'ord-past-10d',
          order_number: '2026-000002',
          customer_id: 'cust-novo',
          status: 'ENTREGUE',
          opened_at: '2026-11-30T09:00:00-03:00',
          delivered_at: '2026-11-30T15:00:00-03:00',
          subtotal_amount: 80,
          discount_amount: 0,
          total_amount: 80,
          paid_amount: 80,
          remaining_amount: 0
        }),
        // Hoje (2026-12-10): encerrada com desconto de 20 (subtotal 200 -> total 180)
        makeOrder({
          id: 'ord-today-closed',
          order_number: '2026-000020',
          customer_id: 'cust-recorrente',
          status: 'ENTREGUE',
          opened_at: '2026-12-10T08:00:00-03:00',
          delivered_at: '2026-12-10T12:00:00-03:00',
          subtotal_amount: 200,
          discount_amount: 20,
          total_amount: 180,
          paid_amount: 180,
          remaining_amount: 0,
          payments: [
            {
              id: 'pay-inline-1',
              tenant_id: 'ten-1',
              service_order_id: 'ord-today-closed',
              amount: 100,
              payment_method: 'PIX',
              received_by: 'usr-1',
              paid_at: '2026-12-10T12:00:00-03:00',
              created_at: '2026-12-10T12:00:00-03:00'
            }
          ]
        }),
        // Hoje (2026-12-10): aberta com prazo vencido ontem + retorno de serial
        makeOrder({
          id: 'ord-today-overdue',
          order_number: '2026-000021',
          customer_id: 'cust-novo-mesmo',
          status: 'EM_ANDAMENTO',
          opened_at: '2026-12-10T09:00:00-03:00',
          expected_at: '2026-12-08T18:00:00-03:00',
          total_amount: 150,
          paid_amount: 0,
          remaining_amount: 150
        }),
        // Aberta hoje vencendo hoje
        makeOrder({
          id: 'ord-due-today',
          order_number: '2026-000022',
          customer_id: 'cust-recorrente',
          status: 'EM_ANDAMENTO',
          opened_at: '2026-12-10T10:00:00-03:00',
          expected_at: '2026-12-10T18:00:00-03:00',
          total_amount: 90,
          paid_amount: 0,
          remaining_amount: 90
        })
      ];

      const items: ServiceOrderItem[] = [
        // Item concluído hoje OK (2h bancada) - Técnico Lucas
        makeItem({
          id: 'it-ok-today',
          service_order_id: 'ord-today-closed',
          order_number: '2026-000020',
          model_id: 'mod-hp664',
          model: { id: 'mod-hp664', tenant_id: 'ten-1', category_id: 'cat-1', name: 'HP 664 Black', internal_code: 'HP664', is_active: true, created_at: '2026-01-01' },
          category_id: 'cat-1',
          assigned_technician_id: 'tech-1',
          assigned_technician_name: 'Lucas',
          status: 'FINALIZADO',
          result_code: '100% OK / Concluído',
          received_at: '2026-12-10T08:00:00-03:00',
          completed_at: '2026-12-10T10:00:00-03:00',
          total_amount: 180,
          services: [
            { id: 's1', tenant_id: 'ten-1', service_order_item_id: 'it-ok-today', service_id: 'srv-rec', service_name: 'Recarga Padrão', quantity: 1, unit_price: 120, discount_amount: 0, surcharge_amount: 0, total_amount: 120, status: 'CONCLUIDO' },
            { id: 's2', tenant_id: 'ten-1', service_order_item_id: 'it-ok-today', service_id: 'srv-limp', service_name: 'Limpeza Ultrassônica', quantity: 1, unit_price: 60, discount_amount: 0, surcharge_amount: 0, total_amount: 60, status: 'CONCLUIDO' }
          ]
        }),
        // Item concluído hoje condenado (CID) - Técnico Lucas
        makeItem({
          id: 'it-cid-today',
          service_order_id: 'ord-today-closed',
          order_number: '2026-000020',
          model_id: 'mod-hp664',
          model: { id: 'mod-hp664', tenant_id: 'ten-1', category_id: 'cat-1', name: 'HP 664 Black', internal_code: 'HP664', is_active: true, created_at: '2026-01-01' },
          category_id: 'cat-1',
          assigned_technician_id: 'tech-1',
          assigned_technician_name: 'Lucas',
          status: 'FINALIZADO',
          result_code: 'CID / Circuito Queimado',
          received_at: '2026-12-10T08:00:00-03:00',
          completed_at: '2026-12-10T10:00:00-03:00',
          total_amount: 0,
          services: []
        }),
        // Item antigo de 10 dias atrás com serial HP-SER-999
        makeItem({
          id: 'it-past-serial',
          service_order_id: 'ord-past-10d',
          order_number: '2026-000002',
          model_id: 'mod-hp664',
          internal_identifier: 'HP-SER-999',
          status: 'FINALIZADO',
          received_at: '2026-11-30T09:00:00-03:00',
          completed_at: '2026-11-30T14:00:00-03:00',
          total_amount: 80
        }),
        // Item aberto hoje com MESMO serial HP-SER-999 (retorno em 10d) + ativo na fila de Lucas
        makeItem({
          id: 'it-return-today',
          service_order_id: 'ord-today-overdue',
          order_number: '2026-000021',
          model_id: 'mod-hp664',
          model: { id: 'mod-hp664', tenant_id: 'ten-1', category_id: 'cat-1', name: 'HP 664 Black', internal_code: 'HP664', is_active: true, created_at: '2026-01-01' },
          internal_identifier: 'hp-ser-999',
          assigned_technician_id: 'tech-1',
          assigned_technician_name: 'Lucas',
          status: 'EM_BANCADA',
          received_at: '2026-12-10T09:00:00-03:00',
          total_amount: 150,
          services: [
            { id: 's3', tenant_id: 'ten-1', service_order_item_id: 'it-return-today', service_id: 'srv-rec', service_name: 'Recarga Padrão', quantity: 1, unit_price: 150, discount_amount: 0, surcharge_amount: 0, total_amount: 150, status: 'EM_EXECUCAO' }
          ]
        }),
        // Item com serial genérico S/N não deve disparar falso positivo
        makeItem({
          id: 'it-generic-sn',
          service_order_id: 'ord-due-today',
          order_number: '2026-000022',
          model_id: 'mod-epson',
          model: { id: 'mod-epson', tenant_id: 'ten-1', category_id: 'cat-1', name: 'Epson L3150', internal_code: 'EPS', is_active: true, created_at: '2026-01-01' },
          internal_identifier: 'S/N',
          status: 'RECEBIDO',
          received_at: '2026-12-10T10:00:00-03:00',
          total_amount: 90
        })
      ];

      const payments: Payment[] = [
        // Mesmo ID inline (deve ser deduplicado)
        {
          id: 'pay-inline-1',
          tenant_id: 'ten-1',
          service_order_id: 'ord-today-closed',
          amount: 100,
          payment_method: 'PIX',
          received_by: 'usr-1',
          paid_at: '2026-12-10T12:00:00-03:00',
          created_at: '2026-12-10T12:00:00-03:00'
        },
        {
          id: 'pay-2',
          tenant_id: 'ten-1',
          service_order_id: 'ord-today-closed',
          amount: 80,
          payment_method: 'CARTAO_CREDITO',
          received_by: 'usr-1',
          paid_at: '2026-12-10T12:00:00-03:00',
          created_at: '2026-12-10T12:00:00-03:00'
        }
      ];

      const cashRegisters: CashRegisterSession[] = [
        {
          id: 'cash-1',
          tenant_id: 'ten-1',
          opened_by: 'usr-1',
          opened_by_name: 'Maria Caixa',
          opened_at: '2026-12-10T08:00:00-03:00',
          initial_amount: 200,
          status: 'ABERTO',
          movements: [
            { id: 'm1', tenant_id: 'ten-1', register_id: 'cash-1', type: 'ABERTURA', amount: 200, description: 'Troco', performed_by: 'usr-1', performed_by_name: 'Maria Caixa', created_at: '2026-12-10T08:00:00-03:00' },
            { id: 'm2', tenant_id: 'ten-1', register_id: 'cash-1', type: 'VENDA_ORDEM', amount: 180, payment_method: 'DINHEIRO', description: 'OS', performed_by: 'usr-1', performed_by_name: 'Maria Caixa', created_at: '2026-12-10T12:00:00-03:00' },
            { id: 'm3', tenant_id: 'ten-1', register_id: 'cash-1', type: 'SANGRIA', amount: 50, description: 'Motoboy', performed_by: 'usr-1', performed_by_name: 'Maria Caixa', created_at: '2026-12-10T13:00:00-03:00' }
          ]
        }
      ];

      const metrics = computeDashboardMetrics({
        orders,
        items,
        workflowStates: WORKFLOW_STATES,
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        isItemCompleted: (s) => s === 'FINALIZADO' || s === 'ENTREGUE',
        isItemCancelled: (s) => s === 'CANCELADA',
        now,
        payments,
        cashRegisters,
        categories,
        monthlyRevenueGoal: 1000,
        externalPaymentMode: false,
        cashRegisterPolicy: 'AUTO_OPEN'
      });

      const ex = metrics.executive;

      // Deltas (HOJE 2026-12-10 vs 2026-12-09)
      expect(metrics.openedInPeriod).toBe(3);
      expect(ex.openedDelta?.previous).toBe(1);
      expect(ex.openedDelta?.percent).toBe(200);
      expect(ex.revenueDelta?.current).toBe(180);
      expect(ex.revenueDelta?.previous).toBe(100);
      expect(ex.revenueDelta?.percent).toBe(80);
      expect(ex.averageTicket).toBe(180);
      expect(ex.totalDiscountInPeriod).toBe(20);
      expect(ex.discountPercentOfGross).toBe(10);
      expect(ex.discountedOrdersCount).toBe(1);

      // Formas de pagamento deduplicadas
      expect(ex.paymentMethodBreakdown.map((p) => [p.method, p.total])).toEqual([
        ['PIX', 100],
        ['CARTAO_CREDITO', 80]
      ]);

      // Caixa aberto: 200 + 180 - 50 = 330
      expect(ex.cashRegisterStatus.enabled).toBe(true);
      expect(ex.cashRegisterStatus.primaryOpen?.currentBalance).toBe(330);
      expect(ex.cashRegisterStatus.primaryOpen?.hoursOpen).toBe(6);

      // Meta mensal (180 + 100 = 280 no mês de dezembro até dia 10 -> projeção (280/10)*31 = 868)
      expect(ex.monthlyGoal.currentMonthRevenue).toBe(280);
      expect(ex.monthlyGoal.monthlyGoal).toBe(1000);
      expect(ex.monthlyGoal.projectedMonthRevenue).toBeCloseTo(868, 1);

      // SLA
      expect(ex.slaAlerts.overdueCount).toBe(1);
      expect(ex.slaAlerts.overdueOrders[0].overdueDays).toBe(2);
      expect(ex.slaAlerts.dueTodayCount).toBe(1);

      // Lead time: bancada 2h, retirada 2h, total 4h
      expect(ex.leadTime.avgBenchHours).toBe(2);
      expect(ex.leadTime.avgPickupHours).toBe(2);
      expect(ex.leadTime.avgTotalHours).toBe(4);
      expect(formatDurationCompact(2.5)).toBe('2h 30m');

      // Produtividade Lucas (2 concluídos, 1 ativo na fila)
      expect(ex.technicianProductivity[0]).toEqual({
        technicianId: 'tech-1',
        name: 'Lucas',
        activeCount: 1,
        completedInPeriod: 2,
        revenueInPeriod: 180
      });

      // Pareceres (1 OK / 1 CID => 50% / 50%)
      expect(ex.verdictSummary.totalEvaluated).toBe(2);
      expect(ex.verdictSummary.successRatePercent).toBe(50);
      expect(ex.verdictSummary.condemnedRatePercent).toBe(50);
      expect(ex.verdictSummary.topCondemnedReasons[0].reason).toBe('CID / Circuito Queimado');

      // Retenção: cust-recorrente (teve OS dia 09) vs cust-novo-mesmo (novo hoje)
      expect(ex.customerRetention).toEqual({
        totalActiveCustomers: 2,
        newCustomersCount: 1,
        returningCustomersCount: 1,
        returningRatePercent: 50
      });

      // Top modelos & serviços
      expect(ex.topModels[0].name).toBe('HP 664 Black');
      expect(ex.topModels[0].count).toBe(3);
      expect(ex.topServices[0].name).toBe('Recarga Padrão');
      expect(ex.topServices[0].count).toBe(2);

      // Radar de Retornos (apenas it-return-today com HP-SER-999 + mod-hp664 em 10d, ignorando S/N)
      expect(ex.warrantyReturns.totalReturnsInPeriod).toBe(1);
      expect(ex.warrantyReturns.items[0].previousOrderNumber).toBe('2026-000002');
      expect(ex.warrantyReturns.items[0].daysSincePrevious).toBe(10);
      expect(ex.warrantyReturns.items[0].matchReason).toBe('SERIAL_E_MODELO');

      // Resumo WhatsApp + persistência de preferências de widgets
      const wa = buildDashboardWhatsAppSummary({
        companyName: 'WorkPrint',
        periodLabel: 'Hoje',
        metrics
      });
      expect(wa).toContain('*Resumo Executivo — WorkPrint*');
      expect(wa).toContain('Pix: R$');
      expect(wa).toContain('Alertas de Retorno (30d): *1*');

      const prefs = normalizeUserUiPreferences({
        dashboardWidgets: {
          hidden: ['warranty_returns', 'invalid_widget'],
          monthlyRevenueGoal: 25000
        }
      });
      expect(prefs.dashboardWidgets).toEqual({
        hidden: ['warranty_returns'],
        monthlyRevenueGoal: 25000
      });
    });

    it('não sinaliza retorno quando serial é igual mas modelo é diferente, ou quando cliente+modelo repete com serial diferente', () => {
      const now = new Date('2026-12-10T14:00:00-03:00');
      const orders: ServiceOrder[] = [
        makeOrder({
          id: 'ord-antiga',
          order_number: '2026-000001',
          customer_id: 'cust-1',
          status: 'ENTREGUE',
          opened_at: '2026-12-01T10:00:00-03:00',
          delivered_at: '2026-12-01T15:00:00-03:00'
        }),
        makeOrder({
          id: 'ord-atual',
          order_number: '2026-000015',
          customer_id: 'cust-1',
          status: 'EM_ANDAMENTO',
          opened_at: '2026-12-10T10:00:00-03:00'
        })
      ];

      const items: ServiceOrderItem[] = [
        makeItem({
          id: 'it-prev-1',
          service_order_id: 'ord-antiga',
          order_number: '2026-000001',
          model_id: 'mod-hp664-black',
          internal_identifier: 'ABC-1234',
          status: 'FINALIZADO'
        }),
        // Mesmo serial ABC-1234, porém modelo diferente (HP 664 Color) -> NÃO é retorno
        makeItem({
          id: 'it-diff-model',
          service_order_id: 'ord-atual',
          order_number: '2026-000015',
          model_id: 'mod-hp664-color',
          internal_identifier: 'ABC-1234',
          status: 'RECEBIDO'
        }),
        // Mesmo cliente e mesmo modelo (HP 664 Black), porém serial diferente (XYZ-9999) -> NÃO é retorno
        makeItem({
          id: 'it-diff-serial',
          service_order_id: 'ord-atual',
          order_number: '2026-000015',
          model_id: 'mod-hp664-black',
          internal_identifier: 'XYZ-9999',
          status: 'RECEBIDO'
        })
      ];

      const metrics = computeDashboardMetrics({
        orders,
        items,
        workflowStates: WORKFLOW_STATES,
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        isItemCompleted: (s) => s === 'FINALIZADO',
        isItemCancelled: (s) => s === 'CANCELADA',
        now
      });

      expect(metrics.executive.warrantyReturns.totalReturnsInPeriod).toBe(0);
      expect(metrics.executive.warrantyReturns.items).toEqual([]);
    });

    it('retorna deltas nulos quando período é TODOS', () => {
      const metrics = computeDashboardMetrics({
        orders: [makeOrder()],
        items: [],
        workflowStates: WORKFLOW_STATES,
        startDate: '',
        endDate: '',
        isItemCompleted: () => false,
        isItemCancelled: () => false
      });

      expect(metrics.executive.comparisonLabel).toBeNull();
      expect(metrics.executive.openedDelta).toBeNull();
      expect(metrics.executive.closedDelta).toBeNull();
      expect(metrics.executive.revenueDelta).toBeNull();
      expect(formatDurationCompact(0)).toBe('0min');
    });

    it('grava completed_at ao finalizar item na bancada, limpa ao reabrir e não sobrescreve na entrega', () => {
      vi.useFakeTimers();
      try {
        const memStorage = new Map<string, string>();
        const origLs = (globalThis as any).localStorage;
        const origWin = (globalThis as any).window;
        (globalThis as any).localStorage = {
          getItem: (k: string) => memStorage.get(k) ?? null,
          setItem: (k: string, v: string) => memStorage.set(k, String(v)),
          removeItem: (k: string) => memStorage.delete(k),
          clear: () => memStorage.clear()
        };
        if (!(globalThis as any).window) {
          (globalThis as any).window = {
            dispatchEvent: vi.fn(),
            localStorage: (globalThis as any).localStorage
          };
        }

        const enqueueSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);
        const tenantId = 'comp-supreme-001';
        AppStore.updateSettings(tenantId, { cash_register_policy: 'OPTIONAL' }, 'Admin');

        const customer = AppStore.addCustomer(
          { tenant_id: tenantId, name: 'Cliente Lead Time', phone: '11988887777' },
          'Admin'
        );

        vi.setSystemTime(new Date('2026-12-09T10:00:00-03:00'));
        const order = AppStore.addServiceOrder(
          {
            tenant_id: tenantId,
            customer_id: customer.id,
            opened_by: 'usr-admin-01',
            opened_by_name: 'Atendente',
            items: [
              {
                model_id: 'mod-hp664',
                internal_identifier: 'LT-001',
                services: [{ service_id: 'srv-rec', unit_price: 50, quantity: 1 }]
              }
            ]
          },
          'Atendente'
        );
        const itemId = order.items![0].id;
        expect(order.items![0].completed_at).toBeUndefined();

        // 1. Técnico conclui na bancada às 11:30 -> completed_at gravado
        vi.setSystemTime(new Date('2026-12-09T11:30:00-03:00'));
        enqueueSpy.mockClear();
        const completedItem = AppStore.updateOrderItemStatus(
          itemId,
          { status: 'FINALIZADO', result_code: '100% OK / Concluído' },
          'Técnico'
        );
        const techCompletionAt = completedItem.completed_at;
        expect(techCompletionAt).toBe(new Date('2026-12-09T11:30:00-03:00').toISOString());
        const itemCompletedMut = enqueueSpy.mock.calls.find(
          (c) => c[0]?.table === 'service_order_items' && c[0]?.action === 'UPDATE'
        );
        expect(itemCompletedMut?.[0].payload.completed_at).toBe(techCompletionAt);

        // 2. Volta item para EM_RECARGA -> limpa completed_at localmente e no DB
        enqueueSpy.mockClear();
        const reopenedItem = AppStore.updateOrderItemStatus(
          itemId,
          { status: 'EM_RECARGA' },
          'Técnico'
        );
        expect(reopenedItem.completed_at).toBeUndefined();
        const itemReopenedMut = enqueueSpy.mock.calls.find(
          (c) => c[0]?.table === 'service_order_items' && c[0]?.action === 'UPDATE'
        );
        expect(itemReopenedMut?.[0].payload.completed_at).toBeNull();

        // 3. Conclui novamente às 12:00 e entrega no balcão às 15:00 -> completed_at permanece 12:00
        vi.setSystemTime(new Date('2026-12-09T12:00:00-03:00'));
        const finalItem = AppStore.updateOrderItemStatus(
          itemId,
          { status: 'FINALIZADO', result_code: '100% OK / Concluído' },
          'Técnico'
        );
        const expectedCompletedIso = finalItem.completed_at!;

        vi.setSystemTime(new Date('2026-12-09T15:00:00-03:00'));
        enqueueSpy.mockClear();
        const deliveredOrder = AppStore.deliverServiceOrder(
          order.id,
          {
            receiver_name: 'Cliente Lead Time',
            payments: [{ payment_method: 'PIX', amount: 50 }]
          },
          'Atendente',
          'usr-admin-01'
        );

        expect(deliveredOrder.delivered_at).toBe(new Date('2026-12-09T15:00:00-03:00').toISOString());
        expect(deliveredOrder.items![0].completed_at).toBe(expectedCompletedIso);

        const bulkDeliveryItemMut = enqueueSpy.mock.calls.find(
          (c) =>
            c[0]?.table === 'service_order_items' &&
            c[0]?.action === 'UPDATE' &&
            c[0]?.matchField === 'service_order_id'
        );
        expect(bulkDeliveryItemMut?.[0].payload.status).toBe('ENTREGUE');
        expect(bulkDeliveryItemMut?.[0].payload.completed_at).toBeUndefined();

        (globalThis as any).localStorage = origLs;
        (globalThis as any).window = origWin;
      } finally {
        vi.useRealTimers();
      }
    });
  });
});

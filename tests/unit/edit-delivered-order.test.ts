import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { AppStore } from '@/lib/store';
import { evaluateUserPermission } from '@/lib/auth-context';
import type { CashRegisterSession, Payment, Profile, ServiceOrder } from '@/types';

const ROOT = process.cwd();

describe('Correção pós-baixa em OS já entregues (edit_delivered_order)', () => {
  const memStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const orderId = '22222222-2222-4222-8222-222222222222';
  const payId = '33333333-3333-4333-8333-333333333333';
  const regId = '44444444-4444-4444-8444-444444444444';

  const makeDeliveredOrder = (overrides: Partial<ServiceOrder> = {}): ServiceOrder => ({
    id: orderId,
    tenant_id: tenantId,
    order_number: '2026-000077',
    order_sequence: 77,
    order_year: 2026,
    customer_id: '55555555-5555-4555-8555-555555555555',
    opened_by: '66666666-6666-4666-8666-666666666666',
    opened_at: '2026-12-08T10:00:00.000Z',
    delivered_at: '2026-12-09T16:30:00.000Z',
    closed_at: '2026-12-09T16:30:00.000Z',
    status: 'ENTREGUE',
    financial_status: 'PAGO',
    subtotal_amount: 60,
    discount_amount: 10,
    surcharge_amount: 0,
    total_amount: 50,
    paid_amount: 50,
    remaining_amount: 0,
    tracking_token: 'tok-77',
    notes: 'Observação original',
    internal_notes: 'Nota interna original',
    delivery_info: {
      delivered_at: '2026-12-09T16:30:00.000Z',
      delivered_by: '66666666-6666-4666-8666-666666666666',
      delivered_by_name: 'Tais',
      receiver_name: 'João Silva',
      receiver_document: '12345',
      receiver_relation: 'Próprio Cliente',
      nfce_number: '000111',
      notes: 'Entregue no balcão'
    },
    items: [],
    created_at: '2026-12-08T10:00:00.000Z',
    ...overrides
  });

  beforeEach(() => {
    memStorage.clear();
    const fakeStorage = {
      getItem: (k: string) => memStorage.get(k) ?? null,
      setItem: (k: string, v: string) => memStorage.set(k, String(v)),
      removeItem: (k: string) => memStorage.delete(k),
      clear: () => memStorage.clear()
    };

    (globalThis as any).window = {
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      localStorage: fakeStorage
    };
    (globalThis as any).localStorage = fakeStorage;

    if (typeof (globalThis as any).CustomEvent === 'undefined') {
      (globalThis as any).CustomEvent = class CustomEvent {
        type: string;
        detail: any;
        constructor(type: string, init?: any) {
          this.type = type;
          this.detail = init?.detail;
        }
      };
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
  });

  it('1. Bloqueia correção em OS não entregue e exige motivo com mínimo 5 caracteres', () => {
    const store = (AppStore as any).getStoreData();
    store.serviceOrders = [makeDeliveredOrder({ status: 'PRONTA' })];
    (AppStore as any).saveStoreData(store);

    expect(() =>
      AppStore.updateDeliveredServiceOrder(orderId, {
        nfce_number: '999',
        reason: 'Erro'
      })
    ).toThrow(/mínimo 5/i);

    expect(() =>
      AppStore.updateDeliveredServiceOrder(orderId, {
        nfce_number: '999',
        reason: 'NF errada na entrega'
      })
    ).toThrow(/entregues\/baixadas/i);
  });

  it('2. Corrige forma de pagamento, NFC-e e retirada com caixa aberto sincronizando pagamento e movimento sem alterar valores/data de encerramento', () => {
    const mutationSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined);
    const payment: Payment = {
      id: payId,
      tenant_id: tenantId,
      service_order_id: orderId,
      amount: 50,
      payment_method: 'DINHEIRO',
      received_by: '66666666-6666-4666-8666-666666666666',
      paid_at: '2026-12-09T16:30:00.000Z',
      created_at: '2026-12-09T16:30:00.000Z'
    };
    const openRegister: CashRegisterSession = {
      id: regId,
      tenant_id: tenantId,
      opened_by: '66666666-6666-4666-8666-666666666666',
      opened_by_name: 'Tais',
      opened_at: '2026-12-09T08:00:00.000Z',
      initial_amount: 100,
      status: 'ABERTO',
      movements: [
        {
          id: 'mov-open-1',
          tenant_id: tenantId,
          register_id: regId,
          type: 'VENDA_ORDEM',
          amount: 50,
          payment_method: 'DINHEIRO',
          order_id: orderId,
          order_number: '2026-000077',
          description: 'Recebimento da OS #2026-000077 (DINHEIRO)',
          performed_by: '66666666-6666-4666-8666-666666666666',
          performed_by_name: 'Tais',
          created_at: '2026-12-09T16:30:00.000Z'
        }
      ]
    };

    const store = (AppStore as any).getStoreData();
    store.serviceOrders = [makeDeliveredOrder()];
    store.payments = [payment];
    store.cashRegisters = [openRegister];
    store.auditLogs = [];
    (AppStore as any).saveStoreData(store);

    const res = AppStore.updateDeliveredServiceOrder(
      orderId,
      {
        payment_updates: [{ payment_id: payId, payment_method: 'PIX' }],
        nfce_number: '000222',
        receiver_name: 'Maria Silva',
        delivery_notes: 'Retirado pela esposa',
        reason: 'Cliente pagou no PIX e NF corrigida'
      },
      'Renan Reis',
      'admin-id'
    );

    expect(res.openCashMovementsUpdated).toBe(1);
    expect(res.hasClosedCashRegisterPayment).toBe(false);
    // Valores e data de encerramento intactos
    expect(res.order.total_amount).toBe(50);
    expect(res.order.discount_amount).toBe(10);
    expect(res.order.paid_amount).toBe(50);
    expect(res.order.delivered_at).toBe('2026-12-09T16:30:00.000Z');
    expect(res.order.closed_at).toBe('2026-12-09T16:30:00.000Z');
    expect(res.order.delivery_info?.delivered_at).toBe('2026-12-09T16:30:00.000Z');
    expect(res.order.delivery_info?.nfce_number).toBe('000222');
    expect(res.order.delivery_info?.receiver_name).toBe('Maria Silva');
    expect(res.order.delivery_info?.notes).toBe('Retirado pela esposa');

    expect(AppStore.getPaymentsByOrder(orderId)[0].payment_method).toBe('PIX');
    expect((AppStore as any).getStoreData().cashRegisters[0].movements[0].payment_method).toBe('PIX');

    const mutations = mutationSpy.mock.calls.map(c => c[0]);
    const orderMut = mutations.find(m => m.table === 'service_orders' && m.action === 'UPDATE');
    expect(orderMut?.payload.total_amount).toBeUndefined();
    expect(orderMut?.payload.delivered_at).toBeUndefined();
    expect(orderMut?.payload.closed_at).toBeUndefined();
    expect(mutations.some(m => m.table === 'payments' && m.action === 'UPDATE' && m.payload.payment_method === 'PIX')).toBe(true);
    expect(mutations.some(m => m.table === 'cash_register_movements' && m.action === 'UPDATE' && m.payload.payment_method === 'PIX')).toBe(true);

    const logs = (AppStore as any).getStoreData().auditLogs;
    expect(logs[0].action).toBe('AJUSTE_OS_BAIXADA');
    expect(logs[0].details).toContain('NF/NFC-e');
  });

  it('3. Quando o caixa já está FECHADO, atualiza payment sem alterar movimento do caixa fechado', () => {
    const mutationSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined);
    const payment: Payment = {
      id: payId,
      tenant_id: tenantId,
      service_order_id: orderId,
      amount: 50,
      payment_method: 'CARTAO_DEBITO',
      received_by: '66666666-6666-4666-8666-666666666666',
      paid_at: '2026-12-09T16:30:00.000Z',
      created_at: '2026-12-09T16:30:00.000Z'
    };
    const closedRegister: CashRegisterSession = {
      id: regId,
      tenant_id: tenantId,
      opened_by: '66666666-6666-4666-8666-666666666666',
      opened_by_name: 'Tais',
      opened_at: '2026-12-09T08:00:00.000Z',
      closed_at: '2026-12-09T19:00:00.000Z',
      initial_amount: 100,
      status: 'FECHADO',
      movements: [
        {
          id: 'mov-closed-1',
          tenant_id: tenantId,
          register_id: regId,
          type: 'VENDA_ORDEM',
          amount: 50,
          payment_method: 'CARTAO_DEBITO',
          order_id: orderId,
          order_number: '2026-000077',
          description: 'Recebimento débito',
          performed_by: '66666666-6666-4666-8666-666666666666',
          performed_by_name: 'Tais',
          created_at: '2026-12-09T16:30:00.000Z'
        }
      ]
    };

    const store = (AppStore as any).getStoreData();
    store.serviceOrders = [makeDeliveredOrder()];
    store.payments = [payment];
    store.cashRegisters = [closedRegister];
    store.auditLogs = [];
    (AppStore as any).saveStoreData(store);

    const res = AppStore.updateDeliveredServiceOrder(
      orderId,
      {
        payment_updates: [{ payment_id: payId, payment_method: 'CARTAO_CREDITO' }],
        reason: 'Era crédito à vista e não débito'
      },
      'Renan Reis'
    );

    expect(res.openCashMovementsUpdated).toBe(0);
    expect(res.hasClosedCashRegisterPayment).toBe(true);
    expect(AppStore.getPaymentsByOrder(orderId)[0].payment_method).toBe('CARTAO_CREDITO');
    // Movimento histórico permanece inalterado
    expect((AppStore as any).getStoreData().cashRegisters[0].movements[0].payment_method).toBe('CARTAO_DEBITO');
    const mutations = mutationSpy.mock.calls.map(c => c[0]);
    expect(mutations.some(m => m.table === 'cash_register_movements')).toBe(false);
  });

  it('4. Anota forma de pagamento retroativa em OS baixada em Outro PDV sem criar movimento de caixa', () => {
    const mutationSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined);
    const store = (AppStore as any).getStoreData();
    store.serviceOrders = [makeDeliveredOrder()];
    store.payments = [];
    store.cashRegisters = [];
    store.auditLogs = [];
    (AppStore as any).saveStoreData(store);

    const res = AppStore.updateDeliveredServiceOrder(
      orderId,
      {
        retroactive_payment_method: 'PIX',
        reason: 'Anotando forma de pagamento para relatório'
      },
      'Renan Reis',
      '77777777-7777-4777-8777-777777777777'
    );

    const orderPays = AppStore.getPaymentsByOrder(orderId);
    expect(orderPays).toHaveLength(1);
    expect(orderPays[0].payment_method).toBe('PIX');
    expect(orderPays[0].amount).toBe(50);
    expect(res.order.paid_amount).toBe(50);
    expect(res.order.delivered_at).toBe('2026-12-09T16:30:00.000Z');

    const mutations = mutationSpy.mock.calls.map(c => c[0]);
    expect(mutations.some(m => m.table === 'payments' && m.action === 'INSERT' && m.payload.payment_method === 'PIX')).toBe(true);
    expect(mutations.some(m => m.table === 'cash_register_movements')).toBe(false);
  });

  it('5. Avalia permissão edit_delivered_order (Admin por padrão, customizável para atendente) e valida migration 0039', () => {
    const admin: Profile = {
      id: 'u-admin',
      tenant_id: tenantId,
      full_name: 'Admin',
      email: 'a@a.com',
      role: 'ADMINISTRADOR',
      is_active: true,
      created_at: ''
    };
    const attendant: Profile = {
      id: 'u-att',
      tenant_id: tenantId,
      full_name: 'Atendente',
      email: 'b@b.com',
      role: 'ATENDENTE',
      is_active: true,
      created_at: ''
    };
    const attendantGranted: Profile = {
      ...attendant,
      custom_permissions: { edit_delivered_order: true }
    };

    expect(evaluateUserPermission(admin, 'edit_delivered_order')).toBe(true);
    expect(evaluateUserPermission(attendant, 'edit_delivered_order')).toBe(false);
    expect(evaluateUserPermission(attendantGranted, 'edit_delivered_order')).toBe(true);

    const migSql = fs.readFileSync(
      path.join(ROOT, 'supabase', 'migrations', '0039_edit_delivered_order_rls.sql'),
      'utf8'
    );
    expect(migSql).toContain("current_user_has_permission('edit_delivered_order'::text)");
    expect(migSql).toContain('service_orders_update_authorized');
    expect(migSql).toContain('payments_insert_authorized');
    expect(migSql).toContain('payments_modify_authorized');
    expect(migSql).toContain('cash_register_movements_update_authorized');
  });
});

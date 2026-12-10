import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppStore } from '@/lib/store';
import type { CashRegisterMovement, CashRegisterSession, Payment, ServiceOrder } from '@/types';

describe('AppStore.reopenServiceOrder — estorno financeiro e limpeza de delivery_info', () => {
  const memStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;
  const tenantId = 'tenant-workprint';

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

  it('1. Reabre OS encerrada em Outro PDV (sem tabela payments) zerando paid_amount, limpando delivery_info e restaurando PENDENTE', () => {
    const mutationSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined);
    const orderId = 'order-000015';
    const order: ServiceOrder = {
      id: orderId,
      tenant_id: tenantId,
      order_number: '2026-000015',
      order_sequence: 15,
      order_year: 2026,
      customer_id: 'cust-1',
      opened_by: 'user-1',
      opened_at: '2026-12-03T18:06:50.737Z',
      delivered_at: '2026-12-04T14:29:13.650Z',
      closed_at: '2026-12-04T14:29:13.650Z',
      status: 'ENTREGUE',
      financial_status: 'PAGO',
      subtotal_amount: 25,
      discount_amount: 0,
      surcharge_amount: 0,
      total_amount: 25,
      paid_amount: 25,
      remaining_amount: 0,
      tracking_token: 'tok-15',
      delivery_info: {
        delivered_at: '2026-12-04T14:29:13.650Z',
        delivered_by: 'user-1',
        receiver_name: 'Daniel Inacio',
        notes: 'Outro PDV'
      },
      items: [
        {
          id: 'item-1',
          tenant_id: tenantId,
          service_order_id: orderId,
          model_id: 'model-1',
          item_index: 1,
          internal_identifier: '7913',
          current_state_id: 'ENTREGUE',
          status: 'ENTREGUE',
          subtotal_amount: 25,
          discount_amount: 0,
          total_amount: 25,
          received_at: '2026-12-03T18:06:50.737Z',
          completed_at: '2026-12-04T14:29:13.650Z',
          created_at: '2026-12-03T18:06:50.737Z',
          updated_at: '2026-12-04T14:29:13.650Z'
        }
      ],
      created_at: '2026-12-03T18:06:50.737Z'
    };

    const store = (AppStore as any).getStoreData();
    store.serviceOrders = [order];
    store.payments = [];
    store.cashRegisters = [];
    store.auditLogs = [];
    (AppStore as any).saveStoreData(store);

    const reopened = AppStore.reopenServiceOrder(
      orderId,
      'Encerramento equivocado',
      'Renan Reis',
      { reversePayments: true, performedById: 'admin-1' }
    );

    expect(reopened.status).toBe('EM_ANDAMENTO');
    expect(reopened.delivered_at).toBeUndefined();
    expect(reopened.closed_at).toBeUndefined();
    expect(reopened.delivery_info).toBeUndefined();
    expect(reopened.paid_amount).toBe(0);
    expect(reopened.remaining_amount).toBe(25);
    expect(reopened.financial_status).toBe('PENDENTE');
    expect(reopened.items?.[0].status).toBe('RECEBIDO');
    expect(reopened.items?.[0].completed_at).toBeUndefined();

    const mutations = mutationSpy.mock.calls.map(c => c[0]);
    const orderMut = mutations.find(q => q.table === 'service_orders' && q.action === 'UPDATE');
    expect(orderMut?.payload).toMatchObject({
      status: 'EM_ANDAMENTO',
      delivered_at: null,
      closed_at: null,
      delivery_info: null,
      paid_amount: 0,
      remaining_amount: 25,
      financial_status: 'PENDENTE'
    });
    const payDelMut = mutations.find(q => q.table === 'payments' && q.action === 'DELETE');
    expect(payDelMut?.matchField).toBe('service_order_id');
    expect(payDelMut?.matchValue).toBe(orderId);
  });

  it('2. Reabre OS paga em dinheiro + PIX no caixa aberto: remove payments e gera SANGRIA apenas da parcela em dinheiro', () => {
    const mutationSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined);
    const orderId = 'order-cash-pix';
    const regId = 'reg-open-1';
    const order: ServiceOrder = {
      id: orderId,
      tenant_id: tenantId,
      order_number: '2026-000099',
      order_sequence: 99,
      order_year: 2026,
      customer_id: 'cust-2',
      opened_by: 'user-2',
      opened_at: '2026-12-10T10:00:00.000Z',
      delivered_at: '2026-12-10T12:00:00.000Z',
      closed_at: '2026-12-10T12:00:00.000Z',
      status: 'ENTREGUE',
      financial_status: 'PAGO',
      subtotal_amount: 50,
      discount_amount: 0,
      surcharge_amount: 0,
      total_amount: 50,
      paid_amount: 50,
      remaining_amount: 0,
      tracking_token: 'tok-99',
      delivery_info: {
        delivered_at: '2026-12-10T12:00:00.000Z',
        delivered_by: 'user-2',
        receiver_name: 'Cliente Teste'
      },
      items: [],
      created_at: '2026-12-10T10:00:00.000Z'
    };

    const payments: Payment[] = [
      {
        id: 'pay-cash',
        tenant_id: tenantId,
        service_order_id: orderId,
        amount: 30,
        payment_method: 'DINHEIRO',
        received_by: 'user-2',
        paid_at: '2026-12-10T12:00:00.000Z',
        created_at: '2026-12-10T12:00:00.000Z'
      },
      {
        id: 'pay-pix',
        tenant_id: tenantId,
        service_order_id: orderId,
        amount: 20,
        payment_method: 'PIX',
        received_by: 'user-2',
        paid_at: '2026-12-10T12:00:00.000Z',
        created_at: '2026-12-10T12:00:00.000Z'
      }
    ];

    const openRegister: CashRegisterSession = {
      id: regId,
      tenant_id: tenantId,
      opened_by: 'user-2',
      opened_by_name: 'Operador',
      opened_at: '2026-12-10T08:00:00.000Z',
      initial_amount: 100,
      status: 'ABERTO',
      movements: [
        {
          id: 'mov-1',
          tenant_id: tenantId,
          register_id: regId,
          type: 'VENDA_ORDEM',
          amount: 30,
          payment_method: 'DINHEIRO',
          order_id: orderId,
          order_number: '2026-000099',
          description: 'Recebimento dinheiro',
          performed_by: 'user-2',
          performed_by_name: 'Operador',
          created_at: '2026-12-10T12:00:00.000Z'
        },
        {
          id: 'mov-2',
          tenant_id: tenantId,
          register_id: regId,
          type: 'VENDA_ORDEM',
          amount: 20,
          payment_method: 'PIX',
          order_id: orderId,
          order_number: '2026-000099',
          description: 'Recebimento pix',
          performed_by: 'user-2',
          performed_by_name: 'Operador',
          created_at: '2026-12-10T12:00:00.000Z'
        }
      ]
    };

    const store = (AppStore as any).getStoreData();
    store.serviceOrders = [order];
    store.payments = payments;
    store.cashRegisters = [openRegister];
    store.auditLogs = [];
    (AppStore as any).saveStoreData(store);

    const reopened = AppStore.reopenServiceOrder(
      orderId,
      'Baixa duplicada',
      'Renan Reis',
      { reversePayments: true, performedById: 'admin-1' }
    );

    expect(reopened.paid_amount).toBe(0);
    expect(reopened.remaining_amount).toBe(50);
    expect(reopened.financial_status).toBe('PENDENTE');
    expect((AppStore as any).getStoreData().payments).toHaveLength(0);

    const updatedReg = (AppStore as any).getStoreData().cashRegisters[0] as CashRegisterSession;
    const sangrias = updatedReg.movements.filter((m: CashRegisterMovement) => m.type === 'SANGRIA');
    expect(sangrias).toHaveLength(1);
    expect(sangrias[0].amount).toBe(30);
    expect(sangrias[0].payment_method).toBe('DINHEIRO');
    expect(sangrias[0].order_id).toBe(orderId);

    const mutations = mutationSpy.mock.calls.map(c => c[0]);
    const cashMut = mutations.find(q => q.table === 'cash_register_movements' && q.action === 'INSERT');
    expect(cashMut?.payload.type).toBe('SANGRIA');
    expect(cashMut?.payload.amount).toBe(30);
  });

  it('3. Reabre com reversePayments: false (reteste/garantia) mantendo paid_amount e payments, mas limpando delivery_info', () => {
    const mutationSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined);
    const orderId = 'order-warranty';
    const order: ServiceOrder = {
      id: orderId,
      tenant_id: tenantId,
      order_number: '2026-000105',
      order_sequence: 105,
      order_year: 2026,
      customer_id: 'cust-3',
      opened_by: 'user-1',
      opened_at: '2026-12-09T10:00:00.000Z',
      delivered_at: '2026-12-09T15:00:00.000Z',
      closed_at: '2026-12-09T15:00:00.000Z',
      status: 'ENTREGUE',
      financial_status: 'PAGO',
      subtotal_amount: 40,
      discount_amount: 0,
      surcharge_amount: 0,
      total_amount: 40,
      paid_amount: 40,
      remaining_amount: 0,
      tracking_token: 'tok-105',
      delivery_info: {
        delivered_at: '2026-12-09T15:00:00.000Z',
        delivered_by: 'user-1',
        receiver_name: 'Maria'
      },
      items: [],
      created_at: '2026-12-09T10:00:00.000Z'
    };

    const payments: Payment[] = [
      {
        id: 'pay-kept',
        tenant_id: tenantId,
        service_order_id: orderId,
        amount: 40,
        payment_method: 'PIX',
        received_by: 'user-1',
        paid_at: '2026-12-09T15:00:00.000Z',
        created_at: '2026-12-09T15:00:00.000Z'
      }
    ];

    const store = (AppStore as any).getStoreData();
    store.serviceOrders = [order];
    store.payments = payments;
    store.cashRegisters = [];
    store.auditLogs = [];
    (AppStore as any).saveStoreData(store);

    const reopened = AppStore.reopenServiceOrder(
      orderId,
      'Reteste em garantia',
      'Atendente',
      { reversePayments: false }
    );

    expect(reopened.status).toBe('EM_ANDAMENTO');
    expect(reopened.delivery_info).toBeUndefined();
    expect(reopened.paid_amount).toBe(40);
    expect(reopened.remaining_amount).toBe(0);
    expect(reopened.financial_status).toBe('PAGO');
    expect((AppStore as any).getStoreData().payments).toHaveLength(1);

    const mutations = mutationSpy.mock.calls.map(c => c[0]);
    expect(mutations.some(q => q.table === 'payments' && q.action === 'DELETE')).toBe(false);
    const orderMut = mutations.find(q => q.table === 'service_orders' && q.action === 'UPDATE');
    expect(orderMut?.payload.delivery_info).toBeNull();
    expect(orderMut?.payload.paid_amount).toBeUndefined();
  });
});

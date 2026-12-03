import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppStore } from '@/lib/store';
import { Service, ItemModel } from '@/types';

describe('Valor Extra / Acréscimo e Baixa de OS já Quitada', () => {
  const tenantId = 'b2000000-0000-0000-0000-000000000001';
  const memStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;

  const srvRecarga: Service = {
    id: 'srv-recarga-surcharge-test',
    tenant_id: tenantId,
    name: 'Recarga Completa',
    code: 'RECARGA',
    default_price: 50,
    is_active: true
  };

  const modelHP: ItemModel = {
    id: 'mod-hp-surcharge-test',
    tenant_id: tenantId,
    category_id: 'cat-1',
    name: 'HP 664 Preto XL',
    service_prices: {
      'srv-recarga-surcharge-test': 50
    },
    is_active: true
  };

  let mutationSpy: ReturnType<typeof vi.spyOn>;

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
      location: { protocol: 'https:', hostname: 'agilos.supremeapps.com.br', origin: 'https://agilos.supremeapps.com.br' }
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

    const data = (AppStore as any).getStoreData();
    data.services = [srvRecarga];
    data.models = [modelHP];
    data.serviceOrders = [];
    data.payments = [];
    data.cashRegisters = [];
    (AppStore as any).saveStoreData(data, false);

    mutationSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
  });

  it('cria OS com surcharge_amount e surcharge_label e persiste no payload Supabase', () => {
    const order = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: 'cust-1',
        opened_by: 'user-admin',
        notes: 'Retirar à tarde',
        discount_amount: 5,
        surcharge_amount: 15,
        surcharge_label: 'Taxa de entrega',
        items: [
          {
            model_id: modelHP.id,
            internal_identifier: 'SN-101',
            services: [
              {
                service_id: srvRecarga.id,
                quantity: 1,
                unit_price: 50,
                discount_amount: 0
              }
            ]
          }
        ]
      },
      'Atendente Maria'
    );

    expect(order.subtotal_amount).toBe(50);
    expect(order.discount_amount).toBe(5);
    expect(order.surcharge_amount).toBe(15);
    expect(order.total_amount).toBe(60); // 50 - 5 + 15
    expect(order.remaining_amount).toBe(60);
    expect(order.notes).toContain('Retirar à tarde');
    expect(order.notes).toContain('Acréscimo (Taxa de entrega): +R$ 15,00');

    const benchItems = AppStore.getCartridges(tenantId);
    expect(benchItems[0]?.order_notes).toBe(order.notes);

    const insertCall = mutationSpy.mock.calls.find(
      (c: any) => c[0]?.table === 'service_orders' && c[0]?.action === 'INSERT'
    );
    expect(insertCall).toBeDefined();
    expect(insertCall![0].payload.surcharge_amount).toBe(15);
    expect(insertCall![0].payload.total_amount).toBe(60);
  });

  it('dá baixa em OS já quitada com payments: [] sem gerar novos pagamentos', () => {
    const order = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: 'cust-1',
        opened_by: 'user-admin',
        initial_payment: {
          amount: 50,
          payment_method: 'PIX'
        },
        items: [
          {
            model_id: modelHP.id,
            internal_identifier: 'SN-202',
            services: [
              {
                service_id: srvRecarga.id,
                quantity: 1,
                unit_price: 50
              }
            ]
          }
        ]
      },
      'Atendente Maria'
    );

    expect(order.paid_amount).toBe(50);
    expect(order.remaining_amount).toBe(0);
    expect(order.financial_status).toBe('PAGO');

    const storeBefore = (AppStore as any).getStoreData();
    const paymentsCountBefore = (storeBefore.payments || []).length;
    mutationSpy.mockClear();

    const delivered = AppStore.deliverServiceOrder(
      order.id,
      {
        receiver_name: 'Cliente João',
        receiver_relation: 'Próprio Cliente',
        payments: []
      },
      'Atendente Maria',
      'user-admin'
    );

    const storeAfter = (AppStore as any).getStoreData();
    expect((storeAfter.payments || []).length).toBe(paymentsCountBefore);
    expect(delivered.status).toBe('ENTREGUE');
    expect(delivered.financial_status).toBe('PAGO');
    expect(delivered.paid_amount).toBe(50);
    expect(delivered.remaining_amount).toBe(0);

    const payInsert = mutationSpy.mock.calls.find((c: any) => c[0]?.table === 'payments');
    expect(payInsert).toBeUndefined();
  });

  it('permite acrescentar Taxa Extra no encerramento de OS já paga e cobra somente a diferença', () => {
    const order = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: 'cust-1',
        opened_by: 'user-admin',
        initial_payment: {
          amount: 50,
          payment_method: 'PIX'
        },
        items: [
          {
            model_id: modelHP.id,
            internal_identifier: 'SN-303',
            services: [
              {
                service_id: srvRecarga.id,
                quantity: 1,
                unit_price: 50
              }
            ]
          }
        ]
      },
      'Atendente Maria'
    );

    mutationSpy.mockClear();

    const delivered = AppStore.deliverServiceOrder(
      order.id,
      {
        receiver_name: 'Cliente João',
        apply_surcharge: 12,
        surcharge_label: 'Motoboy',
        notes: 'Entregue no endereço comercial',
        payments: [{ payment_method: 'PIX', amount: 12 }]
      },
      'Atendente Maria',
      'user-admin'
    );

    expect(delivered.surcharge_amount).toBe(12);
    expect(delivered.total_amount).toBe(62);
    expect(delivered.paid_amount).toBe(62);
    expect(delivered.remaining_amount).toBe(0);
    expect(delivered.financial_status).toBe('PAGO');
    expect(delivered.delivery_info?.notes).toContain('Motoboy');
    expect(delivered.delivery_info?.notes).toContain('Entregue no endereço comercial');

    const updateCall = mutationSpy.mock.calls.find(
      (c: any) => c[0]?.table === 'service_orders' && c[0]?.action === 'UPDATE'
    );
    expect(updateCall).toBeDefined();
    expect(updateCall![0].payload.surcharge_amount).toBe(12);
    expect(updateCall![0].payload.total_amount).toBe(62);
  });

  it('acumula acréscimo da entrada + acréscimo na entrega + desconto na entrega corretamente', () => {
    const order = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: 'cust-1',
        opened_by: 'user-admin',
        surcharge_amount: 10,
        surcharge_label: 'Coleta',
        items: [
          {
            model_id: modelHP.id,
            internal_identifier: 'SN-404',
            services: [
              {
                service_id: srvRecarga.id,
                quantity: 1,
                unit_price: 50
              }
            ]
          }
        ]
      },
      'Atendente'
    );

    expect(order.total_amount).toBe(60); // 50 + 10

    const delivered = AppStore.deliverServiceOrder(
      order.id,
      {
        receiver_name: 'Cliente Maria',
        apply_surcharge: 15,
        surcharge_label: 'Entrega',
        apply_discount: 5,
        payments: [{ payment_method: 'DINHEIRO', amount: 70 }]
      },
      'Atendente',
      'user-admin'
    );

    expect(delivered.surcharge_amount).toBe(25); // 10 + 15
    expect(delivered.discount_amount).toBe(5);
    expect(delivered.total_amount).toBe(70); // 50 - 5 + 25
    expect(delivered.paid_amount).toBe(70);
    expect(delivered.remaining_amount).toBe(0);
    expect(delivered.financial_status).toBe('PAGO');
  });
});

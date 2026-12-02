import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppStore } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { ServiceOrder, Payment } from '@/types';

describe('Exclusão Permanente de OS, Motivo Obrigatório & Sincronização', () => {
  const tenantId = 'b2000000-0000-0000-0000-000000000001';
  const memStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;

  function makeOrder(id: string, orderNumber: string): ServiceOrder {
    return {
      id,
      tenant_id: tenantId,
      order_number: orderNumber,
      order_sequence: 1,
      order_year: 2026,
      customer_id: 'cust-1',
      opened_by: 'user-1',
      opened_at: '2026-12-02T10:00:00.000Z',
      status: 'ABERTA',
      financial_status: 'PAGO',
      subtotal_amount: 30,
      discount_amount: 0,
      surcharge_amount: 0,
      total_amount: 30,
      paid_amount: 30,
      remaining_amount: 0,
      tracking_token: `TRK-${id}`,
      created_at: '2026-12-02T10:00:00.000Z',
      items: []
    };
  }

  function makePayment(id: string, orderId: string): Payment {
    return {
      id,
      tenant_id: tenantId,
      service_order_id: orderId,
      amount: 30,
      payment_method: 'PIX',
      received_by: 'user-1',
      paid_at: '2026-12-02T10:00:00.000Z',
      created_at: '2026-12-02T10:00:00.000Z'
    };
  }

  beforeEach(() => {
    memStorage.clear();
    (AppStore as any).deletedOrderMemory?.clear();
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
    data.serviceOrders = [makeOrder('os-del-1', '2026-000002'), makeOrder('os-keep-1', '2026-000005')];
    data.payments = [makePayment('pay-del-1', 'os-del-1'), makePayment('pay-keep-1', 'os-keep-1')];
    data.auditLogs = [];
    (AppStore as any).saveStoreData(data, false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
  });

  it('deleteServiceOrder registra motivo na auditoria, remove OS e pagamentos e envia DELETE', () => {
    const mutSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);

    AppStore.deleteServiceOrder('os-del-1', 'Renan Reis', 'OS criada apenas para teste no balcão');

    const orders = AppStore.getServiceOrders(tenantId);
    expect(orders.map(o => o.id)).toEqual(['os-keep-1']);

    const storeAfter = (AppStore as any).getStoreData();
    expect(storeAfter.payments.map((p: Payment) => p.id)).toEqual(['pay-keep-1']);

    const deleteCall = mutSpy.mock.calls.find(
      (c: any) => c[0]?.table === 'service_orders' && c[0]?.action === 'DELETE'
    );
    expect(deleteCall).toBeDefined();
    expect(deleteCall![0].matchValue).toBe('os-del-1');

    const audit = storeAfter.auditLogs.find((l: any) => l.action === 'EXCLUSAO_ORDEM_SERVICO');
    expect(audit).toBeDefined();
    expect(audit.details).toContain('2026-000002');
    expect(audit.details).toContain('OS criada apenas para teste no balcão');
  });

  it('applyLanMutationEvent propaga DELETE de outro terminal imediatamente e remove OS e pagamentos', () => {
    AppStore.applyLanMutationEvent(tenantId, {
      revision: 10,
      terminalId: 'other-pc',
      terminalLabel: 'Balcão 2',
      receivedAt: new Date().toISOString(),
      mutation: {
        table: 'service_orders',
        action: 'DELETE',
        matchField: 'id',
        matchValue: 'os-del-1',
        payload: null
      }
    });

    expect(AppStore.getServiceOrders(tenantId).map(o => o.id)).toEqual(['os-keep-1']);
    const storeAfter = (AppStore as any).getStoreData();
    expect(storeAfter.payments.map((p: Payment) => p.id)).toEqual(['pay-keep-1']);
  });

  it('applyLanSnapshot antigo não ressuscita OS que teve DELETE recente ou tombstone local', () => {
    vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);
    AppStore.deleteServiceOrder('os-del-1', 'Renan Reis', 'Teste excluído');

    // Simula snapshot antigo do Hub ainda contendo os-del-1 e seu pagamento
    AppStore.applyLanSnapshot(tenantId, {
      revision: 5,
      recentMutations: [
        {
          mutation: { table: 'service_orders', action: 'DELETE', matchValue: 'os-keep-1' }
        }
      ],
      snapshot: {
        serviceOrders: [makeOrder('os-del-1', '2026-000002'), makeOrder('os-keep-1', '2026-000005')],
        payments: [makePayment('pay-del-1', 'os-del-1'), makePayment('pay-keep-1', 'os-keep-1')]
      }
    });

    expect(AppStore.getServiceOrders(tenantId)).toHaveLength(0);
    const storeAfter = (AppStore as any).getStoreData();
    expect(storeAfter.payments).toHaveLength(0);
  });

  it('syncFromSupabase remove OS zumbis inexistentes na nuvem mas preserva OS criada offline ainda na fila', async () => {
    // Adiciona uma OS criada offline genuinamente presente na fila INSERT
    const offlineOrder = makeOrder('os-offline-new', '2026-000099');
    const data = (AppStore as any).getStoreData();
    data.serviceOrders.push(offlineOrder);
    (AppStore as any).saveStoreData(data, false);

    vi.spyOn(AppStore, 'flushOfflineQueue').mockResolvedValue({ processed: 0, failed: 0 });
    vi.spyOn(AppStore, 'getOfflineQueue').mockReturnValue([
      {
        id: 'mut-offline-insert',
        table: 'service_orders',
        action: 'INSERT',
        payload: { id: 'os-offline-new', tenant_id: tenantId },
        created_at: new Date().toISOString(),
        retries: 0,
        tenant_id: tenantId
      } as any
    ]);

    // Supabase retorna apenas os-keep-1 (os-del-1 foi excluída em outro PC)
    const tableResponses: Record<string, any> = {
      service_orders: { data: [makeOrder('os-keep-1', '2026-000005')] },
      payments: { data: [makePayment('pay-keep-1', 'os-keep-1')] }
    };

    const makeChain = (table: string) => {
      const res = tableResponses[table] || { data: [] };
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        is: () => chain,
        or: () => chain,
        order: () => chain,
        limit: () => chain,
        maybeSingle: () => Promise.resolve({ data: null }),
        then: (resolve: any, reject: any) => Promise.resolve(res).then(resolve, reject)
      };
      return chain;
    };

    vi.spyOn(supabase, 'from').mockImplementation((table: string) => makeChain(table) as any);

    await AppStore.syncFromSupabase(tenantId);

    const remainingIds = AppStore.getServiceOrders(tenantId).map(o => o.id);
    // os-del-1 (zumbi excluída) FOI REMOVIDA!
    expect(remainingIds).not.toContain('os-del-1');
    // os-offline-new (criada offline na fila) FOI PRESERVADA!
    expect(remainingIds).toContain('os-offline-new');
    // os-keep-1 (presente no Supabase) FOI MANTIDA!
    expect(remainingIds).toContain('os-keep-1');
  });
});

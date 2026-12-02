import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppStore } from '@/lib/store';
import { Service, ServiceOrder, ItemModel } from '@/types';

describe('Ajuste e Troca de Serviços de Itens na Bancada & OS', () => {
  const tenantId = 'b2000000-0000-0000-0000-000000000001';
  const memStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;

  const srvRecarga: Service = {
    id: 'srv-recarga-test',
    tenant_id: tenantId,
    name: 'Recarga Completa',
    code: 'RECARGA',
    default_price: 35,
    is_active: true
  };

  const srvVerif: Service = {
    id: 'srv-verif-test',
    tenant_id: tenantId,
    name: 'Verificação / Diagnóstico',
    code: 'VERIFICACAO',
    default_price: 10,
    is_active: true
  };

  const modelHP: ItemModel = {
    id: 'mod-hp-667-test',
    tenant_id: tenantId,
    category_id: 'cat-1',
    name: 'HP 667 Preto XL',
    service_prices: {
      'srv-recarga-test': 40,
      'srv-verif-test': 12
    },
    is_active: true
  };

  function seedOrder(initialService: Service, paidAmount = 0): ServiceOrder {
    const data = (AppStore as any).getStoreData();
    data.services = [srvRecarga, srvVerif];
    data.models = [modelHP];
    data.cashRegisters = [];
    const price = modelHP.service_prices?.[initialService.id] ?? initialService.default_price;
    const orderId = `os-adj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const itemId = `item-${orderId}`;
    const itemSrvId = `isrv-${orderId}`;

    const order: ServiceOrder = {
      id: orderId,
      tenant_id: tenantId,
      order_number: '2026-000777',
      order_sequence: 777,
      order_year: 2026,
      customer_id: 'cust-1',
      opened_by: 'user-admin',
      opened_at: new Date().toISOString(),
      status: 'EM_ANDAMENTO',
      financial_status: paidAmount >= price ? 'PAGO' : paidAmount > 0 ? 'PAGO_PARCIAL' : 'PENDENTE',
      subtotal_amount: price,
      discount_amount: 0,
      surcharge_amount: 0,
      total_amount: price,
      paid_amount: paidAmount,
      remaining_amount: Math.max(0, price - paidAmount),
      tracking_token: 'TRKADJ777',
      created_at: new Date().toISOString(),
      items: [
        {
          id: itemId,
          tenant_id: tenantId,
          service_order_id: orderId,
          model_id: modelHP.id,
          model: modelHP,
          item_index: 1,
          internal_identifier: 'SN-TEST-01',
          current_state_id: 'st-1',
          status: 'EM_RECARGA',
          subtotal_amount: price,
          discount_amount: 0,
          total_amount: price,
          received_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          services: [
            {
              id: itemSrvId,
              tenant_id: tenantId,
              service_order_item_id: itemId,
              service_id: initialService.id,
              service_name: initialService.name,
              quantity: 1,
              unit_price: price,
              discount_amount: 0,
              surcharge_amount: 0,
              total_amount: price,
              status: 'PENDENTE'
            }
          ]
        }
      ]
    };

    data.serviceOrders = [order];
    (AppStore as any).saveStoreData(data, false);
    return order;
  }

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
    vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
  });

  it('troca Recarga para Verificação no modo REPLACE (substitui direto, usa preço do modelo e audita)', () => {
    AppStore.updateSettings(tenantId, { service_change_mode: 'REPLACE' }, 'Admin');
    const order = seedOrder(srvRecarga, 0);
    const item = order.items![0];
    const oldSrvId = item.services![0].id;

    const res = AppStore.adjustOrderItemServices({
      orderId: order.id,
      itemId: item.id,
      action: 'REPLACE',
      targetItemServiceId: oldSrvId,
      newServiceId: srvVerif.id,
      reason: 'Cartucho já estava cheio',
      performedByName: 'Técnico João'
    });

    const updatedServices = res.order.items![0].services!;
    expect(updatedServices.length).toBe(1);
    expect(updatedServices[0].service_id).toBe(srvVerif.id);
    expect(updatedServices[0].service_name).toBe('Verificação / Diagnóstico');
    expect(updatedServices[0].unit_price).toBe(12);
    expect(res.order.total_amount).toBe(12);
    expect(res.order.remaining_amount).toBe(12);
    expect(res.overpaymentAmount).toBe(0);

    const logs = AppStore.getAuditLogs(tenantId);
    expect(logs.some(l => l.action === 'AJUSTE_SERVICO_ITEM' && l.details.includes('Cartucho já estava cheio'))).toBe(true);
  });

  it('troca Recarga para Verificação no modo KEEP_CANCELLED (mantém anterior CANCELADO com R$ 0,00)', () => {
    AppStore.updateSettings(tenantId, { service_change_mode: 'KEEP_CANCELLED' }, 'Admin');
    const order = seedOrder(srvRecarga, 0);
    const item = order.items![0];
    const oldSrvId = item.services![0].id;

    const res = AppStore.adjustOrderItemServices({
      orderId: order.id,
      itemId: item.id,
      action: 'REPLACE',
      targetItemServiceId: oldSrvId,
      newServiceId: srvVerif.id,
      reason: 'Cheio na pesagem inicial',
      performedByName: 'Técnico João'
    });

    const updatedServices = res.order.items![0].services!;
    expect(updatedServices.length).toBe(2);
    expect(updatedServices[0].status).toBe('CANCELADO');
    expect(updatedServices[0].total_amount).toBe(0);
    expect(updatedServices[1].status).toBe('PENDENTE');
    expect(updatedServices[1].service_id).toBe(srvVerif.id);
    expect(updatedServices[1].total_amount).toBe(12);
    expect(res.order.total_amount).toBe(12);
  });

  it('ao entrar como Verificação e adicionar Recarga com waive_verification_if_refilled=true, substitui/isenta nos 2 modos', () => {
    // Modo REPLACE
    AppStore.updateSettings(tenantId, { service_change_mode: 'REPLACE', waive_verification_if_refilled: true }, 'Admin');
    const ordReplace = seedOrder(srvVerif, 0);
    const resReplace = AppStore.adjustOrderItemServices({
      orderId: ordReplace.id,
      itemId: ordReplace.items![0].id,
      action: 'ADD',
      newServiceId: srvRecarga.id,
      performedByName: 'Técnico João'
    });
    expect(resReplace.order.items![0].services!.length).toBe(1);
    expect(resReplace.order.items![0].services![0].service_id).toBe(srvRecarga.id);
    expect(resReplace.order.total_amount).toBe(40);

    // Modo KEEP_CANCELLED
    AppStore.updateSettings(tenantId, { service_change_mode: 'KEEP_CANCELLED', waive_verification_if_refilled: true }, 'Admin');
    const ordKeep = seedOrder(srvVerif, 0);
    const resKeep = AppStore.adjustOrderItemServices({
      orderId: ordKeep.id,
      itemId: ordKeep.items![0].id,
      action: 'ADD',
      newServiceId: srvRecarga.id,
      performedByName: 'Técnico João'
    });
    expect(resKeep.order.items![0].services!.length).toBe(2);
    expect(resKeep.order.items![0].services![0].status).toBe('CANCELADO');
    expect(resKeep.order.items![0].services![0].total_amount).toBe(0);
    expect(resKeep.order.items![0].services![1].service_id).toBe(srvRecarga.id);
    expect(resKeep.order.total_amount).toBe(40);
  });

  it('recalcula saldo para PAGO_PARCIAL quando cliente pagou verificação adiantada (R$ 12) e virou Recarga (R$ 40)', () => {
    AppStore.updateSettings(tenantId, { service_change_mode: 'REPLACE', waive_verification_if_refilled: true }, 'Admin');
    const order = seedOrder(srvVerif, 12);
    expect(order.financial_status).toBe('PAGO');

    const res = AppStore.adjustOrderItemServices({
      orderId: order.id,
      itemId: order.items![0].id,
      action: 'ADD',
      newServiceId: srvRecarga.id,
      performedByName: 'Técnico João'
    });

    expect(res.order.total_amount).toBe(40);
    expect(res.order.paid_amount).toBe(12);
    expect(res.order.remaining_amount).toBe(28);
    expect(res.order.financial_status).toBe('PAGO_PARCIAL');
    expect(res.overpaymentAmount).toBe(0);
  });

  it('detecta excedente e registra SANGRIA de devolução no caixa quando cliente pagou Recarga (R$ 40) e virou Verificação (R$ 12)', () => {
    AppStore.updateSettings(
      tenantId,
      { service_change_mode: 'REPLACE', cash_register_mode: 'SHARED', cash_register_policy: 'AUTO_OPEN' },
      'Admin'
    );
    const order = seedOrder(srvRecarga, 40);
    const item = order.items![0];

    const res = AppStore.adjustOrderItemServices({
      orderId: order.id,
      itemId: item.id,
      action: 'REPLACE',
      targetItemServiceId: item.services![0].id,
      newServiceId: srvVerif.id,
      reason: 'Cartucho cheio',
      performedByName: 'Técnico João'
    });

    expect(res.order.total_amount).toBe(12);
    expect(res.order.paid_amount).toBe(40);
    expect(res.overpaymentAmount).toBe(28);

    const afterRefund = AppStore.registerOrderOverpaymentRefund(
      order.id,
      res.overpaymentAmount,
      'DINHEIRO',
      'Atendente Maria',
      'user-atend'
    );

    expect(afterRefund.paid_amount).toBe(12);
    expect(afterRefund.remaining_amount).toBe(0);
    expect(afterRefund.financial_status).toBe('PAGO');

    const activeReg = AppStore.getActiveCashRegister(tenantId, 'user-atend');
    expect(activeReg).toBeDefined();
    const refundMov = activeReg?.movements.find(m => m.type === 'SANGRIA' && m.order_id === order.id);
    expect(refundMov).toBeDefined();
    expect(refundMov?.amount).toBe(28);
  });
});

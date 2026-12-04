import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppStore } from '@/lib/store';
import { Service, ItemModel } from '@/types';

describe('Caixa Desativado, Baixa Somente Operacional & Relatório por Forma de Pagamento', () => {
  const tenantId = 'b2000000-0000-0000-0000-000000000001';
  const memStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;

  const srvRecarga: Service = {
    id: 'srv-cash-policy-test',
    tenant_id: tenantId,
    name: 'Recarga Toner',
    code: 'RECARGA',
    default_price: 80,
    is_active: true
  };

  const modelBrother: ItemModel = {
    id: 'mod-brother-test',
    tenant_id: tenantId,
    category_id: 'cat-1',
    name: 'Brother TN-1060',
    service_prices: { 'srv-cash-policy-test': 80 },
    is_active: true
  };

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
    data.models = [modelBrother];
    data.serviceOrders = [];
    data.payments = [];
    data.cashRegisters = [];
    (AppStore as any).saveStoreData(data, false);
    vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
  });

  it('cash_register_policy DISABLED não abre caixa nem lança movimentações mesmo ao receber pagamento na OS', () => {
    const updated = AppStore.updateSettings(
      tenantId,
      { cash_register_policy: 'DISABLED', external_payment_mode: false },
      'Administrador'
    );
    expect(updated.cash_register_policy).toBe('DISABLED');

    // Mesmo se existir um caixa antigo aberto, política DISABLED não lança movimentação de OS nele
    const oldReg = AppStore.openCashRegister(tenantId, 0, 'user-1', 'Admin', 'Antigo');
    const initialMovCount = oldReg.movements?.length || 0;

    const order = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: 'cust-1',
        opened_by: 'user-1',
        initial_payment: { amount: 30, payment_method: 'PIX' },
        items: [
          {
            model_id: modelBrother.id,
            internal_identifier: 'TN-001',
            services: [{ service_id: srvRecarga.id, quantity: 1, unit_price: 80 }]
          }
        ]
      },
      'Atendente'
    );

    AppStore.deliverServiceOrder(
      order.id,
      {
        receiver_name: 'Cliente Carlos',
        payments: [{ payment_method: 'DINHEIRO', amount: 50 }]
      },
      'Atendente',
      'user-1'
    );

    const regs = AppStore.getActiveCashRegisters(tenantId);
    expect(regs[0].movements).toHaveLength(initialMovCount);

    const tenantPayments = AppStore.getPayments(tenantId);
    expect(tenantPayments).toHaveLength(2);
    expect(tenantPayments.map(p => p.payment_method)).toEqual(['PIX', 'DINHEIRO']);
  });

  it('deliverServiceOrder com external_payment_confirmed=true quita OS sem exigir pagamentos locais ou caixa aberto', () => {
    AppStore.updateSettings(
      tenantId,
      { cash_register_policy: 'DISABLED', external_payment_mode: true },
      'Administrador'
    );

    const order = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: 'cust-1',
        opened_by: 'user-1',
        items: [
          {
            model_id: modelBrother.id,
            internal_identifier: 'TN-002',
            services: [{ service_id: srvRecarga.id, quantity: 1, unit_price: 80 }]
          }
        ]
      },
      'Atendente'
    );

    expect(order.remaining_amount).toBe(80);
    expect(order.financial_status).toBe('PENDENTE');

    const delivered = AppStore.deliverServiceOrder(
      order.id,
      {
        receiver_name: 'Portador João',
        receiver_relation: 'Funcionário / Portador',
        external_payment_confirmed: true,
        notes: 'Pago no caixa principal da loja',
        payments: []
      },
      'Atendente',
      'user-1'
    );

    expect(delivered.status).toBe('ENTREGUE');
    expect(delivered.financial_status).toBe('PAGO');
    expect(delivered.paid_amount).toBe(80);
    expect(delivered.remaining_amount).toBe(0);
    expect(delivered.delivery_info?.notes).toContain('[Recebimento em outro sistema / PDV]');
    expect(delivered.delivery_info?.notes).toContain('Pago no caixa principal da loja');
    expect(AppStore.getActiveCashRegisters(tenantId)).toHaveLength(0);
    expect(AppStore.getPayments(tenantId)).toHaveLength(0);
  });

  it('Modo Somente Operacional (external_payment_mode=true) nunca abre caixa em pagamentos ou devoluções mesmo com cash_register_policy AUTO_OPEN', () => {
    const data = (AppStore as any).getStoreData();
    const srvVerif: Service = {
      id: 'srv-verif-ext-test',
      tenant_id: tenantId,
      name: 'Verificação',
      code: 'VERIFICACAO',
      default_price: 25,
      is_active: true
    };
    data.services = [srvRecarga, srvVerif];
    (AppStore as any).saveStoreData(data, false);

    // Simula configuração legada do cliente: Modo Somente Operacional marcado, política ainda em AUTO_OPEN
    AppStore.updateSettings(
      tenantId,
      { cash_register_policy: 'AUTO_OPEN', external_payment_mode: true },
      'Administrador'
    );

    const order = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: 'cust-1',
        opened_by: 'user-1',
        initial_payment: { amount: 80, payment_method: 'DINHEIRO' },
        items: [
          {
            model_id: modelBrother.id,
            internal_identifier: 'TN-003',
            services: [{ service_id: srvRecarga.id, quantity: 1, unit_price: 80 }]
          }
        ]
      },
      'Atendente'
    );

    // Mesmo com initial_payment, NÃO deve abrir caixa automaticamente
    expect(AppStore.getActiveCashRegisters(tenantId)).toHaveLength(0);

    // Simula troca de serviço gerando excedente e devolução da diferença (caso exato da OS #2026-000009)
    const adj = AppStore.adjustOrderItemServices({
      orderId: order.id,
      itemId: order.items![0].id,
      action: 'REPLACE',
      targetItemServiceId: order.items![0].services![0].id,
      newServiceId: srvVerif.id,
      reason: 'Cartucho só precisou de verificação',
      performedByName: 'Técnico'
    });
    expect(adj.overpaymentAmount).toBe(55);

    const refunded = AppStore.registerOrderOverpaymentRefund(
      order.id,
      adj.overpaymentAmount,
      'DINHEIRO',
      'Atendente',
      'user-1'
    );

    expect(refunded.paid_amount).toBe(25);
    expect(refunded.financial_status).toBe('PAGO');
    // Crucial: NÃO abriu caixa nem criou movimento de SANGRIA
    expect(AppStore.getActiveCashRegisters(tenantId)).toHaveLength(0);
  });

  it('assertCashRegisterAllowsPayment não bloqueia quando external_payment_mode=true mesmo com policy REQUIRE_OPEN', () => {
    AppStore.updateSettings(
      tenantId,
      { cash_register_policy: 'REQUIRE_OPEN', external_payment_mode: true },
      'Administrador'
    );

    expect(() => AppStore.assertCashRegisterAllowsPayment(tenantId, 'user-1')).not.toThrow();
    expect(AppStore.getActiveCashRegisters(tenantId)).toHaveLength(0);
  });
});

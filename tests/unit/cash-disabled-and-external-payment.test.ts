import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppStore } from '@/lib/store';
import { stripLegacyExternalDeliveryTag } from '@/lib/utils';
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
    expect(delivered.delivery_info?.notes).toBe('Pago no caixa principal da loja');
    expect(delivered.delivery_info?.notes).not.toContain('[Recebimento em outro sistema / PDV]');
    expect(AppStore.getActiveCashRegisters(tenantId)).toHaveLength(0);
    expect(AppStore.getPayments(tenantId)).toHaveLength(0);

    // Quando não há observação digitada na baixa externa, delivery_info.notes deve ficar undefined
    const orderNoNotes = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: 'cust-1',
        opened_by: 'user-1',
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
    const deliveredNoNotes = AppStore.deliverServiceOrder(
      orderNoNotes.id,
      {
        receiver_name: 'Cliente Direto',
        external_payment_confirmed: true,
        payments: []
      },
      'Atendente',
      'user-1'
    );
    expect(deliveredNoNotes.delivery_info?.notes).toBeUndefined();

    // Limpeza visual para OS históricas já salvas com a tag antiga
    expect(stripLegacyExternalDeliveryTag('[Recebimento em outro sistema / PDV]')).toBe('');
    expect(stripLegacyExternalDeliveryTag('[Recebimento em outro sistema / PDV] | Pago via Pix')).toBe('Pago via Pix');
    expect(stripLegacyExternalDeliveryTag('[Recebimento em outro sistema / PDV] | [Acréscimo: +R$ 10,00] | Obs real')).toBe('[Acréscimo: +R$ 10,00] | Obs real');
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

  it('persiste external_payment_method_mode (NONE / OPTIONAL / REQUIRED) e registra diff na auditoria', () => {
    const initial = AppStore.getSettings(tenantId);
    expect(initial.external_payment_method_mode).toBe('NONE');

    const opt = AppStore.updateSettings(
      tenantId,
      { external_payment_mode: true, external_payment_method_mode: 'OPTIONAL' },
      'Admin'
    );
    expect(opt.external_payment_method_mode).toBe('OPTIONAL');

    const req = AppStore.updateSettings(
      tenantId,
      { external_payment_mode: true, external_payment_method_mode: 'REQUIRED' },
      'Admin'
    );
    expect(req.external_payment_method_mode).toBe('REQUIRED');

    const logs = AppStore.getAuditLogs(tenantId);
    expect(logs.some(l => l.details.includes('Forma de pagamento na baixa externa (relatórios): Opcional'))).toBe(true);
    expect(logs.some(l => l.details.includes('Forma de pagamento na baixa externa (relatórios): Obrigatória'))).toBe(true);
  });

  it('baixa externa com OPTIONAL e forma anotada (única ou dividida) grava payments sem abrir caixa mesmo com AUTO_OPEN/REQUIRE_OPEN', () => {
    AppStore.updateSettings(
      tenantId,
      {
        cash_register_policy: 'REQUIRE_OPEN',
        external_payment_mode: true,
        external_payment_method_mode: 'OPTIONAL'
      },
      'Admin'
    );

    const order1 = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: 'cust-1',
        opened_by: 'user-1',
        items: [
          {
            model_id: modelBrother.id,
            internal_identifier: 'TN-EXT-1',
            services: [{ service_id: srvRecarga.id, quantity: 1, unit_price: 80 }]
          }
        ]
      },
      'Atendente'
    );

    // Opcional sem informar forma de pagamento -> conclui sem gravar payments
    const deliveredWithoutMethod = AppStore.deliverServiceOrder(
      order1.id,
      {
        receiver_name: 'Cliente Sem Forma',
        external_payment_confirmed: true,
        payments: []
      },
      'Atendente',
      'user-1'
    );
    expect(deliveredWithoutMethod.status).toBe('ENTREGUE');
    expect(deliveredWithoutMethod.financial_status).toBe('PAGO');
    expect(AppStore.getPayments(tenantId)).toHaveLength(0);
    expect(AppStore.getActiveCashRegisters(tenantId)).toHaveLength(0);

    const order2 = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: 'cust-1',
        opened_by: 'user-1',
        items: [
          {
            model_id: modelBrother.id,
            internal_identifier: 'TN-EXT-2',
            services: [{ service_id: srvRecarga.id, quantity: 1, unit_price: 80 }]
          }
        ]
      },
      'Atendente'
    );

    // Opcional informando pagamento dividido -> grava payments com nota externa e NÃO abre caixa
    const deliveredSplit = AppStore.deliverServiceOrder(
      order2.id,
      {
        receiver_name: 'Cliente Dividido',
        external_payment_confirmed: true,
        payments: [
          { payment_method: 'PIX', amount: 50 },
          { payment_method: 'CARTAO_DEBITO', amount: 30 }
        ]
      },
      'Atendente',
      'user-1'
    );
    expect(deliveredSplit.status).toBe('ENTREGUE');
    expect(deliveredSplit.financial_status).toBe('PAGO');
    expect(deliveredSplit.paid_amount).toBe(80);
    expect(deliveredSplit.remaining_amount).toBe(0);

    const recorded = AppStore.getPayments(tenantId);
    expect(recorded).toHaveLength(2);
    expect(recorded.map(p => `${p.payment_method}:${p.amount}`)).toEqual(['PIX:50', 'CARTAO_DEBITO:30']);
    expect(recorded.every(p => p.notes?.includes('baixa externa'))).toBe(true);
    expect(AppStore.getActiveCashRegisters(tenantId)).toHaveLength(0);
  });

  it('baixa externa com REQUIRED exige forma de pagamento quando há saldo > 0, mas libera cortesia/valor zerado e OS já quitada', () => {
    AppStore.updateSettings(
      tenantId,
      {
        cash_register_policy: 'DISABLED',
        external_payment_mode: true,
        external_payment_method_mode: 'REQUIRED'
      },
      'Admin'
    );

    const order = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: 'cust-1',
        opened_by: 'user-1',
        items: [
          {
            model_id: modelBrother.id,
            internal_identifier: 'TN-EXT-REQ-1',
            services: [{ service_id: srvRecarga.id, quantity: 1, unit_price: 80 }]
          }
        ]
      },
      'Atendente'
    );

    expect(() =>
      AppStore.deliverServiceOrder(
        order.id,
        {
          receiver_name: 'Cliente Teste',
          external_payment_confirmed: true,
          payments: []
        },
        'Atendente',
        'user-1'
      )
    ).toThrow('Informe a forma de pagamento para concluir a baixa desta OS.');

    const deliveredOk = AppStore.deliverServiceOrder(
      order.id,
      {
        receiver_name: 'Cliente Teste',
        external_payment_confirmed: true,
        payments: [{ payment_method: 'CARTAO_CREDITO', amount: 80 }]
      },
      'Atendente',
      'user-1'
    );
    expect(deliveredOk.status).toBe('ENTREGUE');
    expect(deliveredOk.financial_status).toBe('PAGO');
    expect(AppStore.getPayments(tenantId)).toHaveLength(1);
    expect(AppStore.getPayments(tenantId)[0].payment_method).toBe('CARTAO_CREDITO');

    // Cortesia / valor zerado não deve exigir forma de pagamento
    const zeroOrder = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: 'cust-1',
        opened_by: 'user-1',
        items: [
          {
            model_id: modelBrother.id,
            internal_identifier: 'TN-EXT-REQ-ZERO',
            services: [{ service_id: srvRecarga.id, quantity: 1, unit_price: 80 }]
          }
        ]
      },
      'Atendente'
    );
    const deliveredZero = AppStore.deliverServiceOrder(
      zeroOrder.id,
      {
        receiver_name: 'Cliente Cortesia',
        external_payment_confirmed: true,
        is_zero_value: true,
        apply_discount: 80,
        payments: []
      },
      'Atendente',
      'user-1'
    );
    expect(deliveredZero.status).toBe('ENTREGUE');
    expect(deliveredZero.total_amount).toBe(0);

    // OS já quitada adiantado não deve exigir nova forma de pagamento
    const prepaidOrder = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: 'cust-1',
        opened_by: 'user-1',
        initial_payment: { amount: 80, payment_method: 'PIX' },
        items: [
          {
            model_id: modelBrother.id,
            internal_identifier: 'TN-EXT-REQ-PAID',
            services: [{ service_id: srvRecarga.id, quantity: 1, unit_price: 80 }]
          }
        ]
      },
      'Atendente'
    );
    const deliveredPrepaid = AppStore.deliverServiceOrder(
      prepaidOrder.id,
      {
        receiver_name: 'Cliente Adiantado',
        external_payment_confirmed: true,
        payments: []
      },
      'Atendente',
      'user-1'
    );
    expect(deliveredPrepaid.status).toBe('ENTREGUE');
    expect(AppStore.getActiveCashRegisters(tenantId)).toHaveLength(0);
  });
});

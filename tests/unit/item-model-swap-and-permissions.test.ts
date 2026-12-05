import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppStore, DEFAULT_PERMISSION_GROUPS, MOCK_COMPANY_SUPREME } from '@/lib/store';
import { buildDeliveryOrderBreakdown } from '@/lib/delivery-summary';
import { buildOrderTimeline } from '@/lib/order-analysis';

describe('Permissões de Edição/Troca de Item, Troca de Modelo na OS e Serviços com Valor Ajustável', () => {
  const tenantId = MOCK_COMPANY_SUPREME.id;
  const memStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;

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
      location: {
        protocol: 'https:',
        hostname: 'agilos.supremeapps.com.br',
        origin: 'https://agilos.supremeapps.com.br'
      }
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

  it('1. Grupos padrão incluem permissões configuráveis edit_entry e change_item_model', () => {
    const adminGroup = DEFAULT_PERMISSION_GROUPS.find(g => g.default_role === 'ADMINISTRADOR');
    const attendantGroup = DEFAULT_PERMISSION_GROUPS.find(g => g.default_role === 'ATENDENTE');
    const techGroup = DEFAULT_PERMISSION_GROUPS.find(g => g.default_role === 'TECNICO');

    expect(adminGroup?.permissions.edit_entry).toBe(true);
    expect(adminGroup?.permissions.change_item_model).toBe(true);

    expect(attendantGroup?.permissions.edit_entry).toBe(false);
    expect(attendantGroup?.permissions.change_item_model).toBe(false);

    expect(techGroup?.permissions.edit_entry).toBe(false);
    expect(techGroup?.permissions.change_item_model).toBe(false);
  });

  it('2. AppStore.changeServiceOrderItemModel substitui modelo (ex.: 667 XL → 667 Normal), recalcula preços mantendo cortesia/valor livre e registra histórico & auditoria', () => {
    const cust = AppStore.addCustomer(
      { tenant_id: tenantId, name: 'Cliente Cartucho', phone: '11999990001' },
      'Atendente'
    );

    const srvRecarga = AppStore.addService(
      {
        tenant_id: tenantId,
        name: 'Recarga de Tinta',
        code: 'RECARGA_TINTA_TEST',
        default_price: 45,
        allow_courtesy: false,
        is_active: true
      },
      'Admin'
    );

    const srvVerificacao = AppStore.addService(
      {
        tenant_id: tenantId,
        name: 'Verificação Técnica',
        code: 'VERIF_TEST',
        default_price: 15,
        allow_courtesy: true,
        is_active: true
      },
      'Admin'
    );

    const srvLivre = AppStore.addService(
      {
        tenant_id: tenantId,
        name: 'Limpeza Especial (Sob Análise)',
        code: 'LIMPEZA_LIVRE',
        default_price: 99, // must be forced to 0
        allow_custom_price: true,
        is_active: true
      },
      'Admin'
    );

    expect(srvLivre.default_price).toBe(0);
    expect(srvLivre.allow_courtesy).toBe(false);

    const modelXL = AppStore.addModel(
      {
        tenant_id: tenantId,
        category_id: 'cat-cartucho',
        name: 'HP 667 Preto XL',
        service_prices: { [srvRecarga.id]: 65 },
        is_active: true
      },
      'Admin'
    );

    const modelNormal = AppStore.addModel(
      {
        tenant_id: tenantId,
        category_id: 'cat-cartucho',
        name: 'HP 667 Preto normal',
        service_prices: { [srvRecarga.id]: 35 },
        is_active: true
      },
      'Admin'
    );

    const order = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: cust.id,
        opened_by: 'u-atendente',
        opened_by_name: 'Atendente',
        items: [
          {
            model_id: modelXL.id,
            internal_identifier: '667-001',
            services: [
              { service_id: srvRecarga.id, quantity: 1, unit_price: 65 },
              { service_id: srvVerificacao.id, quantity: 1, unit_price: 15, is_courtesy: true },
              { service_id: srvLivre.id, quantity: 1, unit_price: 20 }
            ]
          }
        ]
      },
      'Atendente'
    );

    expect(order.total_amount).toBe(85); // 65 + 0 (cortesia) + 20 (valor livre)
    const itemId = order.items![0].id;

    // Tentativa para o mesmo modelo deve falhar
    expect(() =>
      AppStore.changeServiceOrderItemModel(order.id, itemId, {
        newModelId: modelXL.id,
        performedByName: 'Técnico João'
      })
    ).toThrow(/modelo diferente/);

    // Troca 667 XL → 667 normal com recálculo
    const swapped = AppStore.changeServiceOrderItemModel(order.id, itemId, {
      newModelId: modelNormal.id,
      reason: 'Verificado na pesagem — cartucho padrão',
      recalculatePrices: true,
      performedByName: 'Técnico João'
    });

    expect(swapped.item.model_id).toBe(modelNormal.id);
    expect(swapped.item.model?.name).toBe('HP 667 Preto normal');
    expect(swapped.item.total_amount).toBe(55); // 35 + 0 (cortesia) + 20 (valor livre preservado!)
    expect(swapped.order.total_amount).toBe(55);

    const recargaLine = swapped.item.services!.find(s => s.service_id === srvRecarga.id)!;
    const verifLine = swapped.item.services!.find(s => s.service_id === srvVerificacao.id)!;
    const livreLine = swapped.item.services!.find(s => s.service_id === srvLivre.id)!;
    expect(recargaLine.unit_price).toBe(35);
    expect(verifLine.is_courtesy).toBe(true);
    expect(verifLine.total_amount).toBe(0);
    expect(livreLine.unit_price).toBe(20); // não sobrescrito pela tabela do modelo

    const history = swapped.item.custom_field_values?.model_change_history;
    expect(Array.isArray(history)).toBe(true);
    expect(history).toHaveLength(1);
    expect(history[0].from_model_name).toBe('HP 667 Preto XL');
    expect(history[0].to_model_name).toBe('HP 667 Preto normal');
    expect(history[0].changed_by).toBe('Técnico João');
    expect(history[0].reason).toBe('Verificado na pesagem — cartucho padrão');

    // Troca de volta sem recalcular preços mantém total atual (55) e adiciona 2º registro
    const swappedNoRecalc = AppStore.changeServiceOrderItemModel(order.id, itemId, {
      newModelId: modelXL.id,
      recalculatePrices: false,
      performedByName: 'Técnico João'
    });
    expect(swappedNoRecalc.order.total_amount).toBe(55);
    expect(swappedNoRecalc.item.custom_field_values?.model_change_history).toHaveLength(2);

    const logs = AppStore.getAuditLogs(tenantId);
    const swapLogs = logs.filter(l => l.action === 'TROCA_MODELO_ITEM' && l.resource_id === itemId);
    expect(swapLogs).toHaveLength(2);
    expect(swapLogs[0].details).toContain('HP 667 Preto XL');

    // Timeline exibe evento legível
    const timeline = buildOrderTimeline(swappedNoRecalc.order, logs);
    expect(timeline.some(ev => ev.title === 'Modelo do item alterado')).toBe(true);

    // Após entrega não permite trocar modelo
    AppStore.deliverServiceOrder(order.id, { receiver_name: 'Cliente Cartucho' }, 'Atendente');
    expect(() =>
      AppStore.changeServiceOrderItemModel(order.id, itemId, {
        newModelId: modelNormal.id,
        performedByName: 'Técnico João'
      })
    ).toThrow(/entregue ou cancelada/);
  });

  it('3. Serviços com valor zerado ajustável (allow_custom_price) são mutuamente exclusivos com cortesia e permitem ajuste na abertura/baixa', () => {
    const cust = AppStore.addCustomer(
      { tenant_id: tenantId, name: 'Cliente Flex', phone: '11999990002' },
      'Atendente'
    );

    // Criação com ambos sinalizados prioriza allow_custom_price e força default_price = 0
    const created = AppStore.addService(
      {
        tenant_id: tenantId,
        name: 'Serviço Sob Orçamento',
        code: 'SOB_ORCAMENTO',
        default_price: 120,
        allow_courtesy: true,
        allow_custom_price: true,
        is_active: true
      },
      'Admin'
    );
    expect(created.allow_custom_price).toBe(true);
    expect(created.allow_courtesy).toBe(false);
    expect(created.default_price).toBe(0);
    expect(AppStore.getServicePriceForModel(created.id, 'any-model')).toBe(0);

    // Edição alternando para Cortesia desativa allow_custom_price
    const switchedToCourtesy = AppStore.updateService(
      created.id,
      { allow_courtesy: true, default_price: 50 },
      'Admin'
    );
    expect(switchedToCourtesy.allow_courtesy).toBe(true);
    expect(switchedToCourtesy.allow_custom_price).toBe(false);
    expect(switchedToCourtesy.default_price).toBe(50);

    // Alternando de volta para valor ajustável desativa allow_courtesy e zera default_price
    const switchedBackToCustom = AppStore.updateService(
      created.id,
      { allow_custom_price: true },
      'Admin'
    );
    expect(switchedBackToCustom.allow_custom_price).toBe(true);
    expect(switchedBackToCustom.allow_courtesy).toBe(false);
    expect(switchedBackToCustom.default_price).toBe(0);

    const model = AppStore.addModel(
      { tenant_id: tenantId, category_id: 'cat-geral', name: 'Equipamento Teste', is_active: true },
      'Admin'
    );

    const order = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: cust.id,
        opened_by: 'u-at',
        opened_by_name: 'Atendente',
        items: [
          {
            model_id: model.id,
            internal_identifier: 'EQ-01',
            services: [{ service_id: created.id, quantity: 1, unit_price: 0 }]
          }
        ]
      },
      'Atendente'
    );

    expect(order.total_amount).toBe(0);
    const srvLineId = order.items![0].services![0].id;

    // Verifica breakdown da entrega: mostra edição livre e não toggle de cortesia
    const catalog = AppStore.getServices(tenantId);
    const states = AppStore.getWorkflowStates(tenantId);
    const breakdownBefore = buildDeliveryOrderBreakdown(order, catalog, states);
    expect(breakdownBefore.items[0].services[0].allowCustomPriceEdit).toBe(true);
    expect(breakdownBefore.items[0].services[0].allowCourtesyToggle).toBe(false);

    // Ajuste do valor na hora do fechamento / baixa
    const updatedOrder = AppStore.updateOrderItemServicePrice(order.id, srvLineId, 85.5, 'Caixa Ana');
    expect(updatedOrder.total_amount).toBe(85.5);
    expect(updatedOrder.remaining_amount).toBe(85.5);
    expect(updatedOrder.financial_status).toBe('PENDENTE');
    expect(updatedOrder.items![0].services![0].unit_price).toBe(85.5);

    const logs = AppStore.getAuditLogs(tenantId);
    expect(logs.some(l => l.action === 'AJUSTE_VALOR_SERVICO' && l.resource_id === srvLineId)).toBe(true);

    const timeline = buildOrderTimeline(updatedOrder, logs);
    expect(timeline.some(ev => ev.title === 'Valor do serviço ajustado')).toBe(true);
  });
});

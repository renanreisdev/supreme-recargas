import { describe, it, expect, beforeEach } from 'vitest';
import { AppStore, MOCK_COMPANY_SUPREME } from '../../src/lib/store';

describe('Etapas Kanban Concluídas (stage_type === CONCLUIDO ou is_final === true)', () => {
  const tenantId = MOCK_COMPANY_SUPREME.id;
  let phoneSeq = 1000;

  beforeEach(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
    const comProblema = AppStore.getWorkflowStates(tenantId).find(s => s.code === 'COM_PROBLEMA');
    if (comProblema) {
      AppStore.updateWorkflowState(
        comProblema.id,
        { stage_type: 'EM_ANDAMENTO', is_final: false },
        'Setup Teste'
      );
    }
  });

  function setupCustomerAndModel() {
    const cat = AppStore.addCategory(
      {
        tenant_id: tenantId,
        name: 'Cartucho Fluxo Teste',
        slug: 'cartucho-fluxo-teste',
        is_active: true
      },
      'Admin'
    );
    const model = AppStore.addModel(
      {
        tenant_id: tenantId,
        category_id: cat.id,
        brand_id: 'brand-hp',
        name: 'HP 664 Colorido Teste',
        is_active: true
      },
      'Admin'
    );
    const customer = AppStore.addCustomer(
      {
        tenant_id: tenantId,
        name: 'Cliente Fluxo Kanban',
        phone: `(48) 99999-${String(++phoneSeq).padStart(4, '0')}`
      },
      'Admin'
    );
    return { model, customer };
  }

  it('1. Deve considerar etapa concluída se stage_type === CONCLUIDO mesmo com is_final = false, ou se is_final = true', () => {
    const states = AppStore.getWorkflowStates(tenantId);
    const comProblema = states.find(s => s.code === 'COM_PROBLEMA')!;
    expect(comProblema).toBeDefined();

    // Inicialmente COM_PROBLEMA é EM_ANDAMENTO e is_final = false
    expect(AppStore.isItemStatusCompleted(tenantId, 'COM_PROBLEMA')).toBe(false);
    expect(AppStore.isItemStatusCompleted(tenantId, 'EM_RECARGA')).toBe(false);
    expect(AppStore.isItemStatusCompleted(tenantId, 'FINALIZADO')).toBe(true);

    // Cliente marca stage_type = 'CONCLUIDO' mantendo is_final = false (cenário exato do print)
    AppStore.updateWorkflowState(
      comProblema.id,
      { stage_type: 'CONCLUIDO', is_final: false },
      'Admin'
    );
    expect(AppStore.isItemStatusCompleted(tenantId, 'COM_PROBLEMA')).toBe(true);

    // Ou is_final = true mesmo com stage_type = 'EM_ANDAMENTO'
    AppStore.updateWorkflowState(
      comProblema.id,
      { stage_type: 'EM_ANDAMENTO', is_final: true },
      'Admin'
    );
    expect(AppStore.isItemStatusCompleted(tenantId, 'COM_PROBLEMA')).toBe(true);

    // Voltando ambos para não concluído
    AppStore.updateWorkflowState(
      comProblema.id,
      { stage_type: 'EM_ANDAMENTO', is_final: false },
      'Admin'
    );
    expect(AppStore.isItemStatusCompleted(tenantId, 'COM_PROBLEMA')).toBe(false);
  });

  it('2. OS de 2 itens com 1 FINALIZADO e 1 em COM_PROBLEMA (CONCLUIDO, is_final=false) deve passar OS para PRONTA', () => {
    const comProblema = AppStore.getWorkflowStates(tenantId).find(s => s.code === 'COM_PROBLEMA')!;
    AppStore.updateWorkflowState(comProblema.id, { stage_type: 'CONCLUIDO', is_final: false }, 'Admin');

    const { model, customer } = setupCustomerAndModel();
    const order = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: customer.id,
        opened_by: 'usr-admin-01',
        opened_by_name: 'Atendente',
        items: [
          {
            model_id: model.id,
            internal_identifier: '7530',
            services: [{ service_id: 'srv-recarga-pt', unit_price: 25, quantity: 1 }]
          },
          {
            model_id: model.id,
            internal_identifier: '2048',
            services: [{ service_id: 'srv-recarga-pt', unit_price: 25, quantity: 1 }]
          }
        ]
      },
      'Atendente'
    );

    const item1 = order.items![0];
    const item2 = order.items![1];

    // Item 1 concluído, item 2 ainda em andamento -> OS deve ficar EM_ANDAMENTO
    AppStore.updateOrderItemStatus(item1.id, { status: 'FINALIZADO' }, 'Técnico');
    let refreshed = AppStore.getServiceOrders(tenantId).find(o => o.id === order.id)!;
    expect(refreshed.status).toBe('EM_ANDAMENTO');

    // Item 2 movido para COM_PROBLEMA (stage_type: CONCLUIDO, is_final: false) -> OS deve virar PRONTA
    AppStore.updateOrderItemStatus(item2.id, { status: 'COM_PROBLEMA' }, 'Técnico');
    refreshed = AppStore.getServiceOrders(tenantId).find(o => o.id === order.id)!;
    expect(refreshed.status).toBe('PRONTA');
  });

  it('3. OS de 1 item em ABERTA movido direto para COM_PROBLEMA (CONCLUIDO) deve transicionar ABERTA -> PRONTA', () => {
    const comProblema = AppStore.getWorkflowStates(tenantId).find(s => s.code === 'COM_PROBLEMA')!;
    AppStore.updateWorkflowState(comProblema.id, { stage_type: 'CONCLUIDO', is_final: false }, 'Admin');

    const { model, customer } = setupCustomerAndModel();
    const order = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: customer.id,
        opened_by: 'usr-admin-01',
        opened_by_name: 'Atendente',
        items: [
          {
            model_id: model.id,
            internal_identifier: '1595',
            services: [{ service_id: 'srv-recarga-pt', unit_price: 25, quantity: 1 }]
          }
        ]
      },
      'Atendente'
    );

    expect(order.status).toBe('ABERTA');

    AppStore.updateOrderItemStatus(order.items![0].id, { status: 'COM_PROBLEMA' }, 'Técnico');
    const refreshed = AppStore.getServiceOrders(tenantId).find(o => o.id === order.id)!;
    expect(refreshed.status).toBe('PRONTA');
  });

  it('4. Mover item de volta de etapa CONCLUIDO para EM_RECARGA deve reverter OS de PRONTA para EM_ANDAMENTO', () => {
    const comProblema = AppStore.getWorkflowStates(tenantId).find(s => s.code === 'COM_PROBLEMA')!;
    AppStore.updateWorkflowState(comProblema.id, { stage_type: 'CONCLUIDO', is_final: false }, 'Admin');

    const { model, customer } = setupCustomerAndModel();
    const order = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: customer.id,
        opened_by: 'usr-admin-01',
        opened_by_name: 'Atendente',
        items: [
          {
            model_id: model.id,
            internal_identifier: '0445',
            services: [{ service_id: 'srv-recarga-pt', unit_price: 25, quantity: 1 }]
          }
        ]
      },
      'Atendente'
    );

    const itemId = order.items![0].id;
    AppStore.updateOrderItemStatus(itemId, { status: 'COM_PROBLEMA' }, 'Técnico');
    expect(AppStore.getServiceOrders(tenantId).find(o => o.id === order.id)!.status).toBe('PRONTA');

    AppStore.updateOrderItemStatus(itemId, { status: 'EM_RECARGA' }, 'Técnico');
    expect(AppStore.getServiceOrders(tenantId).find(o => o.id === order.id)!.status).toBe('EM_ANDAMENTO');
  });

  it('5. Alterar etapa COM_PROBLEMA para CONCLUIDO deve reconciliar automaticamente OS existentes sem mexer em ENTREGUE/CANCELADA', () => {
    const comProblema = AppStore.getWorkflowStates(tenantId).find(s => s.code === 'COM_PROBLEMA')!;
    const { model, customer } = setupCustomerAndModel();

    // Cria OS enquanto COM_PROBLEMA ainda é EM_ANDAMENTO
    const activeOrder = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: customer.id,
        opened_by: 'usr-admin-01',
        opened_by_name: 'Atendente',
        items: [
          {
            model_id: model.id,
            internal_identifier: 'OS-17-A',
            services: [{ service_id: 'srv-recarga-pt', unit_price: 25, quantity: 1 }]
          },
          {
            model_id: model.id,
            internal_identifier: 'OS-17-B',
            services: [{ service_id: 'srv-recarga-pt', unit_price: 25, quantity: 1 }]
          }
        ]
      },
      'Atendente'
    );

    AppStore.updateOrderItemStatus(activeOrder.items![0].id, { status: 'FINALIZADO' }, 'Técnico');
    AppStore.updateOrderItemStatus(activeOrder.items![1].id, { status: 'COM_PROBLEMA' }, 'Técnico');
    expect(AppStore.getServiceOrders(tenantId).find(o => o.id === activeOrder.id)!.status).toBe('EM_ANDAMENTO');

    // Cria também uma OS já ENTREGUE que NÃO deve ser rebaixada nem alterada pela reconciliação
    const deliveredOrder = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: customer.id,
        opened_by: 'usr-admin-01',
        opened_by_name: 'Atendente',
        items: [
          {
            model_id: model.id,
            internal_identifier: 'OS-DEL-1',
            services: [{ service_id: 'srv-recarga-pt', unit_price: 25, quantity: 1 }]
          }
        ]
      },
      'Atendente'
    );
    AppStore.deliverServiceOrder(
      deliveredOrder.id,
      { receiver_name: 'Cliente Fluxo', payments: [{ payment_method: 'DINHEIRO', amount: 25 }] },
      'Atendente'
    );
    expect(AppStore.getServiceOrders(tenantId).find(o => o.id === deliveredOrder.id)!.status).toBe('ENTREGUE');

    // Agora altera a configuração da coluna COM_PROBLEMA para stage_type = CONCLUIDO (is_final: false)
    AppStore.updateWorkflowState(comProblema.id, { stage_type: 'CONCLUIDO', is_final: false }, 'Admin');

    // A OS já existente deve ter sido reconciliada automaticamente para PRONTA e a ENTREGUE preservada
    expect(AppStore.getServiceOrders(tenantId).find(o => o.id === activeOrder.id)!.status).toBe('PRONTA');
    expect(AppStore.getServiceOrders(tenantId).find(o => o.id === deliveredOrder.id)!.status).toBe('ENTREGUE');
  });
});

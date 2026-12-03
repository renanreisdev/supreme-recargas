import { describe, it, expect, beforeEach } from 'vitest';
import { AppStore } from '../../src/lib/store';
import {
  getVerdictLabel,
  isVerdictChargeWaived,
  normalizeTechnicalVerdicts,
  shouldWaiveChargeForVerdict
} from '../../src/lib/verdicts';

describe('Pareceres Técnicos com Isenção Automática de Cobrança (CID / Sem Reparo)', () => {
  const tenantId = 'comp-supreme-001';

  beforeEach(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
  });

  it('1. Deve normalizar pareceres legados (string[]) e novos (TechnicalVerdictOption[]) sem quebrar compatibilidade', () => {
    const normalized = normalizeTechnicalVerdicts([
      '100% OK / Concluído',
      { label: 'CID / Circuito Queimado', waive_charge: true },
      { label: '100% OK / Concluído', waive_charge: true }, // duplicado ignorado
      { label: 'Orçamento Reprovado', waive_charge: true }
    ]);

    expect(normalized).toEqual([
      { label: '100% OK / Concluído', waive_charge: false },
      { label: 'CID / Circuito Queimado', waive_charge: true },
      { label: 'Orçamento Reprovado', waive_charge: true }
    ]);

    expect(getVerdictLabel('CID')).toBe('CID');
    expect(isVerdictChargeWaived('CID')).toBe(false);
    expect(shouldWaiveChargeForVerdict(normalized, 'CID / Circuito Queimado')).toBe(true);
    expect(shouldWaiveChargeForVerdict(normalized, '100% OK / Concluído')).toBe(false);
  });

  it('2. Deve salvar pareceres com waive_charge configurável ao criar/editar categoria', () => {
    const created = AppStore.addCategory(
      {
        tenant_id: tenantId,
        name: 'Cartuchos Especiais',
        slug: 'cartuchos-especiais',
        technical_verdicts: [
          { label: 'Recarga Aprovada', waive_charge: false },
          { label: 'CID — Sem Cobrança', waive_charge: true }
        ],
        is_active: true
      },
      'Admin Teste'
    );

    expect(shouldWaiveChargeForVerdict(created.technical_verdicts, 'CID — Sem Cobrança')).toBe(true);
    expect(shouldWaiveChargeForVerdict(created.technical_verdicts, 'Recarga Aprovada')).toBe(false);

    const edited = AppStore.updateCategory(
      created.id,
      {
        technical_verdicts: [
          { label: 'Recarga Aprovada', waive_charge: false },
          { label: 'CID — Sem Cobrança', waive_charge: false },
          { label: 'Queimado Irrecuperável', waive_charge: true }
        ]
      },
      'Admin Teste'
    );

    expect(shouldWaiveChargeForVerdict(edited.technical_verdicts, 'CID — Sem Cobrança')).toBe(false);
    expect(shouldWaiveChargeForVerdict(edited.technical_verdicts, 'Queimado Irrecuperável')).toBe(true);
  });

  it('3. Deve zerar apenas o item com parecer CID numa OS de 2 itens e recalcular os totais da OS', () => {
    const cat = AppStore.addCategory(
      {
        tenant_id: tenantId,
        name: 'Cartucho Teste CID',
        slug: 'cartucho-teste-cid',
        technical_verdicts: [
          { label: '100% OK / Concluído', waive_charge: false },
          { label: 'CID / Circuito Queimado', waive_charge: true }
        ],
        is_active: true
      },
      'Admin'
    );

    const model = AppStore.addModel(
      {
        tenant_id: tenantId,
        category_id: cat.id,
        brand_id: 'brand-hp',
        name: 'HP 664 Preto Test',
        is_active: true
      },
      'Admin'
    );

    const customer = AppStore.addCustomer(
      {
        tenant_id: tenantId,
        name: 'Cliente Teste CID',
        phone: '11999999999'
      },
      'Admin'
    );
    const order = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: customer.id,
        opened_by: 'usr-admin-01',
        opened_by_name: 'Atendente',
        items: [
          {
            model_id: model.id,
            internal_identifier: 'CT-101',
            services: [
              { service_id: 'srv-recarga-pt', unit_price: 25, quantity: 1 }
            ]
          },
          {
            model_id: model.id,
            internal_identifier: 'CT-102',
            services: [
              { service_id: 'srv-recarga-pt', unit_price: 25, quantity: 1 },
              { service_id: 'srv-extra', unit_price: 10, quantity: 1, is_courtesy: true }
            ]
          }
        ]
      },
      'Atendente'
    );

    expect(order.total_amount).toBe(50);
    const item1 = order.items![0];
    const item2 = order.items![1];

    // Seleciona CID apenas no item 1
    AppStore.updateOrderItemStatus(
      item1.id,
      {
        status: 'FINALIZADO',
        result_code: 'CID / Circuito Queimado'
      },
      'Técnico Carlos'
    );

    const afterCid = AppStore.getServiceOrders(tenantId).find(o => o.id === order.id)!;
    expect(afterCid.items![0].total_amount).toBe(0);
    expect(afterCid.items![0].services![0].is_courtesy).toBe(true);
    expect(afterCid.items![0].services![0].total_amount).toBe(0);
    expect(afterCid.items![1].total_amount).toBe(25);
    expect(afterCid.total_amount).toBe(25);
    expect(afterCid.financial_status).toBe('PENDENTE');

    // Trocar parecer do item 1 de volta para 100% OK deve restaurar a cobrança de R$ 25,00
    AppStore.updateOrderItemStatus(
      item1.id,
      {
        status: 'FINALIZADO',
        result_code: '100% OK / Concluído'
      },
      'Técnico Carlos'
    );

    const afterRestore = AppStore.getServiceOrders(tenantId).find(o => o.id === order.id)!;
    expect(afterRestore.items![0].total_amount).toBe(25);
    expect(afterRestore.items![0].services![0].is_courtesy).toBe(false);
    expect(afterRestore.total_amount).toBe(50);

    // Seleciona CID no item 2 também + item 1 -> OS inteira fica R$ 0,00 (ISENTO) e cortesia prévia manual do item 2 permanece preservada ao restaurar item 2
    AppStore.updateOrderItemStatus(item1.id, { result_code: 'CID / Circuito Queimado' }, 'Técnico');
    AppStore.updateOrderItemStatus(item2.id, { result_code: 'CID / Circuito Queimado' }, 'Técnico');

    const fullZero = AppStore.getServiceOrders(tenantId).find(o => o.id === order.id)!;
    expect(fullZero.total_amount).toBe(0);
    expect(fullZero.remaining_amount).toBe(0);
    expect(fullZero.financial_status).toBe('ISENTO');

    // Restaurar apenas item 2: serviço principal volta para R$ 25,00, mas cortesia manual prévia continua R$ 0,00!
    AppStore.updateOrderItemStatus(item2.id, { result_code: '100% OK / Concluído' }, 'Técnico');
    const restoredItem2 = AppStore.getServiceOrders(tenantId).find(o => o.id === order.id)!;
    expect(restoredItem2.items![1].services![0].total_amount).toBe(25);
    expect(restoredItem2.items![1].services![1].is_courtesy).toBe(true);
    expect(restoredItem2.items![1].services![1].total_amount).toBe(0);
    expect(restoredItem2.total_amount).toBe(25);
  });
});

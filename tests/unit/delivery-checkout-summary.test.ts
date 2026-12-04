import { describe, it, expect } from 'vitest';
import { buildDeliveryOrderBreakdown, extractShortVerdictLabel } from '@/lib/delivery-summary';
import { Service, ServiceOrder, WorkflowState } from '@/types';

describe('Resumo de Itens e Valores na Baixa de OS (delivery-summary)', () => {
  const tenantId = 'b2000000-0000-0000-0000-000000000001';

  const catalogServices: Service[] = [
    {
      id: 'srv-recarga-pt',
      tenant_id: tenantId,
      name: 'Recarga Preto',
      code: 'RECARGA_PT',
      default_price: 25,
      allow_courtesy: true,
      is_active: true
    },
    {
      id: 'srv-recarga-col',
      tenant_id: tenantId,
      name: 'Recarga Colorida',
      code: 'RECARGA_COL',
      default_price: 30,
      allow_courtesy: false,
      is_active: true
    },
    {
      id: 'srv-limpeza',
      tenant_id: tenantId,
      name: 'Limpeza / Desentupimento',
      code: 'LIMPEZA',
      default_price: 10,
      allow_courtesy: true,
      is_active: true
    }
  ];

  const workflowStates: WorkflowState[] = [
    {
      id: 'st-fin',
      tenant_id: tenantId,
      workflow_id: 'wf-1',
      code: 'FINALIZADO',
      name: 'Pronto',
      color: 'emerald',
      stage_type: 'CONCLUIDO',
      sort_order: 8,
      is_initial: false,
      is_final: true
    },
    {
      id: 'st-prob',
      tenant_id: tenantId,
      workflow_id: 'wf-1',
      code: 'COM_PROBLEMA',
      name: 'Com Problema',
      color: 'rose',
      stage_type: 'CONCLUIDO',
      sort_order: 10,
      is_initial: false,
      is_final: false
    }
  ];

  it('1. Classifica corretamente itens cobrados, cortesia manual, isentos por parecer (CID) e cancelados', () => {
    const order: ServiceOrder = {
      id: 'ord-17',
      tenant_id: tenantId,
      order_number: '2026-000017',
      order_sequence: 17,
      order_year: 2026,
      customer_id: 'cust-1',
      opened_by: 'usr-1',
      opened_at: '2026-12-03T16:55:00Z',
      status: 'PRONTA',
      financial_status: 'PENDENTE',
      subtotal_amount: 50,
      discount_amount: 0,
      surcharge_amount: 0,
      total_amount: 50,
      paid_amount: 0,
      remaining_amount: 50,
      tracking_token: 'TRK17',
      created_at: '2026-12-03T16:55:00Z',
      items: [
        {
          id: 'it-1',
          tenant_id: tenantId,
          service_order_id: 'ord-17',
          model_id: 'mod-1',
          model: { id: 'mod-1', tenant_id: tenantId, category_id: 'cat-1', name: 'HP 664 Preto', is_active: true },
          item_index: 1,
          internal_identifier: '7530',
          current_state_id: 'st-fin',
          status: 'FINALIZADO',
          result_code: '100% OK / Aprovado',
          subtotal_amount: 25,
          discount_amount: 0,
          total_amount: 25,
          received_at: '2026-12-03T16:55:00Z',
          created_at: '2026-12-03T16:55:00Z',
          updated_at: '2026-12-03T16:55:00Z',
          services: [
            {
              id: 'isrv-1',
              tenant_id: tenantId,
              service_order_item_id: 'it-1',
              service_id: 'srv-recarga-pt',
              service_name: 'Recarga Preto',
              quantity: 1,
              unit_price: 25,
              discount_amount: 0,
              surcharge_amount: 0,
              total_amount: 25,
              status: 'CONCLUIDO'
            }
          ]
        },
        {
          id: 'it-2',
          tenant_id: tenantId,
          service_order_id: 'ord-17',
          model_id: 'mod-2',
          model: { id: 'mod-2', tenant_id: tenantId, category_id: 'cat-1', name: 'HP 664 Colorido', is_active: true },
          item_index: 2,
          internal_identifier: '2048',
          current_state_id: 'st-prob',
          status: 'COM_PROBLEMA',
          result_code: 'CID / Circuito Queimado',
          subtotal_amount: 0,
          discount_amount: 30,
          total_amount: 0,
          received_at: '2026-12-03T16:55:00Z',
          created_at: '2026-12-03T16:55:00Z',
          updated_at: '2026-12-03T16:55:00Z',
          services: [
            {
              id: 'isrv-2',
              tenant_id: tenantId,
              service_order_item_id: 'it-2',
              service_id: 'srv-recarga-col',
              service_name: 'Recarga Colorida',
              quantity: 1,
              unit_price: 30,
              discount_amount: 30,
              surcharge_amount: 0,
              total_amount: 0,
              is_courtesy: true,
              field_data: {
                is_courtesy: true,
                waived_by_verdict: 'CID / Circuito Queimado'
              },
              status: 'CONCLUIDO'
            }
          ]
        },
        {
          id: 'it-3',
          tenant_id: tenantId,
          service_order_id: 'ord-17',
          model_id: 'mod-3',
          model: { id: 'mod-3', tenant_id: tenantId, category_id: 'cat-1', name: 'HP 667 Preto', is_active: true },
          item_index: 3,
          internal_identifier: '4109',
          current_state_id: 'st-fin',
          status: 'FINALIZADO',
          subtotal_amount: 25,
          discount_amount: 10,
          total_amount: 25,
          received_at: '2026-12-03T16:55:00Z',
          created_at: '2026-12-03T16:55:00Z',
          updated_at: '2026-12-03T16:55:00Z',
          services: [
            {
              id: 'isrv-3',
              tenant_id: tenantId,
              service_order_item_id: 'it-3',
              service_id: 'srv-recarga-pt',
              service_name: 'Recarga Preto',
              quantity: 1,
              unit_price: 25,
              discount_amount: 0,
              surcharge_amount: 0,
              total_amount: 25,
              status: 'CONCLUIDO'
            },
            {
              id: 'isrv-4',
              tenant_id: tenantId,
              service_order_item_id: 'it-3',
              service_id: 'srv-limpeza',
              service_name: 'Limpeza / Desentupimento',
              quantity: 1,
              unit_price: 10,
              discount_amount: 10,
              surcharge_amount: 0,
              total_amount: 0,
              is_courtesy: true,
              status: 'CONCLUIDO'
            },
            {
              id: 'isrv-5',
              tenant_id: tenantId,
              service_order_item_id: 'it-3',
              service_id: 'srv-limpeza',
              service_name: 'Verificação Prévia',
              quantity: 1,
              unit_price: 15,
              discount_amount: 0,
              surcharge_amount: 0,
              total_amount: 0,
              status: 'CANCELADO'
            }
          ]
        }
      ]
    };

    const result = buildDeliveryOrderBreakdown(order, catalogServices, workflowStates);

    expect(result.items).toHaveLength(3);
    expect(result.chargedCount).toBe(2);
    expect(result.courtesyCount).toBe(1);
    expect(result.verdictWaivedCount).toBe(1);
    expect(result.cancelledCount).toBe(1);
    expect(result.chargedSubtotal).toBe(50);
    expect(result.waivedTotal).toBe(40);

    // Item 1
    expect(result.items[0].stageLabel).toBe('Pronto');
    expect(result.items[0].stageColor).toBe('emerald');
    expect(result.items[0].services[0].kind).toBe('CHARGED');
    expect(result.items[0].services[0].allowCourtesyToggle).toBe(true);

    // Item 2 (CID — isento pelo parecer não pode ser revertido como cortesia manual)
    expect(result.items[1].stageLabel).toBe('Com Problema');
    expect(result.items[1].stageColor).toBe('rose');
    expect(result.items[1].services[0].kind).toBe('VERDICT_WAIVED');
    expect(result.items[1].services[0].grossAmount).toBe(30);
    expect(result.items[1].services[0].finalAmount).toBe(0);
    expect(result.items[1].services[0].allowCourtesyToggle).toBe(false);
    expect(extractShortVerdictLabel(result.items[1].services[0].waivedByVerdict)).toBe('CID');

    // Item 3 (1 cobrado + 1 cortesia manual + 1 cancelado)
    expect(result.items[2].services[0].kind).toBe('CHARGED');
    expect(result.items[2].services[1].kind).toBe('COURTESY');
    expect(result.items[2].services[1].allowCourtesyToggle).toBe(true);
    expect(result.items[2].services[2].kind).toBe('CANCELLED');
  });
});

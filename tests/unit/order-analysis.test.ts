import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  buildOrderTimeline,
  collectOrderPayments,
  extractItemWeightMetrics,
  mergeOrderTimelineLogs
} from '@/lib/order-analysis';
import { AppStore } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { AuditLog, Payment, ServiceOrder, ServiceOrderItem } from '@/types';

const baseOrder: ServiceOrder = {
  id: 'os-100',
  tenant_id: 'tenant-1',
  order_number: '2026-000142',
  order_sequence: 142,
  order_year: 2026,
  customer_id: 'cust-1',
  opened_by: 'user-1',
  opened_by_name: 'Ana Paula',
  opened_at: '2026-12-04T09:15:00.000Z',
  status: 'ENTREGUE',
  financial_status: 'PAGO',
  subtotal_amount: 125,
  discount_amount: 0,
  surcharge_amount: 0,
  total_amount: 125,
  paid_amount: 125,
  remaining_amount: 0,
  tracking_token: 'trk-142',
  delivered_at: '2026-12-04T14:40:00.000Z',
  delivery_info: {
    delivered_at: '2026-12-04T14:40:00.000Z',
    delivered_by: 'user-1',
    delivered_by_name: 'Ana Paula',
    receiver_name: 'João Carlos'
  },
  created_at: '2026-12-04T09:15:00.000Z',
  items: [
    {
      id: 'item-1',
      tenant_id: 'tenant-1',
      service_order_id: 'os-100',
      model_id: 'model-1',
      item_index: 1,
      internal_identifier: 'SN-8842',
      current_state_id: 'st-final',
      status: 'CONCLUIDO',
      subtotal_amount: 35,
      discount_amount: 0,
      total_amount: 35,
      received_at: '2026-12-04T09:15:00.000Z',
      created_at: '2026-12-04T09:15:00.000Z',
      updated_at: '2026-12-04T11:20:00.000Z'
    }
  ]
};

describe('Utilitários de Análise Completa da OS (Raio-X)', () => {
  it('1. extractItemWeightMetrics extrai pesagem de custom_field_values, services[].field_data e retorna null quando ausente', () => {
    const itemFromCustomFields: ServiceOrderItem = {
      ...(baseOrder.items![0]),
      custom_field_values: { input_weight_grams: 28.5, output_weight_grams: 36.2 }
    };
    expect(extractItemWeightMetrics(itemFromCustomFields)).toEqual({
      inputWeight: 28.5,
      outputWeight: 36.2,
      deltaGrams: 7.7
    });

    const itemFromServiceFieldData: ServiceOrderItem = {
      ...(baseOrder.items![0]),
      custom_field_values: {},
      services: [
        {
          id: 'is-1',
          tenant_id: 'tenant-1',
          service_order_item_id: 'item-1',
          service_id: 'srv-1',
          quantity: 1,
          unit_price: 35,
          discount_amount: 0,
          surcharge_amount: 0,
          total_amount: 35,
          status: 'CONCLUIDO',
          field_data: { input_weight: '30.0', output_weight: 35.4 }
        }
      ]
    };
    expect(extractItemWeightMetrics(itemFromServiceFieldData)).toEqual({
      inputWeight: 30,
      outputWeight: 35.4,
      deltaGrams: 5.4
    });

    expect(extractItemWeightMetrics(baseOrder.items![0])).toBeNull();
  });

  it('2. collectOrderPayments mescla order.payments com pagamentos do tenant, remove duplicados e ordena cronologicamente', () => {
    const embedded: Payment = {
      id: 'pay-2',
      tenant_id: 'tenant-1',
      service_order_id: 'os-100',
      amount: 90,
      payment_method: 'PIX',
      received_by: 'user-1',
      received_by_name: 'Ana Paula',
      paid_at: '2026-12-04T14:40:00.000Z',
      created_at: '2026-12-04T14:40:00.000Z'
    };

    const tenantPayments: Payment[] = [
      embedded, // duplicado
      {
        id: 'pay-1',
        tenant_id: 'tenant-1',
        service_order_id: 'os-100',
        amount: 35,
        payment_method: 'DINHEIRO',
        received_by: 'user-1',
        received_by_name: 'Ana Paula',
        paid_at: '2026-12-04T09:16:00.000Z',
        created_at: '2026-12-04T09:16:00.000Z'
      },
      {
        id: 'pay-other-os',
        tenant_id: 'tenant-1',
        service_order_id: 'os-999',
        amount: 500,
        payment_method: 'PIX',
        received_by: 'user-1',
        paid_at: '2026-12-04T10:00:00.000Z',
        created_at: '2026-12-04T10:00:00.000Z'
      }
    ];

    const result = collectOrderPayments({ ...baseOrder, payments: [embedded] }, tenantPayments);
    expect(result).toHaveLength(2);
    expect(result.map(p => p.id)).toEqual(['pay-1', 'pay-2']);
  });

  it('3. buildOrderTimeline filtra logs relacionados por OS, item ou número e sintetiza abertura/entrega quando ausentes', () => {
    const logs: AuditLog[] = [
      {
        id: 'log-unrelated',
        tenant_id: 'tenant-1',
        action: 'CRIACAO_ORDEM_SERVICO',
        resource: 'service_orders',
        resource_id: 'os-other',
        details: 'OS 2026-000999',
        created_at: '2026-12-04T08:00:00.000Z'
      },
      {
        id: 'log-item-diag',
        tenant_id: 'tenant-1',
        user_name: 'Carlos Lima',
        action: 'DIAGNOSTICO_TECNICO',
        resource: 'service_order_items',
        resource_id: 'item-1',
        details: 'Parecer Recarregado OK e peso saída 36.2g',
        created_at: '2026-12-04T11:05:00.000Z'
      },
      {
        id: 'log-tech-assign',
        tenant_id: 'tenant-1',
        user_name: 'Ana Paula',
        action: 'ATRIBUICAO_TECNICO',
        resource: 'service_orders',
        details: 'Técnico Carlos atribuído na OS 2026-000142',
        created_at: '2026-12-04T09:30:00.000Z'
      }
    ];

    const timeline = buildOrderTimeline(baseOrder, logs);
    // Deve conter: abertura sintética (09:15), atribuição (09:30), diagnóstico (11:05), entrega sintética (14:40)
    expect(timeline.map(e => e.title)).toEqual([
      'OS aberta',
      'Técnico atribuído',
      'Diagnóstico e bancada',
      'Entregue e baixada'
    ]);
    expect(timeline.map(e => e.tone)).toEqual(['blue', 'purple', 'amber', 'emerald']);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('4. mergeOrderTimelineLogs mescla logs remotos da RPC com logs locais sem duplicar e buildOrderTimeline reconhece service_order_item_services e novas ações', () => {
    const orderWithServices: ServiceOrder = {
      ...baseOrder,
      items: [
        {
          ...(baseOrder.items![0]),
          services: [
            {
              id: 'srv-item-77',
              tenant_id: 'tenant-1',
              service_order_item_id: 'item-1',
              service_id: 'srv-1',
              quantity: 1,
              unit_price: 35,
              discount_amount: 0,
              surcharge_amount: 0,
              total_amount: 35,
              status: 'CONCLUIDO'
            }
          ]
        }
      ]
    };

    const remoteLogs: AuditLog[] = [
      {
        id: 'log-open',
        tenant_id: 'tenant-1',
        user_name: 'Ana Paula',
        action: 'CRIACAO_ORDEM_SERVICO',
        resource: 'service_orders',
        resource_id: 'os-100',
        details: 'OS 2026-000142 aberta',
        created_at: '2026-12-04T09:15:00.000Z'
      },
      {
        id: 'log-srv-courtesy',
        tenant_id: 'tenant-1',
        user_name: 'Ana Paula',
        action: 'CORTESIA_SERVICO',
        resource: 'service_order_item_services',
        resource_id: 'srv-item-77',
        details: 'Cortesia aplicada',
        created_at: '2026-12-04T10:00:00.000Z'
      },
      {
        id: 'log-quality-accept',
        tenant_id: 'tenant-1',
        user_name: 'Cliente (Portal Público)',
        action: 'ACEITE_QUALIDADE_CLIENTE',
        resource: 'service_order_items',
        resource_id: 'item-1',
        details: 'Cliente aceitou qualidade',
        created_at: '2026-12-04T12:00:00.000Z'
      }
    ];

    const localOptimisticLogs: AuditLog[] = [
      remoteLogs[0], // duplicado do cache local
      {
        id: 'log-quality-reject',
        tenant_id: 'tenant-1',
        user_name: 'Cliente (Portal Público)',
        action: 'RECUSA_QUALIDADE_CLIENTE',
        resource: 'service_order_items',
        resource_id: 'item-1',
        details: 'Cliente recusou qualidade',
        created_at: '2026-12-04T12:30:00.000Z'
      }
    ];

    // Cenário Balcão: cache local vazio, apenas retorno da RPC
    const balcaoMerged = mergeOrderTimelineLogs(remoteLogs, []);
    expect(balcaoMerged).toHaveLength(3);

    // Mesclado com log local otimista sem duplicar id='log-open'
    const merged = mergeOrderTimelineLogs(remoteLogs, localOptimisticLogs);
    expect(merged).toHaveLength(4);

    const timeline = buildOrderTimeline(orderWithServices, merged);
    expect(timeline.map(e => e.title)).toEqual([
      'OS aberta',
      'Cortesia atualizada',
      'Qualidade aprovada pelo cliente',
      'Qualidade recusada pelo cliente',
      'Entregue e baixada'
    ]);
    expect(timeline.map(e => e.tone)).toEqual(['blue', 'amber', 'emerald', 'rose', 'emerald']);
  });

  it('5. AppStore.fetchServiceOrderTimelineAsync chama RPC get_service_order_timeline e trata falhas com segurança', async () => {
    const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValue({
      data: [
        {
          id: 'tl-1',
          tenant_id: 'tenant-1',
          action: 'DIAGNOSTICO_TECNICO',
          resource: 'service_order_items',
          resource_id: 'item-1',
          user_name: 'Técnico João',
          details: 'OS #2026-000142 - Teste OK',
          created_at: '2026-12-04T11:00:00.000Z'
        }
      ],
      error: null
    } as any);

    const logs = await AppStore.fetchServiceOrderTimelineAsync('os-100');
    expect(rpcSpy).toHaveBeenCalledWith('get_service_order_timeline', { p_order_id: 'os-100' });
    expect(logs).toHaveLength(1);
    expect(logs[0].action).toBe('DIAGNOSTICO_TECNICO');
    expect(logs[0].user_name).toBe('Técnico João');

    rpcSpy.mockResolvedValueOnce({ data: null, error: { message: 'forbidden' } } as any);
    expect(await AppStore.fetchServiceOrderTimelineAsync('os-100')).toEqual([]);
  });

  it('6. Migration 0035 define RPC SECURITY DEFINER restrita à OS do tenant e sem relaxar RLS de audit_logs', () => {
    const sql = fs.readFileSync(
      path.join(process.cwd(), 'supabase', 'migrations', '0035_service_order_timeline_rpc.sql'),
      'utf8'
    );
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.get_service_order_timeline(p_order_id UUID)');
    expect(sql).toContain('SECURITY DEFINER');
    expect(sql).toContain("al.resource::TEXT IN ('service_orders', 'service_order_items', 'service_order_item_services')");
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.get_service_order_timeline(UUID) FROM PUBLIC, anon;');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.get_service_order_timeline(UUID) TO authenticated;');
    expect(sql).not.toContain('ALTER POLICY');
    expect(sql).not.toContain('audit_logs_select_authorized');
  });
});

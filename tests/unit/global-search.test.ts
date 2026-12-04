import { describe, it, expect } from 'vitest';
import { matchesServiceOrderSearch, normalizeSearchText } from '@/lib/search-utils';
import { ServiceOrder } from '@/types';

describe('Busca Global e ao Digitar (search-utils)', () => {
  const sampleOrder: ServiceOrder = {
    id: 'ord-search-1',
    tenant_id: 'b2000000-0000-0000-0000-000000000001',
    order_number: '2026-000042',
    order_sequence: 42,
    order_year: 2026,
    customer_id: 'cust-1',
    customer: {
      id: 'cust-1',
      tenant_id: 'b2000000-0000-0000-0000-000000000001',
      internal_code: 10,
      name: 'João Antônio Conceição',
      phone: '(48) 99988-7766',
      document: '123.456.789-00',
      created_at: '2026-12-01T10:00:00Z'
    },
    opened_by: 'usr-1',
    opened_at: '2026-12-01T10:00:00Z',
    status: 'EM_ANDAMENTO',
    financial_status: 'PENDENTE',
    subtotal_amount: 50,
    discount_amount: 0,
    surcharge_amount: 0,
    total_amount: 50,
    paid_amount: 0,
    remaining_amount: 50,
    tracking_token: 'TRK42',
    notes: 'Entregar na portaria após 14h',
    delivery_info: {
      delivered_by: 'usr-1',
      delivered_by_name: 'Renan',
      receiver_name: 'Maria',
      delivered_at: '2026-12-02T10:00:00Z',
      notes: 'Retirado pelo irmão José'
    },
    items: [
      {
        id: 'item-1',
        tenant_id: 'b2000000-0000-0000-0000-000000000001',
        service_order_id: 'ord-search-1',
        model_id: 'mod-1',
        model: {
          id: 'mod-1',
          tenant_id: 'b2000000-0000-0000-0000-000000000001',
          category_id: 'cat-1',
          name: 'HP 664 Preto XL',
          is_active: true
        },
        item_index: 1,
        internal_identifier: 'SN-8841',
        current_state_id: 'st-1',
        status: 'EM_RECARGA',
        subtotal_amount: 50,
        discount_amount: 0,
        total_amount: 50,
        received_at: '2026-12-01T10:00:00Z',
        created_at: '2026-12-01T10:00:00Z',
        updated_at: '2026-12-01T10:00:00Z'
      }
    ],
    created_at: '2026-12-01T10:00:00Z'
  };

  it('1. normalizeSearchText remove acentos, espaços extras e normaliza para minúsculas', () => {
    expect(normalizeSearchText('  João Conceição  ')).toBe('joao conceicao');
    expect(normalizeSearchText(null)).toBe('');
    expect(normalizeSearchText(undefined)).toBe('');
  });

  it('2. matchesServiceOrderSearch retorna true quando a busca é limpa ou vazia para restaurar todos os itens', () => {
    expect(matchesServiceOrderSearch(sampleOrder, '')).toBe(true);
    expect(matchesServiceOrderSearch(sampleOrder, '   ')).toBe(true);
  });

  it('3. matchesServiceOrderSearch encontra por OS, nome sem acento, telefone, CPF/CNPJ, observações, entrega, serial e modelo', () => {
    expect(matchesServiceOrderSearch(sampleOrder, '000042')).toBe(true);
    expect(matchesServiceOrderSearch(sampleOrder, 'joao antonio')).toBe(true);
    expect(matchesServiceOrderSearch(sampleOrder, '99988')).toBe(true);
    expect(matchesServiceOrderSearch(sampleOrder, '123.456')).toBe(true);
    expect(matchesServiceOrderSearch(sampleOrder, 'portaria')).toBe(true);
    expect(matchesServiceOrderSearch(sampleOrder, 'irmao jose')).toBe(true);
    expect(matchesServiceOrderSearch(sampleOrder, 'sn-8841')).toBe(true);
    expect(matchesServiceOrderSearch(sampleOrder, '664 preto')).toBe(true);
    expect(matchesServiceOrderSearch(sampleOrder, 'inexistente-xyz')).toBe(false);
  });
});

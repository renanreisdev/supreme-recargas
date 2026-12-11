import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  createDefaultNewOrderItem,
  mergeInitialNewOrderItems,
  type NewOrderItemInput
} from '@/lib/new-order-items';
import type { ItemCategory, Service } from '@/types';

const ROOT = process.cwd();

describe('Preservação de itens em Nova OS durante supreme_store_updated', () => {
  const categories: ItemCategory[] = [
    {
      id: 'cat-1',
      tenant_id: 't-1',
      name: 'Cartucho Jato de Tinta',
      slug: 'cartucho',
      identifier_label: 'Nº de Série',
      checklist_items: ['Teste de Chip', 'Cabeça de Impressão'],
      is_active: true
    }
  ];

  const services: Service[] = [
    {
      id: 'srv-1',
      tenant_id: 't-1',
      name: 'Recarga de Tinta',
      code: 'REC',
      default_price: 25,
      is_active: true,
      created_at: ''
    },
    {
      id: 'srv-2',
      tenant_id: 't-1',
      name: 'Desentupimento',
      code: 'DES',
      default_price: 15,
      is_active: true,
      created_at: ''
    }
  ];

  it('1. Inicializa 1 item padrão apenas quando prevItems está vazio', () => {
    const initialized = mergeInitialNewOrderItems([], categories, services);
    expect(initialized).toHaveLength(1);
    expect(initialized[0].id).toBe('1');
    expect(initialized[0].category_id).toBe('cat-1');
    expect(initialized[0].checklist).toEqual([
      { item: 'Teste de Chip', checked: false },
      { item: 'Cabeça de Impressão', checked: false }
    ]);
    expect(initialized[0].services[0].selected).toBe(true);
    expect(initialized[0].services[1].selected).toBe(false);
  });

  it('2. Preserva integralmente itens já preenchidos quando ocorre atualização em segundo plano do store', () => {
    const filledItems: NewOrderItemInput[] = [
      {
        ...createDefaultNewOrderItem(categories[0], services, '1'),
        model_id: 'mod-hp-664',
        internal_identifier: '8662',
        reported_issue: 'Falhando preto',
        input_weight_grams: 32.5
      },
      {
        ...createDefaultNewOrderItem(categories[0], services, 'item-2'),
        model_id: 'mod-hp-667',
        internal_identifier: '7347',
        accessories: 'Caixa plástica'
      }
    ];

    const result = mergeInitialNewOrderItems(filledItems, categories, services);
    // Deve retornar exatamente a mesma referência, sem zerar nem sobrescrever nada
    expect(result).toBe(filledItems);
    expect(result).toHaveLength(2);
    expect(result[0].model_id).toBe('mod-hp-664');
    expect(result[0].internal_identifier).toBe('8662');
    expect(result[0].input_weight_grams).toBe(32.5);
    expect(result[1].model_id).toBe('mod-hp-667');
    expect(result[1].internal_identifier).toBe('7347');
    expect(result[1].accessories).toBe('Caixa plástica');
  });

  it('3. Regressão estática: src/app/entradas/nova/page.tsx não pode usar closure stale if (items.length === 0) em loadData', () => {
    const src = fs.readFileSync(
      path.join(ROOT, 'src', 'app', 'entradas', 'nova', 'page.tsx'),
      'utf8'
    );
    expect(src).not.toMatch(/if\s*\(\s*items\.length\s*===\s*0/);
    expect(src).toContain('setItems(prevItems => mergeInitialNewOrderItems(prevItems, cats, srvs))');
  });
});

import { describe, it, expect } from 'vitest';
import {
  buildPriceAdjustmentReportCsv,
  buildPriceAdjustmentReportData,
  buildPriceAdjustmentReportHtml
} from '@/lib/price-adjustment-report';
import { Brand, ItemCategory, ItemModel, PriceAdjustmentChangeItem, Service } from '@/types';

describe('Relatório de Mudanças de Preços da Grade', () => {
  const tenantId = 'tenant-report-1';

  const categories: ItemCategory[] = [
    { id: 'cat-cartucho', tenant_id: tenantId, name: 'Cartucho de Tinta', slug: 'cartucho', is_active: true },
    { id: 'cat-toner', tenant_id: tenantId, name: 'Toner', slug: 'toner', is_active: true }
  ];

  const brands: Brand[] = [
    { id: 'brand-hp', tenant_id: tenantId, name: 'HP', slug: 'hp', is_active: true },
    { id: 'brand-brother', tenant_id: tenantId, name: 'Brother', slug: 'brother', is_active: true }
  ];

  const services: Service[] = [
    {
      id: 'srv-recarga',
      tenant_id: tenantId,
      name: 'Recarga de Tinta',
      code: 'RECARGA',
      default_price: 25,
      allow_custom_price: false,
      category_ids: ['cat-cartucho', 'cat-toner'],
      is_active: true
    },
    {
      id: 'srv-chip',
      tenant_id: tenantId,
      name: 'Troca de Chip',
      code: 'CHIP',
      default_price: 30,
      allow_custom_price: false,
      category_ids: ['cat-toner'],
      is_active: true
    }
  ];

  const models: ItemModel[] = [
    {
      id: 'mod-hp60',
      tenant_id: tenantId,
      category_id: 'cat-cartucho',
      brand_id: 'brand-hp',
      name: 'HP 60 Preto',
      service_prices: {},
      is_active: true
    },
    {
      id: 'mod-hp664',
      tenant_id: tenantId,
      category_id: 'cat-cartucho',
      brand_id: 'brand-hp',
      name: 'HP 664 Preto XL',
      service_prices: { 'srv-recarga': 35 },
      is_active: true
    },
    {
      id: 'mod-hp122xl',
      tenant_id: tenantId,
      category_id: 'cat-cartucho',
      brand_id: 'brand-hp',
      name: 'HP 122 Preto XL',
      service_prices: { 'srv-recarga': 35 },
      is_active: true
    },
    {
      id: 'mod-tn1060',
      tenant_id: tenantId,
      category_id: 'cat-toner',
      brand_id: 'brand-brother',
      name: 'Brother TN-1060',
      service_prices: { 'srv-recarga': 55 },
      is_active: true
    },
    {
      id: 'mod-inativo',
      tenant_id: tenantId,
      category_id: 'cat-cartucho',
      brand_id: 'brand-hp',
      name: 'HP Descontinuado',
      service_prices: {},
      is_active: false
    }
  ];

  it('deve expandir alterações de padrão + customizados + retorno ao padrão para todos os modelos ativos sem duplicidade', () => {
    const changes: PriceAdjustmentChangeItem[] = [
      {
        kind: 'SERVICE_DEFAULT',
        service_id: 'srv-recarga',
        service_name: 'Recarga de Tinta',
        old_price: 25,
        new_price: 30
      },
      {
        kind: 'MODEL_SERVICE_OVERRIDE',
        service_id: 'srv-recarga',
        service_name: 'Recarga de Tinta',
        model_id: 'mod-hp664',
        model_name: 'HP 664 Preto XL',
        old_price: 35,
        new_price: 39
      },
      {
        kind: 'MODEL_SERVICE_OVERRIDE',
        service_id: 'srv-recarga',
        service_name: 'Recarga de Tinta',
        model_id: 'mod-hp122xl',
        model_name: 'HP 122 Preto XL',
        old_price: 35,
        new_price: null // volta para o novo padrão (30)
      }
    ];

    const report = buildPriceAdjustmentReportData({
      companyName: 'WorkPrint',
      title: 'Tabela 2027',
      notes: 'Reajuste anual',
      statusLabel: 'Agendado',
      scheduledForIso: '2026-12-15T11:00:00Z',
      actorName: 'Renan',
      generatedAtIso: '2026-12-12T14:55:00Z',
      changes,
      services,
      models,
      categories,
      brands
    });

    expect(report.rawChangesCount).toBe(3);
    // mod-hp60 (herdado), mod-hp664 (custom), mod-hp122xl (voltou ao padrão) -> 3 modelos ativos (tn1060 manteve customizado 55; inativo excluído)
    expect(report.impactedModelsCount).toBe(3);
    expect(report.serviceRows).toHaveLength(1);
    expect(report.serviceRows[0]).toMatchObject({
      serviceName: 'Recarga de Tinta',
      oldPrice: 25,
      newPrice: 30,
      deltaValue: 5,
      deltaPercent: 20,
      inheritedModelsCount: 2 // hp60 + hp122xl
    });

    const hp60Row = report.modelRows.find(r => r.modelId === 'mod-hp60');
    expect(hp60Row).toMatchObject({
      pricingOrigin: 'INHERITED_DEFAULT',
      oldPrice: 25,
      newPrice: 30,
      deltaValue: 5,
      deltaPercent: 20
    });

    const hp664Row = report.modelRows.find(r => r.modelId === 'mod-hp664');
    expect(hp664Row).toMatchObject({
      pricingOrigin: 'CUSTOM_OVERRIDE',
      oldPrice: 35,
      newPrice: 39,
      deltaValue: 4
    });

    const hp122Row = report.modelRows.find(r => r.modelId === 'mod-hp122xl');
    expect(hp122Row).toMatchObject({
      pricingOrigin: 'CLEARED_TO_DEFAULT',
      oldPrice: 35,
      newPrice: 30,
      deltaValue: -5
    });

    expect(report.modelRows.some(r => r.modelId === 'mod-inativo')).toBe(false);
    expect(report.modelRows.some(r => r.modelId === 'mod-tn1060')).toBe(false);
  });

  it('deve gerar CSV UTF-8 BOM em pt-BR com proteção contra formula injection', () => {
    const report = buildPriceAdjustmentReportData({
      companyName: 'WorkPrint',
      title: 'Tabela Teste',
      statusLabel: 'Rascunho',
      generatedAtIso: '2026-12-12T14:55:00Z',
      changes: [
        {
          kind: 'SERVICE_DEFAULT',
          service_id: 'srv-recarga',
          service_name: 'Recarga de Tinta',
          old_price: 25,
          new_price: 30
        }
      ],
      services,
      models: [
        {
          ...models[0],
          name: '=SUM(A1)'
        }
      ],
      categories,
      brands
    });

    const csv = buildPriceAdjustmentReportCsv(report);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Tipo;Categoria;Marca;Modelo;Serviço;Origem do Preço;Preço Anterior (R$);Novo Preço (R$);Diferença (R$);Variação (%)');
    expect(csv).toContain('Serviço (Padrão);Todos compatíveis');
    expect(csv).toContain("'=SUM(A1)");
    expect(csv).toContain('"25,00";"30,00";"\'+5,00";"\'+20,00%"');
  });

  it('deve gerar HTML A4 completo escapando tags maliciosas contra XSS', () => {
    const report = buildPriceAdjustmentReportData({
      companyName: 'WorkPrint <script>alert(1)</script>',
      title: 'Reajuste <b>2027</b>',
      notes: 'Obs <img src=x onerror=alert(1)>',
      statusLabel: 'Agendado',
      generatedAtIso: '2026-12-12T14:55:00Z',
      changes: [
        {
          kind: 'SERVICE_DEFAULT',
          service_id: 'srv-recarga',
          service_name: 'Recarga de Tinta',
          old_price: 25,
          new_price: 30
        }
      ],
      services,
      models,
      categories,
      brands
    });

    const html = buildPriceAdjustmentReportHtml(report);
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;b&gt;2027&lt;/b&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('HP 60 Preto');
    expect(html).toContain('Herdado do Padrão');
    expect(html).toContain('Serviços com Preço Padrão Alterado');
  });
});

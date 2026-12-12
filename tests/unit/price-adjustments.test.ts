import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  AppStore,
  DEFAULT_PERMISSION_GROUPS,
  MOCK_COMPANY_SUPREME
} from '@/lib/store';
import { evaluateUserPermission } from '@/lib/auth-context';
import {
  applyBulkRuleToDraft,
  applyPriceChangesToCatalog,
  buildDraftChangesFromGrid,
  buildRevertChanges,
  computeAdjustedPrice,
  countImpactedModelsForChanges,
  countModelsInheritingServiceDefault,
  roundAdjustedPrice
} from '@/lib/price-adjustments';
import { ItemModel, Profile, Service } from '@/types';

describe('Tabela de Preços, Reajuste em Lote & Agendamento Automático', () => {
  const memStorage = new Map<string, string>();
  const memSessionStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;
  let enqueueSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    memStorage.clear();
    memSessionStorage.clear();
    (AppStore as any).lastRealtimeTenantId = null;

    const fakeStorage = {
      getItem: (k: string) => memStorage.get(k) ?? null,
      setItem: (k: string, v: string) => memStorage.set(k, String(v)),
      removeItem: (k: string) => memStorage.delete(k),
      clear: () => memStorage.clear()
    };

    const fakeSessionStorage = {
      getItem: (k: string) => memSessionStorage.get(k) ?? null,
      setItem: (k: string, v: string) => memSessionStorage.set(k, String(v)),
      removeItem: (k: string) => memSessionStorage.delete(k),
      clear: () => memSessionStorage.clear()
    };

    (globalThis as any).window = {
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      localStorage: fakeStorage,
      sessionStorage: fakeSessionStorage,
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

    enqueueSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (AppStore as any).lastRealtimeTenantId = null;
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
  });

  const sampleServices: Service[] = [
    {
      id: 'srv-recarga',
      tenant_id: MOCK_COMPANY_SUPREME.id,
      name: 'Recarga Completa',
      code: 'RECARGA',
      default_price: 25,
      allow_custom_price: false,
      category_ids: ['cat-cartucho', 'cat-toner'],
      is_active: true
    },
    {
      id: 'srv-chip',
      tenant_id: MOCK_COMPANY_SUPREME.id,
      name: 'Troca de Chip',
      code: 'CHIP',
      default_price: 30,
      allow_custom_price: false,
      category_ids: ['cat-toner'],
      is_active: true
    },
    {
      id: 'srv-livre',
      tenant_id: MOCK_COMPANY_SUPREME.id,
      name: 'Reparo Avulso',
      code: 'AVULSO',
      default_price: 0,
      allow_custom_price: true,
      category_ids: ['cat-cartucho', 'cat-toner'],
      is_active: true
    }
  ];

  const sampleModels: ItemModel[] = [
    {
      id: 'mod-hp664',
      tenant_id: MOCK_COMPANY_SUPREME.id,
      category_id: 'cat-cartucho',
      name: 'HP 664 Preto',
      service_prices: { 'srv-recarga': 28 },
      is_active: true
    },
    {
      id: 'mod-tn1060',
      tenant_id: MOCK_COMPANY_SUPREME.id,
      category_id: 'cat-toner',
      name: 'Brother TN-1060',
      service_prices: { 'srv-recarga': 55 },
      is_active: true
    },
    {
      id: 'mod-hp662',
      tenant_id: MOCK_COMPANY_SUPREME.id,
      category_id: 'cat-cartucho',
      name: 'HP 662 Preto',
      service_prices: {},
      is_active: true
    }
  ];

  it('deve calcular reajustes e arredondamentos corretamente sem valores negativos', () => {
    expect(roundAdjustedPrice(27.34, 'NONE')).toBe(27.34);
    expect(roundAdjustedPrice(27.34, 'NEAREST_050')).toBe(27.5);
    expect(roundAdjustedPrice(27.34, 'NEAREST_100')).toBe(27);
    expect(roundAdjustedPrice(27.34, 'NEAREST_500')).toBe(25);
    expect(roundAdjustedPrice(27.01, 'CEIL_100')).toBe(28);
    expect(roundAdjustedPrice(-15, 'NONE')).toBe(0);

    expect(computeAdjustedPrice(25, 'PERCENT', 10, 'NONE')).toBe(27.5);
    expect(computeAdjustedPrice(28, 'PERCENT', 12, 'NEAREST_100')).toBe(31);
    expect(computeAdjustedPrice(25, 'FIXED_DELTA', -40, 'NONE')).toBe(0);
    expect(computeAdjustedPrice(25, 'SET_EXACT', 42.5, 'NONE')).toBe(42.5);
  });

  it('deve aplicar reajuste em lote respeitando os 4 escopos, compatibilidade de categoria e exclusão de valor livre', () => {
    // 1. SERVICES_ONLY (+10%)
    const sOnly = applyBulkRuleToDraft({
      services: sampleServices,
      models: sampleModels,
      targetModelIds: sampleModels.map(m => m.id),
      targetServiceIds: [],
      scope: 'SERVICES_ONLY',
      mode: 'PERCENT',
      amount: 10,
      rounding: 'NONE',
      draftServiceDefaults: {},
      draftModelOverrides: {}
    });
    expect(sOnly.draftServiceDefaults['srv-recarga']).toBe(27.5);
    expect(sOnly.draftServiceDefaults['srv-chip']).toBe(33);
    expect(sOnly.draftServiceDefaults['srv-livre']).toBeUndefined();
    expect(Object.keys(sOnly.draftModelOverrides)).toHaveLength(0);

    // 2. MODELS_CUSTOM_ONLY (+R$ 5,00) — só altera quem já tem override, respeitando categoria
    const mCustomOnly = applyBulkRuleToDraft({
      services: sampleServices,
      models: sampleModels,
      targetModelIds: sampleModels.map(m => m.id),
      targetServiceIds: [],
      scope: 'MODELS_CUSTOM_ONLY',
      mode: 'FIXED_DELTA',
      amount: 5,
      rounding: 'NONE',
      draftServiceDefaults: {},
      draftModelOverrides: {}
    });
    expect(mCustomOnly.draftModelOverrides['mod-hp664']?.['srv-recarga']).toBe(33);
    expect(mCustomOnly.draftModelOverrides['mod-tn1060']?.['srv-recarga']).toBe(60);
    expect(mCustomOnly.draftModelOverrides['mod-hp662']).toBeUndefined();
    expect(mCustomOnly.draftServiceDefaults['srv-recarga']).toBeUndefined();

    // 3. BOTH_DEFAULT_AND_CUSTOM (+10%)
    const both = applyBulkRuleToDraft({
      services: sampleServices,
      models: sampleModels,
      targetModelIds: sampleModels.map(m => m.id),
      targetServiceIds: ['srv-recarga'],
      scope: 'BOTH_DEFAULT_AND_CUSTOM',
      mode: 'PERCENT',
      amount: 10,
      rounding: 'NONE',
      draftServiceDefaults: {},
      draftModelOverrides: {}
    });
    expect(both.draftServiceDefaults['srv-recarga']).toBe(27.5);
    expect(both.draftModelOverrides['mod-hp664']?.['srv-recarga']).toBe(30.8);
    expect(both.draftModelOverrides['mod-tn1060']?.['srv-recarga']).toBe(60.5);
    expect(both.draftModelOverrides['mod-hp662']).toBeUndefined();

    // 4. MODELS_ALL_EFFECTIVE (+20% em todos os compatíveis, mesmo quem herdava padrão)
    const allEff = applyBulkRuleToDraft({
      services: sampleServices,
      models: sampleModels,
      targetModelIds: ['mod-hp662', 'mod-tn1060'],
      targetServiceIds: [],
      scope: 'MODELS_ALL_EFFECTIVE',
      mode: 'PERCENT',
      amount: 20,
      rounding: 'NONE',
      draftServiceDefaults: {},
      draftModelOverrides: {}
    });
    // HP 662 herdava Recarga=25 -> vira 30 customizado; Chip não é compatível com cat-cartucho
    expect(allEff.draftModelOverrides['mod-hp662']?.['srv-recarga']).toBe(30);
    expect(allEff.draftModelOverrides['mod-hp662']?.['srv-chip']).toBeUndefined();
    // TN-1060 tinha Recarga=55 -> 66; herdava Chip=30 -> 36
    expect(allEff.draftModelOverrides['mod-tn1060']?.['srv-recarga']).toBe(66);
    expect(allEff.draftModelOverrides['mod-tn1060']?.['srv-chip']).toBe(36);
  });

  it('deve gerar diff mínimo e aplicar/remover sobrescritas sem gravar null em service_prices', () => {
    const changes = buildDraftChangesFromGrid({
      services: sampleServices,
      models: sampleModels,
      draftServiceDefaults: { 'srv-recarga': 30 },
      draftModelOverrides: {
        'mod-hp664': { 'srv-recarga': null }, // remover customizado para herdar padrão
        'mod-hp662': { 'srv-recarga': 32 } // criar novo customizado
      }
    });

    expect(changes).toHaveLength(3);
    const { updatedServices, updatedModels } = applyPriceChangesToCatalog(sampleServices, sampleModels, changes);
    expect(updatedServices.find(s => s.id === 'srv-recarga')?.default_price).toBe(30);
    const hp664 = updatedModels.find(m => m.id === 'mod-hp664')!;
    expect('srv-recarga' in (hp664.service_prices || {})).toBe(false);
    expect(updatedModels.find(m => m.id === 'mod-hp662')?.service_prices?.['srv-recarga']).toBe(32);

    // Reversão deve restaurar o 28 no HP 664 e remover o 32 do HP 662
    const reverted = applyPriceChangesToCatalog(updatedServices, updatedModels, buildRevertChanges(changes));
    expect(reverted.updatedServices.find(s => s.id === 'srv-recarga')?.default_price).toBe(25);
    expect(reverted.updatedModels.find(m => m.id === 'mod-hp664')?.service_prices?.['srv-recarga']).toBe(28);
    expect('srv-recarga' in (reverted.updatedModels.find(m => m.id === 'mod-hp662')?.service_prices || {})).toBe(false);
  });

  it('deve executar ciclo completo no AppStore: aplicação imediata, agendamento futuro, edição, antecipação, cancelamento e reversão', () => {
    const tenantId = MOCK_COMPANY_SUPREME.id;
    const targetService = AppStore.addService({
      tenant_id: tenantId,
      name: 'Recarga Teste',
      code: 'RECARGA_TST',
      default_price: 40,
      allow_custom_price: false,
      category_ids: ['cat-cartucho'],
      is_active: true
    });
    const targetModel = AppStore.addModel({
      tenant_id: tenantId,
      category_id: 'cat-cartucho',
      name: 'HP 664 Teste',
      is_active: true
    });
    const origDefault = Number(targetService.default_price || 0);
    const origModelPrice = targetModel.service_prices?.[targetService.id] ?? null;

    // 1. Reajuste imediato
    const immediate = AppStore.createPriceAdjustmentBatch({
      tenantId,
      title: 'Reajuste Imediato Teste',
      changes: [
        {
          kind: 'SERVICE_DEFAULT',
          service_id: targetService.id,
          service_name: targetService.name,
          old_price: origDefault,
          new_price: origDefault + 10
        },
        {
          kind: 'MODEL_SERVICE_OVERRIDE',
          service_id: targetService.id,
          service_name: targetService.name,
          model_id: targetModel.id,
          model_name: targetModel.name,
          old_price: origModelPrice,
          new_price: (origModelPrice ?? origDefault) + 15
        }
      ],
      applyNow: true,
      createdByName: 'Admin Teste'
    });
    expect(immediate.status).toBe('APPLIED');
    expect(AppStore.getServices(tenantId).find(s => s.id === targetService.id)?.default_price).toBe(origDefault + 10);
    expect(AppStore.getModels(tenantId).find(m => m.id === targetModel.id)?.service_prices?.[targetService.id]).toBe(
      (origModelPrice ?? origDefault) + 15
    );
    expect(enqueueSpy.mock.calls.some((c: any) => c[0].table === 'scheduled_price_adjustments' && c[0].action === 'INSERT')).toBe(
      true
    );

    // 2. Reversão do lote aplicado
    const reverted = AppStore.revertAppliedPriceAdjustment(immediate.id, 'Admin Teste');
    expect(reverted.status).toBe('REVERTED');
    expect(AppStore.getServices(tenantId).find(s => s.id === targetService.id)?.default_price).toBe(origDefault);
    if (origModelPrice === null) {
      expect(
        targetService.id in (AppStore.getModels(tenantId).find(m => m.id === targetModel.id)?.service_prices || {})
      ).toBe(false);
    } else {
      expect(AppStore.getModels(tenantId).find(m => m.id === targetModel.id)?.service_prices?.[targetService.id]).toBe(
        origModelPrice
      );
    }

    // 3. Agendamento futuro NÃO deve alterar catálogo imediatamente
    const futureIso = new Date(Date.now() + 72 * 3600000).toISOString();
    const scheduled = AppStore.createPriceAdjustmentBatch({
      tenantId,
      title: 'Tabela Virada de Ano',
      changes: [
        {
          kind: 'SERVICE_DEFAULT',
          service_id: targetService.id,
          service_name: targetService.name,
          old_price: origDefault,
          new_price: origDefault + 20
        }
      ],
      applyNow: false,
      scheduledFor: futureIso,
      createdByName: 'Admin Teste'
    });
    expect(scheduled.status).toBe('PENDING');
    expect(AppStore.getServices(tenantId).find(s => s.id === targetService.id)?.default_price).toBe(origDefault);

    // 4. Editar agendamento pendente
    const updatedScheduled = AppStore.updateScheduledPriceAdjustment(
      scheduled.id,
      {
        title: 'Tabela Virada Ajustada',
        changes: [
          {
            kind: 'SERVICE_DEFAULT',
            service_id: targetService.id,
            service_name: targetService.name,
            old_price: origDefault,
            new_price: origDefault + 25
          }
        ]
      },
      'Admin Teste'
    );
    expect(updatedScheduled.title).toBe('Tabela Virada Ajustada');
    expect(updatedScheduled.changes[0].new_price).toBe(origDefault + 25);

    // 5. Antecipar aplicação do agendamento
    const appliedNow = AppStore.applyScheduledPriceAdjustmentNow(scheduled.id, 'Admin Teste');
    expect(appliedNow.status).toBe('APPLIED');
    expect(AppStore.getServices(tenantId).find(s => s.id === targetService.id)?.default_price).toBe(origDefault + 25);

    // 6. Criar outro agendamento futuro e cancelar
    const toCancel = AppStore.createPriceAdjustmentBatch({
      tenantId,
      title: 'Agendamento Cancelável',
      changes: [
        {
          kind: 'SERVICE_DEFAULT',
          service_id: targetService.id,
          service_name: targetService.name,
          old_price: origDefault + 25,
          new_price: origDefault + 99
        }
      ],
      applyNow: false,
      scheduledFor: futureIso,
      createdByName: 'Admin Teste'
    });
    const cancelled = AppStore.cancelScheduledPriceAdjustment(toCancel.id, 'Admin Teste');
    expect(cancelled.status).toBe('CANCELLED');
    expect(AppStore.getServices(tenantId).find(s => s.id === targetService.id)?.default_price).toBe(origDefault + 25);
  });

  it('deve restringir permissão separada manage_prices nos grupos padrão RBAC e fallback por função', () => {
    const adminGroup = DEFAULT_PERMISSION_GROUPS.find(g => g.default_role === 'ADMINISTRADOR');
    const attendantGroup = DEFAULT_PERMISSION_GROUPS.find(g => g.default_role === 'ATENDENTE');
    const techGroup = DEFAULT_PERMISSION_GROUPS.find(g => g.default_role === 'TECNICO');

    expect(adminGroup?.permissions.manage_prices).toBe(true);
    expect(attendantGroup?.permissions.manage_prices).toBe(false);
    expect(techGroup?.permissions.manage_prices).toBe(false);

    const customUserWithOnlyPrices: Profile = {
      id: 'u-price-mgr',
      tenant_id: MOCK_COMPANY_SUPREME.id,
      full_name: 'Gestor Preços',
      email: 'precos@teste.com',
      role: 'ATENDENTE',
      is_active: true,
      custom_permissions: { manage_prices: true, manage_models: false },
      created_at: new Date().toISOString()
    };
    expect(evaluateUserPermission(customUserWithOnlyPrices, 'manage_prices')).toBe(true);
    expect(evaluateUserPermission(customUserWithOnlyPrices, 'manage_models')).toBe(false);
  });

  it('deve contar corretamente quantos modelos compatíveis herdam o preço padrão de um serviço considerando rascunho e modelos inativos', () => {
    const modelsList: ItemModel[] = [
      ...sampleModels,
      {
        id: 'mod-hp60',
        tenant_id: MOCK_COMPANY_SUPREME.id,
        category_id: 'cat-cartucho',
        name: 'HP 60 Preto',
        service_prices: {},
        is_active: true
      },
      {
        id: 'mod-inativo',
        tenant_id: MOCK_COMPANY_SUPREME.id,
        category_id: 'cat-cartucho',
        name: 'HP Antigo Inativo',
        service_prices: {},
        is_active: false
      }
    ];

    const recarga = sampleServices.find(s => s.id === 'srv-recarga')!;
    const chip = sampleServices.find(s => s.id === 'srv-chip')!;

    // Sem rascunho: mod-hp662 e mod-hp60 herdam srv-recarga (hp664 e tn1060 têm customizado; inativo não conta)
    expect(countModelsInheritingServiceDefault(recarga, modelsList)).toBe(2);
    // srv-chip só é compatível com cat-toner (apenas mod-tn1060, sem customizado de chip)
    expect(countModelsInheritingServiceDefault(chip, modelsList)).toBe(1);

    // Com rascunho: limpar mod-hp664 para null (+1 herdando) e fixar mod-hp662 para 32 (-1 herdando) -> continua 2
    expect(
      countModelsInheritingServiceDefault(recarga, modelsList, {
        'mod-hp664': { 'srv-recarga': null },
        'mod-hp662': { 'srv-recarga': 32 }
      })
    ).toBe(2);

    // Se apenas limpar mod-hp664 para null -> passa a 3 modelos herdando srv-recarga
    expect(
      countModelsInheritingServiceDefault(recarga, modelsList, {
        'mod-hp664': { 'srv-recarga': null }
      })
    ).toBe(3);
  });

  it('deve contar modelos únicos impactados por alterações de padrão + customizados sem duplicidade e ignorando inativos', () => {
    const modelsList: ItemModel[] = [
      ...sampleModels,
      {
        id: 'mod-hp60',
        tenant_id: MOCK_COMPANY_SUPREME.id,
        category_id: 'cat-cartucho',
        name: 'HP 60 Preto',
        service_prices: {},
        is_active: true
      },
      {
        id: 'mod-inativo',
        tenant_id: MOCK_COMPANY_SUPREME.id,
        category_id: 'cat-cartucho',
        name: 'HP Antigo Inativo',
        service_prices: {},
        is_active: false
      }
    ];

    // Caso 1: 1 SERVICE_DEFAULT (srv-recarga -> mod-hp662, mod-hp60) + 2 MODEL_SERVICE_OVERRIDE (mod-hp664, mod-tn1060)
    // = 3 alterações impactando 4 modelos únicos (inativo não entra)
    expect(
      countImpactedModelsForChanges(
        [
          {
            kind: 'SERVICE_DEFAULT',
            service_id: 'srv-recarga',
            service_name: 'Recarga Completa',
            old_price: 25,
            new_price: 30
          },
          {
            kind: 'MODEL_SERVICE_OVERRIDE',
            service_id: 'srv-recarga',
            service_name: 'Recarga Completa',
            model_id: 'mod-hp664',
            model_name: 'HP 664 Preto',
            old_price: 28,
            new_price: 32
          },
          {
            kind: 'MODEL_SERVICE_OVERRIDE',
            service_id: 'srv-recarga',
            service_name: 'Recarga Completa',
            model_id: 'mod-tn1060',
            model_name: 'Brother TN-1060',
            old_price: 55,
            new_price: 60
          }
        ],
        sampleServices,
        modelsList
      )
    ).toBe(4);

    // Caso 2: mod-tn1060 herda srv-chip e também recebe override em srv-recarga -> contado apenas 1 vez
    expect(
      countImpactedModelsForChanges(
        [
          {
            kind: 'SERVICE_DEFAULT',
            service_id: 'srv-chip',
            service_name: 'Troca de Chip',
            old_price: 30,
            new_price: 35
          },
          {
            kind: 'MODEL_SERVICE_OVERRIDE',
            service_id: 'srv-recarga',
            service_name: 'Recarga Completa',
            model_id: 'mod-tn1060',
            model_name: 'Brother TN-1060',
            old_price: 55,
            new_price: 60
          }
        ],
        sampleServices,
        modelsList
      )
    ).toBe(1);
  });
});

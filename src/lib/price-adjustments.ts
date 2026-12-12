import {
  BulkPriceAdjustmentMode,
  BulkPriceScope,
  ItemModel,
  PriceAdjustmentChangeItem,
  PriceRoundingMode,
  Service
} from '@/types';

function roundTo2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.round((value + Number.EPSILON) * 100) / 100);
}

/**
 * Serviços com `allow_custom_price = true` têm preço livre na OS e não participam
 * da tabela fixa nem de reajustes automáticos.
 */
export function isPriceableService(service: Pick<Service, 'is_active' | 'allow_custom_price'>): boolean {
  return service.is_active !== false && !service.allow_custom_price;
}

export function isServiceCompatibleWithModel(
  service: Pick<Service, 'category_ids'>,
  model: Pick<ItemModel, 'category_id'>
): boolean {
  if (!service.category_ids || service.category_ids.length === 0) return true;
  return service.category_ids.includes(model.category_id);
}

export function roundAdjustedPrice(value: number, rounding: PriceRoundingMode): number {
  const safe = Math.max(0, Number.isFinite(value) ? value : 0);
  switch (rounding) {
    case 'NEAREST_050':
      return roundTo2(Math.round(safe * 2) / 2);
    case 'NEAREST_100':
      return roundTo2(Math.round(safe));
    case 'NEAREST_500':
      return roundTo2(Math.round(safe / 5) * 5);
    case 'CEIL_100':
      return roundTo2(Math.ceil(safe - 1e-9));
    case 'NONE':
    default:
      return roundTo2(safe);
  }
}

export function computeAdjustedPrice(
  basePrice: number,
  mode: BulkPriceAdjustmentMode,
  amount: number,
  rounding: PriceRoundingMode = 'NONE'
): number {
  const base = Math.max(0, Number(basePrice) || 0);
  const amt = Number.isFinite(amount) ? amount : 0;

  let raw = base;
  if (mode === 'PERCENT') {
    raw = base * (1 + amt / 100);
  } else if (mode === 'FIXED_DELTA') {
    raw = base + amt;
  } else if (mode === 'SET_EXACT') {
    raw = amt;
  }

  return roundAdjustedPrice(Math.max(0, raw), rounding);
}

export interface BuildDraftChangesParams {
  services: Service[];
  models: ItemModel[];
  draftServiceDefaults: Record<string, number | undefined>;
  draftModelOverrides: Record<string, Record<string, number | null | undefined>>;
}

/**
 * Gera o diff mínimo entre o catálogo atual e o rascunho da grade.
 * Para sobrescritas de modelo: `new_price = null` significa remover o preço customizado
 * e voltar a herdar o preço padrão do serviço.
 */
export function buildDraftChangesFromGrid({
  services,
  models,
  draftServiceDefaults,
  draftModelOverrides
}: BuildDraftChangesParams): PriceAdjustmentChangeItem[] {
  const changes: PriceAdjustmentChangeItem[] = [];
  const priceableServices = services.filter(isPriceableService);
  const serviceMap = new Map(priceableServices.map(s => [s.id, s]));

  for (const srv of priceableServices) {
    if (draftServiceDefaults[srv.id] === undefined) continue;
    const oldPrice = roundTo2(Number(srv.default_price) || 0);
    const nextPrice = roundTo2(Number(draftServiceDefaults[srv.id]) || 0);
    if (Math.abs(oldPrice - nextPrice) < 0.005) continue;

    changes.push({
      kind: 'SERVICE_DEFAULT',
      service_id: srv.id,
      service_name: srv.name,
      model_id: null,
      model_name: null,
      old_price: oldPrice,
      new_price: nextPrice
    });
  }

  for (const model of models) {
    const modelDraft = draftModelOverrides[model.id];
    if (!modelDraft) continue;

    for (const [serviceId, draftVal] of Object.entries(modelDraft)) {
      if (draftVal === undefined) continue;
      const srv = serviceMap.get(serviceId);
      if (!srv || !isServiceCompatibleWithModel(srv, model)) continue;

      const rawExisting = model.service_prices?.[serviceId];
      const oldPrice = rawExisting !== undefined && rawExisting !== null ? roundTo2(Number(rawExisting)) : null;
      const newPrice = draftVal === null ? null : roundTo2(Number(draftVal) || 0);

      if (oldPrice === null && newPrice === null) continue;
      if (oldPrice !== null && newPrice !== null && Math.abs(oldPrice - newPrice) < 0.005) continue;

      changes.push({
        kind: 'MODEL_SERVICE_OVERRIDE',
        service_id: srv.id,
        service_name: srv.name,
        model_id: model.id,
        model_name: model.name,
        old_price: oldPrice,
        new_price: newPrice
      });
    }
  }

  return changes;
}

export interface ApplyBulkRuleParams {
  services: Service[];
  models: ItemModel[];
  targetModelIds: string[];
  targetServiceIds: string[];
  scope: BulkPriceScope;
  mode: BulkPriceAdjustmentMode;
  amount: number;
  rounding: PriceRoundingMode;
  draftServiceDefaults: Record<string, number | undefined>;
  draftModelOverrides: Record<string, Record<string, number | null | undefined>>;
}

export interface ApplyBulkRuleResult {
  draftServiceDefaults: Record<string, number | undefined>;
  draftModelOverrides: Record<string, Record<string, number | null | undefined>>;
  affectedCount: number;
}

export function applyBulkRuleToDraft({
  services,
  models,
  targetModelIds,
  targetServiceIds,
  scope,
  mode,
  amount,
  rounding,
  draftServiceDefaults,
  draftModelOverrides
}: ApplyBulkRuleParams): ApplyBulkRuleResult {
  const nextDefaults: Record<string, number | undefined> = { ...draftServiceDefaults };
  const nextOverrides: Record<string, Record<string, number | null | undefined>> = {};
  for (const [mId, map] of Object.entries(draftModelOverrides)) {
    nextOverrides[mId] = { ...map };
  }

  const targetServiceSet = new Set(targetServiceIds);
  const targetModelSet = new Set(targetModelIds);
  const priceableServices = services.filter(
    s => isPriceableService(s) && (targetServiceSet.size === 0 || targetServiceSet.has(s.id))
  );
  const targetModels = models.filter(m => targetModelSet.has(m.id));
  let affectedCount = 0;

  // 1. Reajuste de preços padrão dos serviços
  const originalDefaultsSnapshot = new Map<string, number>();
  for (const srv of priceableServices) {
    const currentEffectiveDefault =
      nextDefaults[srv.id] !== undefined ? Number(nextDefaults[srv.id]) : Number(srv.default_price) || 0;
    originalDefaultsSnapshot.set(srv.id, roundTo2(currentEffectiveDefault));
  }

  if (scope === 'SERVICES_ONLY' || scope === 'BOTH_DEFAULT_AND_CUSTOM') {
    for (const srv of priceableServices) {
      const currentDefault = originalDefaultsSnapshot.get(srv.id) ?? 0;
      const computed = computeAdjustedPrice(currentDefault, mode, amount, rounding);
      const savedBase = roundTo2(Number(srv.default_price) || 0);
      if (Math.abs(computed - savedBase) < 0.005) {
        delete nextDefaults[srv.id];
      } else {
        nextDefaults[srv.id] = computed;
      }
      if (Math.abs(computed - currentDefault) >= 0.005) {
        affectedCount += 1;
      }
    }
  }

  // 2. Reajuste de preços customizados por modelo
  if (scope !== 'SERVICES_ONLY') {
    for (const model of targetModels) {
      const modelDraft = { ...(nextOverrides[model.id] || {}) };
      let touchedModel = false;

      for (const srv of priceableServices) {
        if (!isServiceCompatibleWithModel(srv, model)) continue;

        const savedOverride =
          model.service_prices?.[srv.id] !== undefined && model.service_prices?.[srv.id] !== null
            ? roundTo2(Number(model.service_prices[srv.id]))
            : null;
        const draftOverride = modelDraft[srv.id];
        const hasDraft = draftOverride !== undefined;
        const effectiveOverride = hasDraft ? draftOverride : savedOverride;

        const isCustomNow = effectiveOverride !== null && effectiveOverride !== undefined;
        if ((scope === 'BOTH_DEFAULT_AND_CUSTOM' || scope === 'MODELS_CUSTOM_ONLY') && !isCustomNow) {
          continue;
        }

        const baseForCalculation =
          effectiveOverride !== null && effectiveOverride !== undefined
            ? Number(effectiveOverride)
            : originalDefaultsSnapshot.get(srv.id) ?? roundTo2(Number(srv.default_price) || 0);

        const computed = computeAdjustedPrice(baseForCalculation, mode, amount, rounding);
        if (savedOverride !== null && Math.abs(computed - savedOverride) < 0.005) {
          delete modelDraft[srv.id];
        } else {
          modelDraft[srv.id] = computed;
        }

        if (Math.abs(computed - baseForCalculation) >= 0.005 || effectiveOverride === null) {
          affectedCount += 1;
        }
        touchedModel = true;
      }

      if (touchedModel) {
        if (Object.keys(modelDraft).length > 0) {
          nextOverrides[model.id] = modelDraft;
        } else {
          delete nextOverrides[model.id];
        }
      }
    }
  }

  return {
    draftServiceDefaults: nextDefaults,
    draftModelOverrides: nextOverrides,
    affectedCount
  };
}

export interface ApplyChangesToCatalogResult {
  updatedServices: Service[];
  updatedModels: ItemModel[];
  changedServiceIds: string[];
  changedModelIds: string[];
}

export function applyPriceChangesToCatalog(
  services: Service[],
  models: ItemModel[],
  changes: PriceAdjustmentChangeItem[],
  nowIso: string = new Date().toISOString()
): ApplyChangesToCatalogResult {
  const serviceUpdates = new Map<string, number>();
  const modelUpdates = new Map<string, Map<string, number | null>>();

  for (const ch of changes) {
    if (ch.kind === 'SERVICE_DEFAULT') {
      if (ch.new_price !== null && ch.new_price !== undefined) {
        serviceUpdates.set(ch.service_id, roundTo2(Number(ch.new_price)));
      }
    } else if (ch.kind === 'MODEL_SERVICE_OVERRIDE' && ch.model_id) {
      let map = modelUpdates.get(ch.model_id);
      if (!map) {
        map = new Map<string, number | null>();
        modelUpdates.set(ch.model_id, map);
      }
      map.set(ch.service_id, ch.new_price === null || ch.new_price === undefined ? null : roundTo2(Number(ch.new_price)));
    }
  }

  const changedServiceIds: string[] = [];
  const updatedServices = services.map(srv => {
    const nextPrice = serviceUpdates.get(srv.id);
    if (nextPrice === undefined || srv.allow_custom_price) return srv;
    changedServiceIds.push(srv.id);
    return {
      ...srv,
      default_price: nextPrice,
      updated_at: nowIso
    };
  });

  const changedModelIds: string[] = [];
  const updatedModels = models.map(model => {
    const overrides = modelUpdates.get(model.id);
    if (!overrides || overrides.size === 0) return model;

    const nextServicePrices: Record<string, number> = { ...(model.service_prices || {}) };
    for (const [serviceId, val] of overrides.entries()) {
      if (val === null) {
        delete nextServicePrices[serviceId];
      } else {
        nextServicePrices[serviceId] = val;
      }
    }
    changedModelIds.push(model.id);
    return {
      ...model,
      service_prices: nextServicePrices,
      updated_at: nowIso
    };
  });

  return {
    updatedServices,
    updatedModels,
    changedServiceIds,
    changedModelIds
  };
}

export function buildRevertChanges(changes: PriceAdjustmentChangeItem[]): PriceAdjustmentChangeItem[] {
  return changes.map(ch => ({
    ...ch,
    old_price: ch.new_price,
    new_price: ch.old_price
  }));
}

export function formatPriceDeltaSummary(
  oldPrice: number | null,
  newPrice: number | null,
  fallbackOldPrice: number = 0
): { deltaValue: number; deltaPercent: number | null } {
  const effectiveOld = oldPrice !== null && oldPrice !== undefined ? oldPrice : fallbackOldPrice;
  const effectiveNew = newPrice !== null && newPrice !== undefined ? newPrice : fallbackOldPrice;
  const deltaValue = roundTo2(Math.abs(effectiveNew - effectiveOld)) * (effectiveNew < effectiveOld ? -1 : 1);
  const deltaPercent = effectiveOld > 0 ? Math.round(((effectiveNew - effectiveOld) / effectiveOld) * 1000) / 10 : null;
  return { deltaValue, deltaPercent };
}

/**
 * Conta quantos modelos ativos e compatíveis com o serviço atualmente herdam
 * o preço padrão do serviço (não possuem preço customizado próprio).
 */
export function countModelsInheritingServiceDefault(
  service: Pick<Service, 'id' | 'category_ids'>,
  models: ItemModel[],
  draftModelOverrides?: Record<string, Record<string, number | null | undefined>>
): number {
  let count = 0;
  for (const model of models) {
    if (model.is_active === false) continue;
    if (!isServiceCompatibleWithModel(service, model)) continue;

    const draftVal = draftModelOverrides?.[model.id]?.[service.id];
    if (draftVal === null) {
      count += 1;
      continue;
    }
    if (draftVal !== undefined) {
      continue;
    }

    const saved = model.service_prices?.[service.id];
    if (saved === undefined || saved === null) {
      count += 1;
    }
  }
  return count;
}

/**
 * Conta quantos modelos ativos únicos são impactados por um conjunto de alterações
 * (tanto por preço customizado direto quanto por herança de um preço padrão alterado).
 */
export function countImpactedModelsForChanges(
  changes: PriceAdjustmentChangeItem[],
  services: Service[],
  models: ItemModel[],
  draftModelOverrides?: Record<string, Record<string, number | null | undefined>>
): number {
  const activeModels = models.filter(m => m.is_active !== false);
  const activeModelIds = new Set(activeModels.map(m => m.id));
  const serviceMap = new Map(services.map(s => [s.id, s]));
  const explicitChangeMap = new Map<string, Map<string, number | null>>();
  const impactedIds = new Set<string>();

  for (const ch of changes) {
    if (ch.kind === 'MODEL_SERVICE_OVERRIDE' && ch.model_id) {
      if (activeModelIds.has(ch.model_id)) {
        impactedIds.add(ch.model_id);
      }
      let modelMap = explicitChangeMap.get(ch.model_id);
      if (!modelMap) {
        modelMap = new Map<string, number | null>();
        explicitChangeMap.set(ch.model_id, modelMap);
      }
      modelMap.set(ch.service_id, ch.new_price ?? null);
    }
  }

  for (const ch of changes) {
    if (ch.kind !== 'SERVICE_DEFAULT') continue;
    const srv = serviceMap.get(ch.service_id) ?? { id: ch.service_id, category_ids: undefined };

    for (const model of activeModels) {
      if (!isServiceCompatibleWithModel(srv, model)) continue;

      const draftOverride = draftModelOverrides?.[model.id]?.[ch.service_id];
      const effectiveAfter =
        draftOverride !== undefined
          ? draftOverride
          : explicitChangeMap.get(model.id)?.has(ch.service_id)
            ? explicitChangeMap.get(model.id)!.get(ch.service_id)!
            : model.service_prices?.[ch.service_id] ?? null;

      if (effectiveAfter === null || effectiveAfter === undefined) {
        impactedIds.add(model.id);
      }
    }
  }

  return impactedIds.size;
}

// ============================================================================
// SUPREME RECARGAS 2 - CENTRAL STORE & DOMAIN SERVICE LAYER
// Generic, Modular Multi-Tenant Architecture with Supabase & Reactive Sync
// ============================================================================

import {
  DEFAULT_RECEIPT_SECTION_ALIGN,
  DEFAULT_RECEIPT_SECTION_ORDER,
  DEFAULT_RECEIPT_STYLE_CONFIG,
  normalizeReceiptSectionOrder,
  resolveReceiptLayoutRows
} from '@/lib/receipt-layout';
import {
  DEFAULT_CARTRIDGE_VERDICTS,
  DEFAULT_TONER_VERDICTS,
  DEFAULT_WORKBENCH_VERDICTS,
  shouldWaiveChargeForVerdict
} from '@/lib/verdicts';
import {
  ScreenFilterDefaults,
  ScreenFilterKey,
  ResolvedScreenFilters,
  normalizeScreenFilterDefaults,
  mergeScreenFilterDefaults
} from '@/lib/screen-filters';
import {
  findCustomerDuplicateConflict,
  formatCpfCnpjMask,
  formatPhoneMask,
  normalizeDocumentDigits,
  normalizePhoneDigits
} from '@/lib/customer-validation';
import {
  UserAccessibilityPreferences,
  normalizeAccessibilityPrefs,
  applyAccessibilityToDocument
} from '@/lib/accessibility';
import {
  UserUiPreferences,
  SidebarMode,
  ShortcutActionId,
  TableColumnConfig,
  DashboardWidgetsConfig,
  normalizeUserUiPreferences
} from '@/lib/user-ui-preferences';
import type { KanbanCardLayoutConfig } from '@/lib/kanban-card-layout';
import { formatCurrency, getPaymentMethodLabel, normalizeSingleSpaceText } from '@/lib/utils';
import { 
  Profile, 
  UserRole, 
  Company, 
  Plan, 
  Subscription, 
  PermissionGroup,
  Customer, 
  ItemCategory,
  Brand,
  ItemModel,
  ItemVariant,
  ItemAttributeDefinition,
  CustomerAsset,
  Service,
  ServiceCategory,
  ServicePriceRule,
  ServiceFieldDefinition,
  ServiceResultDefinition,
  WorkflowTemplate,
  WorkflowState,
  ChecklistTemplate,
  ServiceOrder,
  ServiceOrderItem,
  ServiceOrderItemService,
  Payment,
  Delivery,
  OrderStatusHistory,
  AuditLog,
  CompanySettings,
  BusinessTemplateKey,
  BusinessTemplate,
  OrderStatus,
  FinancialStatus,
  PaymentMethod,
  CashRegisterSession,
  CashRegisterMovement,
  PlatformSaasSettings,
  PresetImportSelection,
  PresetImportResult,
  CategoryCustomField,
  ItemQualityReview,
  ItemModelChangeRecord,
  ReceiptCopyConfig,
  SyncOperationMode,
  PickupReminderEntry,
  PriceAdjustmentChangeItem,
  ScheduledPriceAdjustment
} from '@/types';
import {
  applyPriceChangesToCatalog,
  buildRevertChanges
} from '@/lib/price-adjustments';
import { normalizePickupReminderConfig } from '@/lib/pickup-reminders';
import { supabase } from './supabase';
import { hashPassword, verifyPassword, isPasswordHashed, buildLgpdAnonymizedCustomer } from '@/lib/security';

const PUBLIC_PROFILE_COLUMNS =
  'id, tenant_id, full_name, email, phone, role, group_id, group_name, custom_permissions, max_discount_percent, is_active, must_change_password, active_session_device, active_session_at, inactivity_timeout_minutes, created_at, updated_at';

function sanitizeRemoteProfile<T extends Record<string, any>>(profile: T): T {
  if (!profile || typeof profile !== 'object') return profile;
  const copy: Record<string, any> = { ...profile };
  delete copy.password;
  delete copy.active_session_token;
  delete copy.active_session_ip;
  return copy as T;
}
import { idbSet } from './offline-db';
import { lanHubClient, getTerminalSyncConfig, resolveEffectiveHubUrl, LanMutationEvent } from './lan-hub-client';
import { AuthBridgeHttpError, loginViaAuthBridge, requestPasswordResetViaAuthBridge, syncUserAuthViaBridge } from './auth-bridge';
import { canManageUserEmail, normalizeUserEmail, validateUserEmail } from '@/lib/user-email';

const LOCAL_STORAGE_KEY = 'supreme_recargas_v4_clean';
const OFFLINE_QUEUE_KEY = 'supreme_recargas_offline_queue_v1';

export interface OfflineMutation {
  id: string;
  table: string;
  action: 'INSERT' | 'UPDATE' | 'DELETE' | 'UPSERT';
  payload: any;
  matchField?: string;
  matchValue?: any;
  onConflict?: string;
  tenant_id?: string;
  created_at: string;
  retry_count: number;
  status?: 'PENDING' | 'CONFLICT';
  last_error?: string;
  terminal_id?: string;
}

let syncBroadcastChannel: BroadcastChannel | null = null;
if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
  try {
    syncBroadcastChannel = new BroadcastChannel('supreme_recargas_sync_channel');
    syncBroadcastChannel.onmessage = (event) => {
      if (event.data?.type === 'STORE_UPDATED') {
        window.dispatchEvent(new CustomEvent('supreme_store_updated', { detail: event.data.detail }));
      } else if (event.data?.type === 'SYNC_STATUS_CHANGED') {
        window.dispatchEvent(new CustomEvent('supreme_sync_status_updated', { detail: event.data.detail }));
      }
    };
  } catch (e) {
    console.warn('BroadcastChannel setup ignored:', e);
  }
}

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function isValidUUID(str?: string | null): boolean {
  if (!str) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
}

function generateTrackingToken(): string {
  if (typeof globalThis === 'undefined' || !globalThis.crypto?.getRandomValues) {
    throw new Error('CSPRNG indisponível para gerar tracking_token criptográfico.');
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

// ============================================================================
// 1. BUSINESS PRESETS & SEEDS (Zero Hardcoding - Config Driven)
// ============================================================================

// ============================================================================
// CATEGORY DEFAULT SCHEMAS (Custom Fields & Verdicts) & CARTRIDGE CATALOG
// ============================================================================

const CARTRIDGE_DEFAULT_FIELDS: CategoryCustomField[] = [
  { id: 'f-cor', name: 'Cor / Tipo de Tinta', type: 'select', options: ['Preto', 'Tricolor', 'Ciano', 'Magenta', 'Amarelo'], include_in_description: true },
  { id: 'f-xl', name: 'Versão XL / Alta Capacidade', type: 'checkbox', include_in_description: true },
  { id: 'f-cap', name: 'Capacidade', type: 'number', unit: 'ml', include_in_description: false }
];

const CARTRIDGE_DEFAULT_VERDICTS = DEFAULT_CARTRIDGE_VERDICTS;

const TONER_DEFAULT_FIELDS: CategoryCustomField[] = [
  { id: 'f-cor-toner', name: 'Cor do Toner', type: 'select', options: ['Preto (Black)', 'Ciano', 'Magenta', 'Amarelo'], include_in_description: true },
  { id: 'f-xl-toner', name: 'Alto Rendimento (XL / X)', type: 'checkbox', include_in_description: true },
  { id: 'f-gram', name: 'Carga de Pó', type: 'number', unit: 'g', include_in_description: false }
];

const TONER_DEFAULT_VERDICTS = DEFAULT_TONER_VERDICTS;

const PRINTER_DEFAULT_FIELDS: CategoryCustomField[] = [
  { id: 'f-imp-tec', name: 'Tecnologia de Impressão', type: 'select', options: ['Tanque de Tinta', 'Laser Mono', 'Laser Color', 'Jato de Tinta', 'Térmica'], include_in_description: true },
  { id: 'f-imp-volt', name: 'Voltagem', type: 'select', options: ['110V', '220V', 'Bivolt'], include_in_description: false }
];

const IT_DEFAULT_FIELDS: CategoryCustomField[] = [
  { id: 'f-ram', name: 'Memória RAM', type: 'select', options: ['4GB', '8GB', '16GB', '32GB', '64GB'], include_in_description: true },
  { id: 'f-ssd', name: 'Armazenamento SSD/HD', type: 'select', options: ['SSD 120GB', 'SSD 240GB', 'SSD 480GB', 'SSD 1TB', 'HD 500GB', 'HD 1TB'], include_in_description: true },
  { id: 'f-cpu', name: 'Processador / CPU', type: 'text', include_in_description: true },
  { id: 'f-volt', name: 'Voltagem / Fonte', type: 'select', options: ['Bivolt', '110V', '220V', 'Bateria'], include_in_description: false }
];

const MOBILE_DEFAULT_FIELDS: CategoryCustomField[] = [
  { id: 'f-cel-arm', name: 'Armazenamento', type: 'select', options: ['64GB', '128GB', '256GB', '512GB', '1TB'], include_in_description: true },
  { id: 'f-cel-cor', name: 'Cor do Aparelho', type: 'text', include_in_description: true },
  { id: 'f-cel-bat', name: 'Saúde da Bateria (%)', type: 'number', unit: '%', include_in_description: false }
];

const CONSOLE_DEFAULT_FIELDS: CategoryCustomField[] = [
  { id: 'f-gam-arm', name: 'Armazenamento / Versão', type: 'select', options: ['512GB', '825GB', '1TB', 'Mídia Física', 'Digital'], include_in_description: true },
  { id: 'f-gam-volt', name: 'Voltagem / Fonte', type: 'select', options: ['Bivolt', '110V', '220V'], include_in_description: false }
];

const TOOL_DEFAULT_FIELDS: CategoryCustomField[] = [
  { id: 'f-fer-volt', name: 'Voltagem / Alimentação', type: 'select', options: ['Bivolt', '110V', '220V', 'Trifásico 220/380V', 'Bateria'], include_in_description: true },
  { id: 'f-fer-pot', name: 'Potência', type: 'number', unit: 'W', include_in_description: true }
];

const GENERAL_DEFAULT_FIELDS: CategoryCustomField[] = [
  { id: 'f-gen-volt', name: 'Voltagem / Alimentação', type: 'select', options: ['Bivolt', '110V', '220V', 'Bateria'], include_in_description: true },
  { id: 'f-gen-pot', name: 'Potência', type: 'number', unit: 'W', include_in_description: false }
];

const WORKBENCH_DEFAULT_VERDICTS = DEFAULT_WORKBENCH_VERDICTS;

export function enrichCategoryWithDefaults(cat: ItemCategory): ItemCategory {
  const slug = (cat.slug || cat.name || '').toLowerCase();
  let defaultFields = GENERAL_DEFAULT_FIELDS;
  let defaultVerdicts = WORKBENCH_DEFAULT_VERDICTS;

  if (slug.includes('cartucho')) {
    defaultFields = CARTRIDGE_DEFAULT_FIELDS;
    defaultVerdicts = CARTRIDGE_DEFAULT_VERDICTS;
  } else if (slug.includes('toner')) {
    defaultFields = TONER_DEFAULT_FIELDS;
    defaultVerdicts = TONER_DEFAULT_VERDICTS;
  } else if (slug.includes('impressora')) {
    defaultFields = PRINTER_DEFAULT_FIELDS;
  } else if (slug.includes('notebook') || slug.includes('computador') || slug.includes('desktop') || slug.includes('pc') || slug.includes('placa-video')) {
    defaultFields = IT_DEFAULT_FIELDS;
  } else if (slug.includes('smartphone') || slug.includes('tablet') || slug.includes('smartwatch') || slug.includes('celular')) {
    defaultFields = MOBILE_DEFAULT_FIELDS;
  } else if (slug.includes('console') || slug.includes('controle') || slug.includes('tv')) {
    defaultFields = CONSOLE_DEFAULT_FIELDS;
  } else if (slug.includes('ferramenta') || slug.includes('motor') || slug.includes('compressor')) {
    defaultFields = TOOL_DEFAULT_FIELDS;
  }

  const needsFields = !Array.isArray(cat.custom_fields) || cat.custom_fields.length === 0;
  const needsVerdicts = !Array.isArray(cat.technical_verdicts) || cat.technical_verdicts.length === 0;
  const checklistVisibility = cat.checklist_visibility || 'BOTH';
  const inputWeightVisibility = cat.input_weight_visibility || 'BOTH';

  if (
    !needsFields &&
    !needsVerdicts &&
    cat.checklist_visibility === checklistVisibility &&
    cat.input_weight_visibility === inputWeightVisibility
  ) {
    return cat;
  }

  return {
    ...cat,
    checklist_visibility: checklistVisibility,
    input_weight_visibility: inputWeightVisibility,
    custom_fields: needsFields ? defaultFields.map(f => ({ ...f, options: f.options ? [...f.options] : undefined })) : cat.custom_fields,
    technical_verdicts: needsVerdicts ? defaultVerdicts.map(v => ({ ...v })) : cat.technical_verdicts
  };
}

interface CartridgeFamilySpec {
  idBase: string;
  brandId: string;
  brandName: string;
  blackName: string;
  colorName?: string;
  blackCode: string;
  colorCode?: string;
  compat: string;
  black?: { ml: number; empty: number; full: number };
  color?: { ml: number; empty: number; full: number };
  blackXl?: { name?: string; code?: string; ml: number; empty: number; full: number };
  colorXl?: { name?: string; code?: string; ml: number; empty: number; full: number };
}

function buildCartridgePresetModels(): Partial<ItemModel>[] {
  const families: CartridgeFamilySpec[] = [
    {
      idBase: 'hp667', brandId: 'brand-hp', brandName: 'HP',
      blackName: 'HP 667', colorName: 'HP 667', blackCode: 'HP667', colorCode: 'HP667',
      compat: 'HP DeskJet Ink Advantage 2376 / 2776 / 6476',
      black: { ml: 2.0, empty: 29.0, full: 31.0 },
      color: { ml: 2.0, empty: 31.0, full: 33.0 },
      blackXl: { ml: 6.5, empty: 30.0, full: 36.5 },
      colorXl: { ml: 7.0, empty: 32.0, full: 39.0 }
    },
    {
      idBase: 'hp664', brandId: 'brand-hp', brandName: 'HP',
      blackName: 'HP 664', colorName: 'HP 664', blackCode: 'HP664', colorCode: 'HP664',
      compat: 'HP DeskJet Ink Advantage 2136 / 2676 / 3776',
      black: { ml: 2.0, empty: 28.5, full: 30.5 },
      color: { ml: 2.0, empty: 30.5, full: 32.5 },
      blackXl: { ml: 6.5, empty: 29.5, full: 36.0 },
      colorXl: { ml: 7.0, empty: 31.5, full: 38.5 }
    },
    {
      idBase: 'hp662', brandId: 'brand-hp', brandName: 'HP',
      blackName: 'HP 662', colorName: 'HP 662', blackCode: 'HP662', colorCode: 'HP662',
      compat: 'HP DeskJet 1516 / 2546 / 3516 / 3546',
      black: { ml: 2.0, empty: 28.0, full: 30.0 },
      color: { ml: 2.0, empty: 30.0, full: 32.0 },
      blackXl: { ml: 6.5, empty: 29.0, full: 35.5 },
      colorXl: { ml: 7.0, empty: 31.0, full: 38.0 }
    },
    {
      idBase: 'hp122', brandId: 'brand-hp', brandName: 'HP',
      blackName: 'HP 122', colorName: 'HP 122', blackCode: 'HP122', colorCode: 'HP122',
      compat: 'HP DeskJet 1000 / 2000 / 2050 / 3050',
      black: { ml: 2.0, empty: 27.0, full: 29.0 },
      color: { ml: 2.0, empty: 29.0, full: 31.0 },
      blackXl: { ml: 6.0, empty: 28.0, full: 34.0 },
      colorXl: { ml: 6.0, empty: 30.0, full: 36.0 }
    },
    {
      idBase: 'hp60', brandId: 'brand-hp', brandName: 'HP',
      blackName: 'HP 60', colorName: 'HP 60', blackCode: 'HP60', colorCode: 'HP60',
      compat: 'HP DeskJet D2530 / F4280 / F4480 / Photosmart C4680',
      black: { ml: 4.0, empty: 31.0, full: 35.0 },
      color: { ml: 4.0, empty: 33.0, full: 37.0 },
      blackXl: { ml: 12.0, empty: 32.0, full: 44.0 },
      colorXl: { ml: 10.0, empty: 34.0, full: 44.0 }
    },
    {
      idBase: 'hp901', brandId: 'brand-hp', brandName: 'HP',
      blackName: 'HP 901', colorName: 'HP 901', blackCode: 'HP901', colorCode: 'HP901',
      compat: 'HP OfficeJet J4580 / J4660 / 4500',
      black: { ml: 4.0, empty: 33.0, full: 37.0 },
      color: { ml: 4.5, empty: 35.0, full: 39.5 },
      blackXl: { ml: 14.0, empty: 35.0, full: 49.0 }
    },
    {
      idBase: 'hp21-22', brandId: 'brand-hp', brandName: 'HP',
      blackName: 'HP 21', colorName: 'HP 22', blackCode: 'HP21', colorCode: 'HP22',
      compat: 'HP DeskJet D1360 / D1460 / F380 / F4180',
      black: { ml: 5.0, empty: 32.0, full: 37.0 },
      color: { ml: 5.0, empty: 34.0, full: 39.0 },
      blackXl: { name: 'HP 21 Preto XL', code: 'HP21-XL', ml: 12.0, empty: 34.0, full: 46.0 },
      colorXl: { name: 'HP 22 Colorido XL', code: 'HP22-XL', ml: 11.0, empty: 35.0, full: 46.0 }
    },
    {
      idBase: 'hp27-28', brandId: 'brand-hp', brandName: 'HP',
      blackName: 'HP 27', colorName: 'HP 28', blackCode: 'HP27', colorCode: 'HP28',
      compat: 'HP DeskJet 3320 / 3420 / 3550 / PSC 1210',
      black: { ml: 10.0, empty: 36.0, full: 46.0 },
      color: { ml: 8.0, empty: 37.0, full: 45.0 }
    },
    {
      idBase: 'hp56-57', brandId: 'brand-hp', brandName: 'HP',
      blackName: 'HP 56', colorName: 'HP 57', blackCode: 'HP56', colorCode: 'HP57',
      compat: 'HP DeskJet 5150 / 5650 / PSC 1315 / 2175',
      black: { ml: 19.0, empty: 39.0, full: 58.0 },
      color: { ml: 17.0, empty: 40.0, full: 57.0 }
    },
    {
      idBase: 'hp74-75', brandId: 'brand-hp', brandName: 'HP',
      blackName: 'HP 74', colorName: 'HP 75', blackCode: 'HP74', colorCode: 'HP75',
      compat: 'HP DeskJet D4260 / Photosmart C4280 / C4480 / OfficeJet J5780',
      black: { ml: 4.5, empty: 32.0, full: 36.5 },
      color: { ml: 3.5, empty: 34.0, full: 37.5 },
      blackXl: { name: 'HP 74 Preto XL', code: 'HP74-XL', ml: 18.0, empty: 35.0, full: 53.0 },
      colorXl: { name: 'HP 75 Colorido XL', code: 'HP75-XL', ml: 12.0, empty: 36.0, full: 48.0 }
    },
    {
      idBase: 'hp92-93', brandId: 'brand-hp', brandName: 'HP',
      blackName: 'HP 92', colorName: 'HP 93', blackCode: 'HP92', colorCode: 'HP93',
      compat: 'HP DeskJet 5440 / PSC 1510 / Photosmart C3180',
      black: { ml: 5.0, empty: 33.0, full: 38.0 },
      color: { ml: 5.0, empty: 35.0, full: 40.0 }
    },
    {
      idBase: 'hp94-97', brandId: 'brand-hp', brandName: 'HP',
      blackName: 'HP 94', colorName: 'HP 95', blackCode: 'HP94', colorCode: 'HP95',
      compat: 'HP DeskJet 5740 / 6540 / Photosmart 8150 / OfficeJet 6210',
      black: { ml: 11.0, empty: 36.0, full: 47.0 },
      color: { ml: 7.0, empty: 36.0, full: 43.0 },
      blackXl: { name: 'HP 96 Preto XL', code: 'HP96-XL', ml: 21.0, empty: 39.0, full: 60.0 },
      colorXl: { name: 'HP 97 Colorido XL', code: 'HP97-XL', ml: 14.0, empty: 38.0, full: 52.0 }
    },
    {
      idBase: 'hp675', brandId: 'brand-hp', brandName: 'HP',
      blackName: 'HP 675', colorName: 'HP 675', blackCode: 'HP675', colorCode: 'HP675',
      compat: 'HP DeskJet Ink Advantage K209 / K109 / F4480 Advantage',
      black: { ml: 10.0, empty: 34.0, full: 44.0 },
      color: { ml: 6.0, empty: 35.0, full: 41.0 }
    },
    {
      idBase: 'canon-145-146', brandId: 'brand-canon', brandName: 'Canon',
      blackName: 'Canon PG-145', colorName: 'Canon CL-146', blackCode: 'PG145', colorCode: 'CL146',
      compat: 'Canon Pixma MG2410 / MG2510 / MG2910 / IP2810 / TS3110',
      black: { ml: 8.0, empty: 32.0, full: 40.0 },
      color: { ml: 9.0, empty: 35.0, full: 44.0 },
      blackXl: { name: 'Canon PG-145 Preto XL', code: 'PG145-XL', ml: 12.0, empty: 33.0, full: 45.0 },
      colorXl: { name: 'Canon CL-146 Colorido XL', code: 'CL146-XL', ml: 13.0, empty: 36.0, full: 49.0 }
    },
    {
      idBase: 'canon-245-246', brandId: 'brand-canon', brandName: 'Canon',
      blackName: 'Canon PG-245', colorName: 'Canon CL-246', blackCode: 'PG245', colorCode: 'CL246',
      compat: 'Canon Pixma MG2520 / MX492 / TS3320 / TR4520',
      black: { ml: 8.9, empty: 32.5, full: 41.4 },
      color: { ml: 9.0, empty: 35.5, full: 44.5 },
      blackXl: { name: 'Canon PG-245 Preto XL', code: 'PG245-XL', ml: 12.0, empty: 33.5, full: 45.5 },
      colorXl: { name: 'Canon CL-246 Colorido XL', code: 'CL246-XL', ml: 13.0, empty: 36.5, full: 49.5 }
    },
    {
      idBase: 'canon-210-211', brandId: 'brand-canon', brandName: 'Canon',
      blackName: 'Canon PG-210', colorName: 'Canon CL-211', blackCode: 'PG210', colorCode: 'CL211',
      compat: 'Canon Pixma MP250 / MP280 / MP490 / MX340',
      black: { ml: 9.0, empty: 33.0, full: 42.0 },
      color: { ml: 9.0, empty: 36.0, full: 45.0 },
      blackXl: { name: 'Canon PG-210 Preto XL', code: 'PG210-XL', ml: 15.0, empty: 34.0, full: 49.0 },
      colorXl: { name: 'Canon CL-211 Colorido XL', code: 'CL211-XL', ml: 13.0, empty: 37.0, full: 50.0 }
    },
    {
      idBase: 'canon-40-41', brandId: 'brand-canon', brandName: 'Canon',
      blackName: 'Canon PG-40', colorName: 'Canon CL-41', blackCode: 'PG40', colorCode: 'CL41',
      compat: 'Canon Pixma iP1600 / iP1800 / MP150 / MP190',
      black: { ml: 16.0, empty: 37.0, full: 53.0 },
      color: { ml: 12.0, empty: 38.0, full: 50.0 }
    }
  ];

  const models: Partial<ItemModel>[] = [];
  const pushVariant = (
    id: string,
    brandId: string,
    brandName: string,
    name: string,
    internal_code: string,
    color: 'Preto' | 'Tricolor',
    isXl: boolean,
    compat: string,
    spec: { ml: number; empty: number; full: number }
  ) => {
    const attrs = {
      'Cor / Tipo de Tinta': color,
      'Versão XL / Alta Capacidade': isXl,
      'Capacidade': spec.ml
    };
    models.push({
      id,
      category_id: 'cat-cartucho-tinta',
      brand_id: brandId,
      brand_name: brandName,
      name,
      internal_code,
      color,
      is_xl: isXl,
      capacity_ml: spec.ml,
      description: `Cartucho jato de tinta ${name} (${compat})`,
      empty_weight_grams: spec.empty,
      full_weight_grams: spec.full,
      attributes: attrs,
      custom_attributes: attrs,
      is_active: true
    });
  };

  families.forEach(f => {
    if (f.black) {
      pushVariant(`mod-${f.idBase}-bk`, f.brandId, f.brandName, `${f.blackName} Preto`, `${f.blackCode}-BK`, 'Preto', false, f.compat, f.black);
    }
    if (f.color && f.colorName && f.colorCode) {
      pushVariant(`mod-${f.idBase}-cl`, f.brandId, f.brandName, `${f.colorName} Colorido`, `${f.colorCode}-CL`, 'Tricolor', false, f.compat, f.color);
    }
    if (f.blackXl) {
      pushVariant(`mod-${f.idBase}-bk-xl`, f.brandId, f.brandName, f.blackXl.name || `${f.blackName} Preto XL`, f.blackXl.code || `${f.blackCode}-BK-XL`, 'Preto', true, f.compat, f.blackXl);
    }
    if (f.colorXl && f.colorName && f.colorCode) {
      pushVariant(`mod-${f.idBase}-cl-xl`, f.brandId, f.brandName, f.colorXl.name || `${f.colorName} Colorido XL`, f.colorXl.code || `${f.colorCode}-CL-XL`, 'Tricolor', true, f.compat, f.colorXl);
    }
  });

  // Toners Laser Populares
  const toners: Array<{ id: string; brandId: string; brandName: string; name: string; code: string; desc: string; empty: number; full: number; isXl?: boolean }> = [
    { id: 'mod-toner-85a', brandId: 'brand-hp', brandName: 'HP', name: 'Toner HP CE285A (85A)', code: 'CE285A', desc: 'Toner HP LaserJet P1102w / M1132 / M1212', empty: 650, full: 730 },
    { id: 'mod-toner-35a', brandId: 'brand-hp', brandName: 'HP', name: 'Toner HP CB435A / CB436A (35A/36A)', code: 'CB435A', desc: 'Toner HP P1005 / P1006 / M1522', empty: 640, full: 720 },
    { id: 'mod-toner-83a', brandId: 'brand-hp', brandName: 'HP', name: 'Toner HP CF283A (83A)', code: 'CF283A', desc: 'Toner HP LaserJet M125a / M127fn / M201', empty: 630, full: 710 },
    { id: 'mod-toner-17a', brandId: 'brand-hp', brandName: 'HP', name: 'Toner HP CF217A (17A)', code: 'CF217A', desc: 'Toner HP LaserJet Pro M102w / M130fn', empty: 490, full: 560 },
    { id: 'mod-toner-105a', brandId: 'brand-hp', brandName: 'HP', name: 'Toner HP W1105A (105A)', code: 'W1105A', desc: 'Toner HP Laser 107a / 107w / MFP 135w', empty: 510, full: 580 },
    { id: 'mod-toner-12a', brandId: 'brand-hp', brandName: 'HP', name: 'Toner HP Q2612A (12A)', code: 'Q2612A', desc: 'Toner HP LaserJet 1010 / 1018 / 1020 / M1005', empty: 780, full: 890 },
    { id: 'mod-toner-tn1060', brandId: 'brand-brother', brandName: 'Brother', name: 'Toner Brother TN-1060', code: 'TN1060', desc: 'Toner Brother HL-1112 / HL-1212W / DCP-1512 / DCP-1617NW', empty: 420, full: 485 },
    { id: 'mod-toner-tn2370', brandId: 'brand-brother', brandName: 'Brother', name: 'Toner Brother TN-2340 / TN-2370 XL', code: 'TN2370', desc: 'Toner Brother HL-L2320D / DCP-L2540DW', empty: 460, full: 560, isXl: true },
    { id: 'mod-toner-tn450', brandId: 'brand-brother', brandName: 'Brother', name: 'Toner Brother TN-420 / TN-450', code: 'TN450', desc: 'Toner Brother HL-2240 / DCP-7065DN / MFC-7360', empty: 450, full: 545, isXl: true },
    { id: 'mod-toner-d111s', brandId: 'brand-samsung', brandName: 'Samsung', name: 'Toner Samsung MLT-D111S', code: 'MLT-D111S', desc: 'Toner Samsung Xpress M2020 / M2070', empty: 520, full: 585 },
    { id: 'mod-toner-d101s', brandId: 'brand-samsung', brandName: 'Samsung', name: 'Toner Samsung MLT-D101S', code: 'MLT-D101S', desc: 'Toner Samsung ML-2165 / SCX-3405', empty: 540, full: 615 }
  ];

  toners.forEach(t => {
    const attrs = {
      'Cor do Toner': 'Preto (Black)',
      'Alto Rendimento (XL / X)': Boolean(t.isXl),
      'Carga de Pó': t.full - t.empty
    };
    models.push({
      id: t.id,
      category_id: 'cat-toner-laser',
      brand_id: t.brandId,
      brand_name: t.brandName,
      name: t.name,
      internal_code: t.code,
      description: t.desc,
      empty_weight_grams: t.empty,
      full_weight_grams: t.full,
      attributes: attrs,
      custom_attributes: attrs,
      is_active: true
    });
  });

  // Impressoras Populares
  models.push(
    { id: 'mod-epson-l3250-imp', category_id: 'cat-impressora-tanque', brand_id: 'brand-epson', brand_name: 'Epson', name: 'Epson EcoTank L3250', internal_code: 'L3250', description: 'Multifuncional Tanque de Tinta Wi-Fi', attributes: { 'Tecnologia de Impressão': 'Tanque de Tinta', 'Voltagem': 'Bivolt' }, is_active: true },
    { id: 'mod-epson-l3150-imp', category_id: 'cat-impressora-tanque', brand_id: 'brand-epson', brand_name: 'Epson', name: 'Epson EcoTank L3150', internal_code: 'L3150', description: 'Multifuncional Tanque de Tinta Wi-Fi', attributes: { 'Tecnologia de Impressão': 'Tanque de Tinta', 'Voltagem': 'Bivolt' }, is_active: true },
    { id: 'mod-hp-smarttank-581', category_id: 'cat-impressora-tanque', brand_id: 'brand-hp', brand_name: 'HP', name: 'HP Smart Tank 517 / 581', internal_code: 'ST581', description: 'Multifuncional Tanque de Tinta Wi-Fi', attributes: { 'Tecnologia de Impressão': 'Tanque de Tinta', 'Voltagem': 'Bivolt' }, is_active: true },
    { id: 'mod-hp-p1102w-imp', category_id: 'cat-impressora-tanque', brand_id: 'brand-hp', brand_name: 'HP', name: 'HP LaserJet Pro P1102w / M1132', internal_code: 'P1102W', description: 'Impressora Laser Monocromática Wi-Fi', attributes: { 'Tecnologia de Impressão': 'Laser Mono', 'Voltagem': '110V' }, is_active: true },
    { id: 'mod-brother-l2540', category_id: 'cat-impressora-tanque', brand_id: 'brand-brother', brand_name: 'Brother', name: 'Brother DCP-L2540DW', internal_code: 'L2540DW', description: 'Multifuncional Laser Mono Duplex Rede/Wi-Fi', attributes: { 'Tecnologia de Impressão': 'Laser Mono', 'Voltagem': '110V' }, is_active: true }
  );

  return models;
}

export const BUSINESS_PRESETS: Record<BusinessTemplateKey, BusinessTemplate> = {
  RECARGA_CARTUCHOS: {
    key: 'RECARGA_CARTUCHOS',
    name: 'Impressoras, Cartuchos & Toners',
    description: 'Recarga rápida com controle de peso na balança, catálogo completo de cartuchos e variações XL, toners laser e impressoras EcoTank/Laser.',
    icon: 'Printer',
    categories: [
      {
        id: 'cat-cartucho-tinta',
        name: 'Cartucho de Tinta',
        slug: 'cartucho-tinta',
        icon: 'Printer',
        identifier_label: 'Final de Série',
        inspection_type: 'SCALE',
        checklist_items: ['Circuito eletrônico testado (sem curto)', 'Bicos injetores íntegros', 'Peso inicial conferido na balança'],
        custom_fields: CARTRIDGE_DEFAULT_FIELDS,
        technical_verdicts: CARTRIDGE_DEFAULT_VERDICTS,
        is_system: true,
        is_active: true
      },
      {
        id: 'cat-toner-laser',
        name: 'Toner Laser',
        slug: 'toner-laser',
        icon: 'Layers',
        identifier_label: 'Nº de Série',
        inspection_type: 'SCALE',
        checklist_items: ['Cilindro OPC sem riscos', 'Chip verificado', 'Peso inicial conferido na balança'],
        custom_fields: TONER_DEFAULT_FIELDS,
        technical_verdicts: TONER_DEFAULT_VERDICTS,
        is_system: true,
        is_active: true
      },
      {
        id: 'cat-impressora-tanque',
        name: 'Impressora / Multifuncional',
        slug: 'impressora-tanque',
        icon: 'Printer',
        identifier_label: 'Nº de Série',
        inspection_type: 'CHECKLIST',
        checklist_items: ['Cabo de força incluso', 'Cabeça de impressão desentupida', 'Tanque sem vazamentos', 'Traciona papel corretamente'],
        custom_fields: PRINTER_DEFAULT_FIELDS,
        technical_verdicts: WORKBENCH_DEFAULT_VERDICTS,
        is_system: true,
        is_active: true
      }
    ],
    brands: [
      { id: 'brand-hp', name: 'HP', slug: 'hp', is_system: true, is_active: true },
      { id: 'brand-canon', name: 'Canon', slug: 'canon', is_system: true, is_active: true },
      { id: 'brand-epson', name: 'Epson', slug: 'epson', is_system: true, is_active: true },
      { id: 'brand-samsung', name: 'Samsung', slug: 'samsung', is_system: true, is_active: true },
      { id: 'brand-brother', name: 'Brother', slug: 'brother', is_system: true, is_active: true },
      { id: 'brand-xerox', name: 'Xerox', slug: 'xerox', is_system: true, is_active: true },
      { id: 'brand-lexmark', name: 'Lexmark', slug: 'lexmark', is_system: true, is_active: true }
    ],
    models: buildCartridgePresetModels(),
    services: [
      { id: 'srv-recarga', name: 'Recarga de Tinta', code: 'RECARGA', description: 'Injeção de tinta pressurizada e despressurização', default_price: 30.00, estimated_time_minutes: 15, is_active: true, category_ids: ['cartucho-tinta', 'toner-laser'] },
      { id: 'srv-recarga-toner', name: 'Recarga de Toner Laser + Limpeza Cilindro', code: 'RECARGA_TONER', description: 'Desmontagem, remoção de resíduos, troca de pó gráfico e teste', default_price: 65.00, estimated_time_minutes: 30, is_active: true, category_ids: ['toner-laser'] },
      { id: 'srv-verificacao', name: 'Verificação Técnica', code: 'VERIFICACAO', description: 'Análise de circuito eletrônico e bicos injetores', default_price: 10.00, allow_courtesy: true, estimated_time_minutes: 10, is_active: true, category_ids: ['cartucho-tinta', 'toner-laser'] },
      { id: 'srv-teste', name: 'Teste de Impressão', code: 'TESTE', description: 'Impressão de padrão de teste em máquina real', default_price: 5.00, allow_courtesy: true, estimated_time_minutes: 5, is_active: true, category_ids: ['cartucho-tinta'] },
      { id: 'srv-desentupimento', name: 'Desentupimento Ultrassônico', code: 'DESENTUPIMENTO', description: 'Banho químico e ultrassom para desobstrução de injetores secos', default_price: 15.00, estimated_time_minutes: 20, is_active: true, category_ids: ['cartucho-tinta'] },
      { id: 'srv-reset-ecotank', name: 'Limpeza Cabeçote & Reset Almofadas EcoTank', code: 'MANUT_ECOTANK', description: 'Desentupimento de cabeça Piezo, sangria das mangueiras e reset do contador', default_price: 90.00, estimated_time_minutes: 60, is_active: true, category_ids: ['impressora-tanque'] }
    ],
    attributes: [
      { name: 'Cor', key: 'color', data_type: 'select', options: ['Preto', 'Tricolor', 'Ciano', 'Magenta', 'Amarelo'], is_required: true, is_filterable: true, sort_order: 1, is_active: true },
      { name: 'Capacidade XL', key: 'is_xl', data_type: 'boolean', is_required: false, is_filterable: true, sort_order: 2, is_active: true },
      { name: 'Peso Vazio (g)', key: 'empty_weight_grams', data_type: 'decimal', unit: 'g', is_required: false, is_filterable: false, sort_order: 3, is_active: true },
      { name: 'Peso Cheio (g)', key: 'full_weight_grams', data_type: 'decimal', unit: 'g', is_required: false, is_filterable: false, sort_order: 4, is_active: true }
    ],
    fieldDefinitions: [
      { label: 'Peso de Entrada', field_key: 'input_weight_grams', field_type: 'decimal', unit: 'g', is_required: false, sort_order: 1 },
      { label: 'Peso de Saída', field_key: 'output_weight_grams', field_type: 'decimal', unit: 'g', is_required: false, sort_order: 2 },
      { label: 'Teste Elétrico', field_key: 'circuit_test', field_type: 'select', options: ['Aprovado', 'Circuito Queimado', 'Curto'], is_required: false, sort_order: 3 }
    ],
    results: [
      { code: 'OK', label: '100% OK (Testado e Aprovado)', color: 'emerald', is_approval: true, is_active: true },
      { code: 'CID', label: 'CID (Circuito Eletrônico Queimado)', color: 'amber', is_approval: false, is_active: true },
      { code: 'QUEIMADO', label: 'Cabeça Queimada', color: 'rose', is_approval: false, is_active: true },
      { code: 'ENTUPIDO', label: 'Injetor Entupido', color: 'amber', is_approval: false, is_active: true },
      { code: 'FALHA_IMPRESSAO', label: 'Falha de Impressão Persistente', color: 'amber', is_approval: false, is_active: true },
      { code: 'SEM_REPARO', label: 'Sem Reparo (Inviável)', color: 'rose', is_approval: false, is_active: true }
    ],
    workflow: {
      name: 'Fluxo Padrão de Recarga',
      is_default: true,
      states: [
        { id: 'st-rec-recebido', workflow_id: 'wf-recarga', code: 'RECEBIDO', name: 'Recebido (Balcão)', color: 'slate', stage_type: 'RECEBIDO', sort_order: 1, is_initial: true, is_final: false },
        { id: 'st-rec-verificacao', workflow_id: 'wf-recarga', code: 'EM_VERIFICACAO', name: 'Em Verificação', color: 'amber', stage_type: 'EM_ANDAMENTO', sort_order: 2, is_initial: false, is_final: false },
        { id: 'st-rec-recarga', workflow_id: 'wf-recarga', code: 'EM_RECARGA', name: 'Em Recarga', color: 'purple', stage_type: 'EM_ANDAMENTO', sort_order: 3, is_initial: false, is_final: false },
        { id: 'st-rec-teste', workflow_id: 'wf-recarga', code: 'EM_TESTE', name: 'Em Teste', color: 'blue', stage_type: 'EM_ANDAMENTO', sort_order: 4, is_initial: false, is_final: false },
        { id: 'st-rec-pronto', workflow_id: 'wf-recarga', code: 'FINALIZADO', name: 'Pronto p/ Retirada', color: 'emerald', stage_type: 'CONCLUIDO', sort_order: 5, is_initial: false, is_final: true },
        { id: 'st-rec-problema', workflow_id: 'wf-recarga', code: 'COM_PROBLEMA', name: 'Com Problema', color: 'rose', stage_type: 'EM_ANDAMENTO', sort_order: 6, is_initial: false, is_final: false }
      ]
    }
  },

  ASSISTENCIA_INFORMATICA: {
    key: 'ASSISTENCIA_INFORMATICA',
    name: 'Informática, Notebooks & PCs',
    description: 'Manutenção de notebooks, computadores desktop, monitores, placas-mãe e upgrades de hardware.',
    icon: 'Laptop',
    categories: [
      { id: 'cat-notebook', name: 'Notebook', slug: 'notebook', icon: 'Laptop', identifier_label: 'Nº de Série / Service Tag', inspection_type: 'CHECKLIST', checklist_items: ['Acompanha Carregador / Fonte Original', 'Liga normalmente (Dá vídeo)', 'Carcaça / Dobradiça sem trincas', 'Teclado e Touchpad funcionais', 'Tela LCD sem manchas ou linhas'], custom_fields: IT_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true },
      { id: 'cat-computador', name: 'Computador Desktop', slug: 'computador', icon: 'Monitor', identifier_label: 'Nº de Série / Identificador', inspection_type: 'CHECKLIST', checklist_items: ['Gabinete sem avarias', 'Fonte liga corretamente', 'Ventoinhas operando sem ruído'], custom_fields: IT_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true },
      { id: 'cat-monitor', name: 'Monitor', slug: 'monitor', icon: 'Monitor', identifier_label: 'Nº de Série', inspection_type: 'STANDARD', custom_fields: GENERAL_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true },
      { id: 'cat-impressora', name: 'Impressora', slug: 'impressora', icon: 'Printer', identifier_label: 'Nº de Série', inspection_type: 'CHECKLIST', custom_fields: PRINTER_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true },
      { id: 'cat-gpu-placa', name: 'Placa de Vídeo / Hardware', slug: 'placa-video-hardware', icon: 'Cpu', identifier_label: 'Nº de Série', inspection_type: 'STANDARD', custom_fields: IT_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true }
    ],
    brands: [
      { id: 'brand-dell', name: 'Dell', slug: 'dell', is_system: true, is_active: true },
      { id: 'brand-lenovo', name: 'Lenovo', slug: 'lenovo', is_system: true, is_active: true },
      { id: 'brand-acer', name: 'Acer', slug: 'acer', is_system: true, is_active: true },
      { id: 'brand-asus', name: 'Asus', slug: 'asus', is_system: true, is_active: true },
      { id: 'brand-apple', name: 'Apple', slug: 'apple', is_system: true, is_active: true },
      { id: 'brand-positivo', name: 'Positivo', slug: 'positivo', is_system: true, is_active: true },
      { id: 'brand-samsung-inf', name: 'Samsung', slug: 'samsung', is_system: true, is_active: true },
      { id: 'brand-lg-inf', name: 'LG', slug: 'lg', is_system: true, is_active: true }
    ],
    models: [
      { id: 'mod-dell-latitude', category_id: 'cat-notebook', brand_id: 'brand-dell', brand_name: 'Dell', name: 'Dell Latitude 3470', internal_code: 'LAT3470', description: 'Notebook Corporativo 14" Intel Core i5', is_active: true },
      { id: 'mod-dell-inspiron', category_id: 'cat-notebook', brand_id: 'brand-dell', brand_name: 'Dell', name: 'Dell Inspiron 15 3520', internal_code: 'INS3520', description: 'Notebook Dell 15.6" Intel Core i5/i7', is_active: true },
      { id: 'mod-lenovo-ideapad', category_id: 'cat-notebook', brand_id: 'brand-lenovo', brand_name: 'Lenovo', name: 'IdeaPad 3 15ALC6', internal_code: 'IP3', description: 'Notebook Lenovo Ryzen 5', is_active: true },
      { id: 'mod-acer-aspire5', category_id: 'cat-notebook', brand_id: 'brand-acer', brand_name: 'Acer', name: 'Acer Aspire 5 A515', internal_code: 'A515', description: 'Notebook Acer 15.6" Full HD', is_active: true },
      { id: 'mod-macbook-air', category_id: 'cat-notebook', brand_id: 'brand-apple', brand_name: 'Apple', name: 'MacBook Air M1/M2', internal_code: 'MBA-M1', description: 'Ultrabook Apple Silicon 13.3"', is_active: true },
      { id: 'mod-pc-gamer', category_id: 'cat-computador', brand_id: 'brand-asus', brand_name: 'Asus', name: 'Desktop / PC Gamer Custom', internal_code: 'PC-CUST', description: 'Computador de mesa montagem sob medida', is_active: true }
    ],
    services: [
      { id: 'srv-diagnostico-inf', name: 'Diagnóstico Técnico Especializado', code: 'DIAGNOSTICO', description: 'Análise de hardware, placa-mãe, memória e fonte', default_price: 60.00, allow_courtesy: true, estimated_time_minutes: 60, is_active: true, category_ids: ['notebook', 'computador', 'impressora', 'monitor'] },
      { id: 'srv-formatacao', name: 'Formatação & Reinstalação de Sistema', code: 'FORMATACAO', description: 'Instalação de Windows/Linux limpo, backup, drivers e programas essenciais', default_price: 120.00, estimated_time_minutes: 120, is_active: true, category_ids: ['notebook', 'computador'] },
      { id: 'srv-limpeza-preventiva', name: 'Limpeza Preventiva & Troca de Pasta Térmica', code: 'LIMPEZA_PREVENTIVA', description: 'Desmontagem, desobstrução de cooler e pasta térmica de alta condutividade', default_price: 90.00, estimated_time_minutes: 60, is_active: true, category_ids: ['notebook', 'computador', 'placa-video-hardware'] },
      { id: 'srv-upgrade-ssd', name: 'Upgrade de SSD / Memória RAM (Mão de Obra)', code: 'UPGRADE_HARDWARE', description: 'Instalação física, clonagem de sistema ou configuração em BIOS', default_price: 80.00, estimated_time_minutes: 45, is_active: true, category_ids: ['notebook', 'computador'] },
      { id: 'srv-troca-tela-note', name: 'Troca de Tela LCD / LED Notebook', code: 'TROCA_TELA_NOTEBOOK', description: 'Substituição de painel e teste de cabo flat/inverter', default_price: 180.00, estimated_time_minutes: 60, is_active: true, category_ids: ['notebook', 'monitor'] },
      { id: 'srv-troca-teclado-note', name: 'Troca de Teclado Notebook', code: 'TROCA_TECLADO', description: 'Substituição de teclado rebitado ou encaixe padrão', default_price: 110.00, estimated_time_minutes: 90, is_active: true, category_ids: ['notebook'] },
      { id: 'srv-reparo-carcaca', name: 'Reconstrução de Carcaça & Dobradiça', code: 'REPARO_CARCACA', description: 'Recuperação estrutural com resina industrial e ajuste de torque', default_price: 150.00, estimated_time_minutes: 120, is_active: true, category_ids: ['notebook'] },
      { id: 'srv-reparo-placa', name: 'Reparo Avançado de Placa-Mãe', code: 'REPARO_PLACA', description: 'Micro-solda, troca de CI, mosfets ou reballing', default_price: 250.00, estimated_time_minutes: 240, is_active: true, category_ids: ['notebook', 'computador', 'placa-video-hardware'] }
    ],
    attributes: [
      { name: 'Processador', key: 'cpu', data_type: 'text', is_required: false, is_filterable: true, sort_order: 1, is_active: true },
      { name: 'Memória RAM', key: 'ram', data_type: 'select', options: ['4 GB', '8 GB', '16 GB', '32 GB', '64 GB'], is_required: false, is_filterable: true, sort_order: 2, is_active: true },
      { name: 'Armazenamento', key: 'storage', data_type: 'select', options: ['SSD 120GB', 'SSD 240GB', 'SSD 480GB', 'SSD 1TB', 'HD 500GB', 'HD 1TB'], is_required: false, is_filterable: true, sort_order: 3, is_active: true }
    ],
    fieldDefinitions: [
      { label: 'Sintoma Constatado', field_key: 'diagnosed_symptom', field_type: 'text', is_required: false, sort_order: 1 },
      { label: 'Parecer Técnico', field_key: 'tech_opinion', field_type: 'textarea', is_required: false, sort_order: 2 },
      { label: 'Peças Utilizadas', field_key: 'parts_used', field_type: 'text', is_required: false, sort_order: 3 }
    ],
    results: [
      { code: 'APROVADO', label: 'Reparo Concluído com Sucesso', color: 'emerald', is_approval: true, is_active: true },
      { code: 'AGUARDANDO_CLIENTE', label: 'Aguardando Aprovação de Orçamento', color: 'amber', is_approval: false, is_active: true },
      { code: 'AGUARDANDO_PECA', label: 'Aguardando Chegada de Peça', color: 'blue', is_approval: false, is_active: true },
      { code: 'RECUSADO', label: 'Orçamento Recusado pelo Cliente', color: 'slate', is_approval: false, is_active: true },
      { code: 'SEM_REPARO', label: 'Sem Reparo (Placa Inviável)', color: 'rose', is_approval: false, is_active: true }
    ],
    workflow: {
      name: 'Fluxo Assistência Técnica Informática',
      is_default: true,
      states: [
        { id: 'st-inf-recebido', workflow_id: 'wf-informatica', code: 'RECEBIDO', name: 'Recebido na Recepção', color: 'slate', stage_type: 'RECEBIDO', sort_order: 1, is_initial: true, is_final: false },
        { id: 'st-inf-diagnostico', workflow_id: 'wf-informatica', code: 'EM_DIAGNOSTICO', name: 'Em Diagnóstico', color: 'amber', stage_type: 'EM_ANDAMENTO', sort_order: 2, is_initial: false, is_final: false },
        { id: 'st-inf-orcamento', workflow_id: 'wf-informatica', code: 'AGUARDANDO_APROVACAO', name: 'Aguard. Aprovação', color: 'purple', stage_type: 'AGUARDANDO_APROVACAO', sort_order: 3, is_initial: false, is_final: false },
        { id: 'st-inf-peca', workflow_id: 'wf-informatica', code: 'AGUARDANDO_PECA', name: 'Aguard. Peça', color: 'amber', stage_type: 'EM_ANDAMENTO', sort_order: 4, is_initial: false, is_final: false },
        { id: 'st-inf-reparo', workflow_id: 'wf-informatica', code: 'EM_REPARO', name: 'Em Reparo / Bancada', color: 'blue', stage_type: 'EM_ANDAMENTO', sort_order: 5, is_initial: false, is_final: false },
        { id: 'st-inf-testes', workflow_id: 'wf-informatica', code: 'EM_TESTES', name: 'Em Testes Finais', color: 'teal', stage_type: 'EM_ANDAMENTO', sort_order: 6, is_initial: false, is_final: false },
        { id: 'st-inf-pronto', workflow_id: 'wf-informatica', code: 'FINALIZADO', name: 'Pronto p/ Retirada', color: 'emerald', stage_type: 'CONCLUIDO', sort_order: 7, is_initial: false, is_final: true }
      ]
    },
    checklist: {
      name: 'Checklist Entrada de Notebook / PC',
      items: [
        { id: 'chk-inf-1', item_name: 'Acompanha Carregador / Fonte Original', is_required: false, sort_order: 1 },
        { id: 'chk-inf-2', item_name: 'Liga normalmente (Dá vídeo)', is_required: false, sort_order: 2 },
        { id: 'chk-inf-3', item_name: 'Carcaça / Dobradiça possui trincas ou riscos', is_required: false, sort_order: 3 },
        { id: 'chk-inf-4', item_name: 'Teclado e Touchpad funcionais', is_required: false, sort_order: 4 },
        { id: 'chk-inf-5', item_name: 'Tela LCD sem manchas ou linhas', is_required: false, sort_order: 5 }
      ]
    }
  },

  ASSISTENCIA_CELULARES: {
    key: 'ASSISTENCIA_CELULARES',
    name: 'Celulares, Smartphones & Tablets',
    description: 'Troca de tela frontal, bateria, conector de carga, desoxidação e micro-solda em placas mobile.',
    icon: 'Smartphone',
    categories: [
      { id: 'cat-smartphone', name: 'Smartphone', slug: 'smartphone', icon: 'Smartphone', identifier_label: 'IMEI / Nº de Série', inspection_type: 'CHECKLIST', checklist_items: ['Tela liga e dá touch em toda a área', 'Câmera Frontal e Traseira funcionam', 'Microfone e Alto-falantes operacionais', 'Reconhece chip SIM e Wi-Fi', 'Carcaça/Tampa sem marcas de queda'], custom_fields: MOBILE_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true },
      { id: 'cat-tablet', name: 'Tablet', slug: 'tablet', icon: 'Tablet', identifier_label: 'Nº de Série', inspection_type: 'CHECKLIST', checklist_items: ['Display íntegro', 'Conector de carga firme', 'Botões físicos operacionais'], custom_fields: MOBILE_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true },
      { id: 'cat-smartwatch', name: 'Smartwatch / Wearables', slug: 'smartwatch', icon: 'Watch', identifier_label: 'Nº de Série', inspection_type: 'STANDARD', custom_fields: MOBILE_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true }
    ],
    brands: [
      { id: 'brand-apple-cel', name: 'Apple', slug: 'apple', is_system: true, is_active: true },
      { id: 'brand-samsung-cel', name: 'Samsung', slug: 'samsung', is_system: true, is_active: true },
      { id: 'brand-motorola', name: 'Motorola', slug: 'motorola', is_system: true, is_active: true },
      { id: 'brand-xiaomi', name: 'Xiaomi', slug: 'xiaomi', is_system: true, is_active: true },
      { id: 'brand-realme', name: 'Realme', slug: 'realme', is_system: true, is_active: true }
    ],
    models: [
      { id: 'mod-iphone-11', category_id: 'cat-smartphone', brand_id: 'brand-apple-cel', brand_name: 'Apple', name: 'iPhone 11', internal_code: 'IP11', description: 'Smartphone Apple 64GB/128GB', is_active: true },
      { id: 'mod-iphone-13', category_id: 'cat-smartphone', brand_id: 'brand-apple-cel', brand_name: 'Apple', name: 'iPhone 13', internal_code: 'IP13', description: 'Smartphone Apple 128GB/256GB', is_active: true },
      { id: 'mod-iphone-14pro', category_id: 'cat-smartphone', brand_id: 'brand-apple-cel', brand_name: 'Apple', name: 'iPhone 14 Pro', internal_code: 'IP14P', description: 'Smartphone Apple ProMotion OLED', is_active: true },
      { id: 'mod-galaxy-s23', category_id: 'cat-smartphone', brand_id: 'brand-samsung-cel', brand_name: 'Samsung', name: 'Galaxy S23', internal_code: 'S23', description: 'Smartphone Samsung 5G', is_active: true },
      { id: 'mod-galaxy-a54', category_id: 'cat-smartphone', brand_id: 'brand-samsung-cel', brand_name: 'Samsung', name: 'Galaxy A54 5G', internal_code: 'A54', description: 'Samsung Galaxy Linha A', is_active: true },
      { id: 'mod-moto-g54', category_id: 'cat-smartphone', brand_id: 'brand-motorola', brand_name: 'Motorola', name: 'Moto G54 5G', internal_code: 'G54', description: 'Motorola 256GB', is_active: true },
      { id: 'mod-redmi-note13', category_id: 'cat-smartphone', brand_id: 'brand-xiaomi', brand_name: 'Xiaomi', name: 'Redmi Note 13', internal_code: 'RN13', description: 'Xiaomi Redmi Note AMOLED', is_active: true },
      { id: 'mod-ipad-9', category_id: 'cat-tablet', brand_id: 'brand-apple-cel', brand_name: 'Apple', name: 'iPad 9ª Geração (10.2")', internal_code: 'IPAD9', description: 'Tablet Apple 64GB/256GB', is_active: true }
    ],
    services: [
      { id: 'srv-analise-cel', name: 'Análise & Orçamento em Bancada Mobile', code: 'ANALISE_CELULAR', description: 'Abertura técnica, medição de consumo na fonte e parecer', default_price: 50.00, allow_courtesy: true, estimated_time_minutes: 30, is_active: true, category_ids: ['smartphone', 'tablet', 'smartwatch'] },
      { id: 'srv-troca-tela', name: 'Troca de Tela / Módulo Frontal', code: 'TROCA_TELA', description: 'Substituição completa do display touch OLED/IPS e vedação', default_price: 180.00, estimated_time_minutes: 60, is_active: true, category_ids: ['smartphone', 'tablet'] },
      { id: 'srv-troca-bateria', name: 'Troca de Bateria', code: 'TROCA_BATERIA', description: 'Substituição de bateria estufada ou com baixa saúde', default_price: 120.00, estimated_time_minutes: 45, is_active: true, category_ids: ['smartphone', 'tablet', 'smartwatch'] },
      { id: 'srv-conector-carga', name: 'Troca de Conector de Carga (Dock USB)', code: 'CONECTOR_CARGA', description: 'Substituição do conector Tipo-C / Lightning', default_price: 90.00, estimated_time_minutes: 60, is_active: true, category_ids: ['smartphone', 'tablet'] },
      { id: 'srv-desoxidacao', name: 'Desoxidação & Banho Químico (Aparelho Molhado)', code: 'DESOXIDACAO', description: 'Limpeza ultrassônica em álcool isopropílico e recuperação de trilhas', default_price: 140.00, estimated_time_minutes: 120, is_active: true, category_ids: ['smartphone', 'tablet'] },
      { id: 'srv-vidro-traseiro', name: 'Troca de Tampa / Vidro Traseiro', code: 'VIDRO_TRASEIRO', description: 'Remoção a laser e substituição da tampa traseira com cola original', default_price: 160.00, estimated_time_minutes: 90, is_active: true, category_ids: ['smartphone'] },
      { id: 'srv-reparo-placa-cel', name: 'Micro-Solda / Reparo em Placa Mobile', code: 'REPARO_PLACA_CEL', description: 'Reparo de Tristar/Hydra, PMIC, back-light ou áudio IC', default_price: 240.00, estimated_time_minutes: 180, is_active: true, category_ids: ['smartphone', 'tablet'] }
    ],
    attributes: [
      { name: 'Cor do Aparelho', key: 'color', data_type: 'text', is_required: false, is_filterable: true, sort_order: 1, is_active: true },
      { name: 'Capacidade', key: 'storage', data_type: 'select', options: ['64 GB', '128 GB', '256 GB', '512 GB', '1 TB'], is_required: false, is_filterable: true, sort_order: 2, is_active: true },
      { name: 'Senha de Desbloqueio', key: 'device_password', data_type: 'text', is_required: false, is_filterable: false, sort_order: 3, is_active: true }
    ],
    fieldDefinitions: [
      { label: 'Saúde da Bateria (%)', field_key: 'battery_health', field_type: 'decimal', unit: '%', is_required: false, sort_order: 1 },
      { label: 'Condição da Carcaça', field_key: 'chassis_condition', field_type: 'text', is_required: false, sort_order: 2 }
    ],
    results: [
      { code: 'APROVADO', label: 'Reparo Concluído com Sucesso', color: 'emerald', is_approval: true, is_active: true },
      { code: 'AGUARDANDO_APROVACAO', label: 'Aguardando Autorização de Valor', color: 'amber', is_approval: false, is_active: true },
      { code: 'SEM_REPARO', label: 'Sem Reparo Possível', color: 'rose', is_approval: false, is_active: true }
    ],
    workflow: {
      name: 'Fluxo Assistência Celulares',
      is_default: true,
      states: [
        { id: 'st-cel-recebido', workflow_id: 'wf-celular', code: 'RECEBIDO', name: 'Recebido (Balcão)', color: 'slate', stage_type: 'RECEBIDO', sort_order: 1, is_initial: true, is_final: false },
        { id: 'st-cel-analise', workflow_id: 'wf-celular', code: 'EM_ANALISE', name: 'Em Análise', color: 'amber', stage_type: 'EM_ANDAMENTO', sort_order: 2, is_initial: false, is_final: false },
        { id: 'st-cel-aprov', workflow_id: 'wf-celular', code: 'AGUARDANDO_APROVACAO', name: 'Aguard. Aprovação', color: 'purple', stage_type: 'AGUARDANDO_APROVACAO', sort_order: 3, is_initial: false, is_final: false },
        { id: 'st-cel-bancada', workflow_id: 'wf-celular', code: 'EM_REPARO', name: 'Na Bancada', color: 'blue', stage_type: 'EM_ANDAMENTO', sort_order: 4, is_initial: false, is_final: false },
        { id: 'st-cel-testes', workflow_id: 'wf-celular', code: 'EM_TESTES', name: 'Testes Câmera/Touch', color: 'teal', stage_type: 'EM_ANDAMENTO', sort_order: 5, is_initial: false, is_final: false },
        { id: 'st-cel-pronto', workflow_id: 'wf-celular', code: 'FINALIZADO', name: 'Pronto p/ Entrega', color: 'emerald', stage_type: 'CONCLUIDO', sort_order: 6, is_initial: false, is_final: true }
      ]
    },
    checklist: {
      name: 'Checklist Entrada Smartphone',
      items: [
        { id: 'chk-cel-1', item_name: 'Tela liga e dá touch em toda a área', is_required: false, sort_order: 1 },
        { id: 'chk-cel-2', item_name: 'Câmera Frontal e Traseira funcionam', is_required: false, sort_order: 2 },
        { id: 'chk-cel-3', item_name: 'Microfone e Alto-falantes operacionais', is_required: false, sort_order: 3 },
        { id: 'chk-cel-4', item_name: 'Reconhece chip SIM e Wi-Fi', is_required: false, sort_order: 4 },
        { id: 'chk-cel-5', item_name: 'Carcaça/Tampa traseira possui marcas de queda', is_required: false, sort_order: 5 }
      ]
    }
  },

  VIDEOGAMES_ELETRONICOS: {
    key: 'VIDEOGAMES_ELETRONICOS',
    name: 'Videogames, TVs & Eletrônicos',
    description: 'Manutenção de consoles PS5/PS4/Xbox/Switch, controles, Smart TVs e equipamentos de áudio.',
    icon: 'Gamepad2',
    categories: [
      { id: 'cat-console', name: 'Console de Videogame', slug: 'console-videogame', icon: 'Gamepad2', identifier_label: 'Nº de Série / Lacre', inspection_type: 'CHECKLIST', checklist_items: ['Acompanha cabo HDMI / Força', 'Sem selo violado anteriormente', 'Porta HDMI visualmente intacta', 'Liga / Bipa na tomada'], custom_fields: CONSOLE_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true },
      { id: 'cat-controle', name: 'Controle / Joystick', slug: 'controle-joystick', icon: 'Gamepad2', identifier_label: 'Serial / Modelo', inspection_type: 'STANDARD', custom_fields: CONSOLE_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true },
      { id: 'cat-smart-tv', name: 'Smart TV / Display Grande', slug: 'smart-tv', icon: 'Tv', identifier_label: 'Nº de Série / Modelo', inspection_type: 'CHECKLIST', checklist_items: ['Tela sem trincos ou avarias no display', 'Acompanha controle remoto / pés', 'Standby acende normalmente'], custom_fields: CONSOLE_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true },
      { id: 'cat-audio', name: 'Caixa de Som & Áudio', slug: 'caixa-som-audio', icon: 'Speaker', identifier_label: 'Nº de Série', inspection_type: 'STANDARD', custom_fields: GENERAL_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true }
    ],
    brands: [
      { id: 'brand-sony', name: 'Sony PlayStation', slug: 'sony-playstation', is_system: true, is_active: true },
      { id: 'brand-microsoft', name: 'Microsoft Xbox', slug: 'microsoft-xbox', is_system: true, is_active: true },
      { id: 'brand-nintendo', name: 'Nintendo', slug: 'nintendo', is_system: true, is_active: true },
      { id: 'brand-lg-el', name: 'LG', slug: 'lg', is_system: true, is_active: true },
      { id: 'brand-samsung-el', name: 'Samsung', slug: 'samsung', is_system: true, is_active: true },
      { id: 'brand-jbl', name: 'JBL', slug: 'jbl', is_system: true, is_active: true }
    ],
    models: [
      { id: 'mod-ps5', category_id: 'cat-console', brand_id: 'brand-sony', brand_name: 'Sony PlayStation', name: 'PlayStation 5 (PS5)', internal_code: 'PS5-FAT', description: 'Console Sony PS5 Standard / Digital', is_active: true },
      { id: 'mod-ps4', category_id: 'cat-console', brand_id: 'brand-sony', brand_name: 'Sony PlayStation', name: 'PlayStation 4 Slim / Pro', internal_code: 'PS4', description: 'Console Sony PS4', is_active: true },
      { id: 'mod-xbox-ss', category_id: 'cat-console', brand_id: 'brand-microsoft', brand_name: 'Microsoft Xbox', name: 'Xbox Series S', internal_code: 'XSS', description: 'Console Microsoft Xbox Series S 512GB/1TB', is_active: true },
      { id: 'mod-switch-oled', category_id: 'cat-console', brand_id: 'brand-nintendo', brand_name: 'Nintendo', name: 'Nintendo Switch OLED', internal_code: 'NSW-OLED', description: 'Console Híbrido Nintendo Switch', is_active: true },
      { id: 'mod-dualsense', category_id: 'cat-controle', brand_id: 'brand-sony', brand_name: 'Sony PlayStation', name: 'Controle DualSense PS5', internal_code: 'DS5', description: 'Controle sem fio PlayStation 5', is_active: true },
      { id: 'mod-tv-lg-50', category_id: 'cat-smart-tv', brand_id: 'brand-lg-el', brand_name: 'LG', name: 'Smart TV LG 50" 4K UHD', internal_code: 'TV-LG50', description: 'Televisor LED / NanoCell', is_active: true }
    ],
    services: [
      { id: 'srv-diag-game', name: 'Diagnóstico Eletrônico de Bancada', code: 'DIAG_ELETRONICO', description: 'Análise de curto-circuito, fonte, HDMI e temperatura', default_price: 60.00, allow_courtesy: true, estimated_time_minutes: 60, is_active: true, category_ids: ['console-videogame', 'controle-joystick', 'smart-tv', 'caixa-som-audio'] },
      { id: 'srv-limpeza-ps5', name: 'Limpeza Térmica + Pasta / Metal Líquido', code: 'LIMPEZA_TERMICA', description: 'Higienização interna completa e aplicação de metal líquido / thermal pads', default_price: 180.00, estimated_time_minutes: 90, is_active: true, category_ids: ['console-videogame'] },
      { id: 'srv-troca-hdmi', name: 'Troca de Conector HDMI (Micro-Solda)', code: 'TROCA_HDMI', description: 'Substituição de porta HDMI 2.1 em microscópio e reconstrução de trilhas', default_price: 250.00, estimated_time_minutes: 120, is_active: true, category_ids: ['console-videogame', 'smart-tv'] },
      { id: 'srv-drift-controle', name: 'Reparo de Drift Analógico (Hall Effect)', code: 'REPARO_DRIFT', description: 'Troca de potenciômetro / módulo analógico com calibração', default_price: 95.00, estimated_time_minutes: 45, is_active: true, category_ids: ['controle-joystick'] },
      { id: 'srv-reparo-fonte', name: 'Reparo de Fonte Interna / Barramento LED', code: 'REPARO_FONTE', description: 'Recuperação de fonte primária/secundária ou troca de barras de LED', default_price: 190.00, estimated_time_minutes: 150, is_active: true, category_ids: ['console-videogame', 'smart-tv', 'caixa-som-audio'] },
      { id: 'srv-bga-game', name: 'Reparo de Placa Principal / CI Retimer', code: 'REPARO_CI_PLACA', description: 'Substituição de CI HDMI Panasonic, Wi-Fi/BT ou reballing APU', default_price: 320.00, estimated_time_minutes: 240, is_active: true, category_ids: ['console-videogame', 'smart-tv'] }
    ],
    attributes: [
      { name: 'Armazenamento / Polegadas', key: 'specs', data_type: 'text', is_required: false, is_filterable: true, sort_order: 1, is_active: true },
      { name: 'Edição / Versão', key: 'edition', data_type: 'text', is_required: false, is_filterable: true, sort_order: 2, is_active: true }
    ],
    fieldDefinitions: [
      { label: 'Temperatura sob Stress (°C)', field_key: 'stress_temp', field_type: 'decimal', unit: '°C', is_required: false, sort_order: 1 },
      { label: 'Parecer Eletrônico', field_key: 'tech_opinion', field_type: 'textarea', is_required: false, sort_order: 2 }
    ],
    results: [
      { code: 'APROVADO', label: 'Testado 100% em Stress / Vídeo OK', color: 'emerald', is_approval: true, is_active: true },
      { code: 'AGUARDANDO_APROVACAO', label: 'Aguardando Aprovação de Orçamento', color: 'amber', is_approval: false, is_active: true },
      { code: 'SEM_REPARO', label: 'APU / Display em Curto (Inviável)', color: 'rose', is_approval: false, is_active: true }
    ],
    workflow: {
      name: 'Fluxo Eletrônica & Videogames',
      is_default: true,
      states: [
        { id: 'st-gam-recebido', workflow_id: 'wf-games', code: 'RECEBIDO', name: 'Recebido no Balcão', color: 'slate', stage_type: 'RECEBIDO', sort_order: 1, is_initial: true, is_final: false },
        { id: 'st-gam-analise', workflow_id: 'wf-games', code: 'EM_DIAGNOSTICO', name: 'Em Análise Eletrônica', color: 'amber', stage_type: 'EM_ANDAMENTO', sort_order: 2, is_initial: false, is_final: false },
        { id: 'st-gam-orcamento', workflow_id: 'wf-games', code: 'AGUARDANDO_APROVACAO', name: 'Aguard. Aprovação', color: 'purple', stage_type: 'AGUARDANDO_APROVACAO', sort_order: 3, is_initial: false, is_final: false },
        { id: 'st-gam-bancada', workflow_id: 'wf-games', code: 'EM_REPARO', name: 'Bancada / Micro-Solda', color: 'blue', stage_type: 'EM_ANDAMENTO', sort_order: 4, is_initial: false, is_final: false },
        { id: 'st-gam-testes', workflow_id: 'wf-games', code: 'EM_TESTES', name: 'Testes de Stress / HDMI', color: 'teal', stage_type: 'EM_ANDAMENTO', sort_order: 5, is_initial: false, is_final: false },
        { id: 'st-gam-pronto', workflow_id: 'wf-games', code: 'FINALIZADO', name: 'Pronto p/ Retirada', color: 'emerald', stage_type: 'CONCLUIDO', sort_order: 6, is_initial: false, is_final: true }
      ]
    }
  },

  FERRAMENTAS_MOTORES: {
    key: 'FERRAMENTAS_MOTORES',
    name: 'Motores Elétricos & Ferramentas',
    description: 'Manutenção de furadeiras, esmerilhadeiras, compressores e rebobinamento de motores elétricos.',
    icon: 'Wrench',
    categories: [
      { id: 'cat-ferramenta', name: 'Ferramenta Elétrica', slug: 'ferramenta-eletrica', icon: 'Wrench', identifier_label: 'Nº de Série / Patrimônio', inspection_type: 'CHECKLIST', checklist_items: ['Cabo elétrico íntegro', 'Mandril / Porta-bits sem folga', 'Gatilho operacional'], custom_fields: TOOL_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true },
      { id: 'cat-motor', name: 'Motor Elétrico', slug: 'motor-eletrico', icon: 'Zap', identifier_label: 'Nº de Série / Identificador', inspection_type: 'STANDARD', custom_fields: TOOL_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true },
      { id: 'cat-lavadora', name: 'Compressor / Lavadora Alta Pressão', slug: 'compressor-lavadora', icon: 'Wrench', identifier_label: 'Nº de Série', inspection_type: 'STANDARD', custom_fields: TOOL_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true }
    ],
    brands: [
      { id: 'brand-makita', name: 'Makita', slug: 'makita', is_system: true, is_active: true },
      { id: 'brand-bosch', name: 'Bosch', slug: 'bosch', is_system: true, is_active: true },
      { id: 'brand-dewalt', name: 'DeWalt', slug: 'dewalt', is_system: true, is_active: true },
      { id: 'brand-weg', name: 'WEG', slug: 'weg', is_system: true, is_active: true },
      { id: 'brand-vonder', name: 'Vonder', slug: 'vonder', is_system: true, is_active: true },
      { id: 'brand-karcher', name: 'Karcher', slug: 'karcher', is_system: true, is_active: true }
    ],
    models: [
      { id: 'mod-makita-hp1640', category_id: 'cat-ferramenta', brand_id: 'brand-makita', brand_name: 'Makita', name: 'Furadeira de Impacto HP1640', internal_code: 'HP1640', description: 'Furadeira 760W 13mm', is_active: true },
      { id: 'mod-bosch-gbh224', category_id: 'cat-ferramenta', brand_id: 'brand-bosch', brand_name: 'Bosch', name: 'Martelete Perfurador GBH 2-24', internal_code: 'GBH224', description: 'Martelete SDS-Plus 800W', is_active: true },
      { id: 'mod-motor-weg-2cv', category_id: 'cat-motor', brand_id: 'brand-weg', brand_name: 'WEG', name: 'Motor WEG Trifásico 2CV', internal_code: 'WEG2CV', description: 'Motor 4 Polos 220/380V', is_active: true },
      { id: 'mod-karcher-hd585', category_id: 'cat-lavadora', brand_id: 'brand-karcher', brand_name: 'Karcher', name: 'Lavadora Karcher HD 585', internal_code: 'HD585', description: 'Lavadora Profissional Alta Pressão', is_active: true }
    ],
    services: [
      { id: 'srv-rebobinamento', name: 'Rebobinamento de Estator/Induzido', code: 'REBOBINAMENTO', description: 'Rebobinamento completo com fio de cobre esmaltado classe H e verniz', default_price: 180.00, estimated_time_minutes: 180, is_active: true, category_ids: ['motor-eletrico', 'ferramenta-eletrica'] },
      { id: 'srv-troca-escovas', name: 'Troca de Escovas de Carvão', code: 'TROCA_ESCOVAS', description: 'Substituição de carvões gastos e limpeza do coletor', default_price: 45.00, estimated_time_minutes: 30, is_active: true, category_ids: ['ferramenta-eletrica'] },
      { id: 'srv-troca-rolamentos', name: 'Troca de Rolamentos, Selos & Retentores', code: 'TROCA_ROLAMENTOS', description: 'Substituição mecânica de rolamentos, gaxetas e óleo de bomba', default_price: 95.00, estimated_time_minutes: 90, is_active: true, category_ids: ['motor-eletrico', 'ferramenta-eletrica', 'compressor-lavadora'] },
      { id: 'srv-revisao-geral', name: 'Revisão Geral e Lubrificação', code: 'REVISAO_GERAL', description: 'Troca de graxa, limpeza de caixa de engrenagem e teste de isolação', default_price: 80.00, estimated_time_minutes: 60, is_active: true, category_ids: ['motor-eletrico', 'ferramenta-eletrica', 'compressor-lavadora'] }
    ],
    attributes: [
      { name: 'Voltagem', key: 'voltage', data_type: 'select', options: ['110V', '220V', 'Bivolt', 'Trifásico 220/380V'], is_required: false, is_filterable: true, sort_order: 1, is_active: true },
      { name: 'Potência', key: 'power', data_type: 'text', is_required: false, is_filterable: true, sort_order: 2, is_active: true }
    ],
    fieldDefinitions: [
      { label: 'Resistência de Isolação (MΩ)', field_key: 'insulation_resistance', field_type: 'decimal', unit: 'MΩ', is_required: false, sort_order: 1 },
      { label: 'Corrente em Vazio (A)', field_key: 'no_load_current', field_type: 'decimal', unit: 'A', is_required: false, sort_order: 2 }
    ],
    results: [
      { code: 'APROVADO', label: 'Equipamento Revisado e Operacional', color: 'emerald', is_approval: true, is_active: true },
      { code: 'SEM_REPARO', label: 'Induzido Danificado / Inviável', color: 'rose', is_approval: false, is_active: true }
    ],
    workflow: {
      name: 'Fluxo Manutenção Ferramentas e Motores',
      is_default: true,
      states: [
        { id: 'st-mot-recebido', workflow_id: 'wf-motores', code: 'RECEBIDO', name: 'Recepção', color: 'slate', stage_type: 'RECEBIDO', sort_order: 1, is_initial: true, is_final: false },
        { id: 'st-mot-desmontagem', workflow_id: 'wf-motores', code: 'DESMONTAGEM', name: 'Desmontagem & Teste', color: 'amber', stage_type: 'EM_ANDAMENTO', sort_order: 2, is_initial: false, is_final: false },
        { id: 'st-mot-bancada', workflow_id: 'wf-motores', code: 'EM_REBOBINAMENTO', name: 'Na Bancada / Bobinagem', color: 'blue', stage_type: 'EM_ANDAMENTO', sort_order: 3, is_initial: false, is_final: false },
        { id: 'st-mot-testes', workflow_id: 'wf-motores', code: 'TESTES_CARGA', name: 'Teste em Carga', color: 'teal', stage_type: 'EM_ANDAMENTO', sort_order: 4, is_initial: false, is_final: false },
        { id: 'st-mot-pronto', workflow_id: 'wf-motores', code: 'FINALIZADO', name: 'Pronto p/ Retirada', color: 'emerald', stage_type: 'CONCLUIDO', sort_order: 5, is_initial: false, is_final: true }
      ]
    }
  },

  OFICINA_GERAL: {
    key: 'OFICINA_GERAL',
    name: 'Oficina Técnica Geral & Eletro',
    description: 'Estrutura enxuta e flexível para qualquer oficina de assistência técnica, eletrodomésticos e serviços gerais.',
    icon: 'Layers',
    categories: [
      { id: 'cat-geral', name: 'Equipamento Geral', slug: 'equipamento-geral', icon: 'Layers', identifier_label: 'Código / Nº de Série', inspection_type: 'STANDARD', custom_fields: GENERAL_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true },
      { id: 'cat-eletro', name: 'Eletrodoméstico / Portátil', slug: 'eletrodomestico-portatil', icon: 'Zap', identifier_label: 'Nº de Série / Modelo', inspection_type: 'CHECKLIST', checklist_items: ['Cabo de alimentação sem emendas', 'Acessórios completos'], custom_fields: GENERAL_DEFAULT_FIELDS, technical_verdicts: WORKBENCH_DEFAULT_VERDICTS, is_system: true, is_active: true }
    ],
    brands: [
      { id: 'brand-geral', name: 'Genérica / Outras', slug: 'generica', is_system: true, is_active: true },
      { id: 'brand-electrolux', name: 'Electrolux', slug: 'electrolux', is_system: true, is_active: true },
      { id: 'brand-brastemp', name: 'Brastemp', slug: 'brastemp', is_system: true, is_active: true },
      { id: 'brand-mondial', name: 'Mondial', slug: 'mondial', is_system: true, is_active: true }
    ],
    models: [
      { id: 'mod-equipamento-padrao', category_id: 'cat-geral', brand_id: 'brand-geral', brand_name: 'Genérica / Outras', name: 'Equipamento Padrão', internal_code: 'EQP', description: 'Item genérico para manutenção técnica', is_active: true },
      { id: 'mod-eletro-microondas', category_id: 'cat-eletro', brand_id: 'brand-electrolux', brand_name: 'Electrolux', name: 'Micro-ondas / Eletro Portátil', internal_code: 'ELETRO-1', description: 'Atendimento linha branca / portáteis', is_active: true }
    ],
    services: [
      { id: 'srv-orcamento-geral', name: 'Avaliação & Orçamento Técnico', code: 'ORCAMENTO_GERAL', description: 'Inspeção técnica inicial para levantamento de defeito', default_price: 50.00, allow_courtesy: true, estimated_time_minutes: 30, is_active: true, category_ids: ['equipamento-geral', 'eletrodomestico-portatil'] },
      { id: 'srv-manutencao-geral', name: 'Manutenção Preventiva / Corretiva', code: 'MANUTENCAO', description: 'Inspeção, reparo e testes de bancada', default_price: 100.00, estimated_time_minutes: 60, is_active: true, category_ids: ['equipamento-geral', 'eletrodomestico-portatil'] },
      { id: 'srv-troca-peca-geral', name: 'Substituição de Componente / Peça', code: 'TROCA_PECA', description: 'Mão de obra de substituição de componente defeituoso', default_price: 120.00, estimated_time_minutes: 60, is_active: true, category_ids: ['equipamento-geral', 'eletrodomestico-portatil'] }
    ],
    attributes: [
      { name: 'Modelo / Referência', key: 'reference', data_type: 'text', is_required: false, is_filterable: true, sort_order: 1, is_active: true }
    ],
    fieldDefinitions: [
      { label: 'Observação Técnica', field_key: 'tech_notes', field_type: 'textarea', is_required: false, sort_order: 1 }
    ],
    results: [
      { code: 'APROVADO', label: 'Serviço Concluído com Sucesso', color: 'emerald', is_approval: true, is_active: true },
      { code: 'SEM_REPARO', label: 'Sem Condições de Reparo', color: 'rose', is_approval: false, is_active: true }
    ],
    workflow: {
      name: 'Fluxo Genérico de Serviços',
      is_default: true,
      states: [
        { id: 'st-ger-recebido', workflow_id: 'wf-geral', code: 'RECEBIDO', name: 'Recebido', color: 'slate', stage_type: 'RECEBIDO', sort_order: 1, is_initial: true, is_final: false },
        { id: 'st-ger-orcamento', workflow_id: 'wf-geral', code: 'AGUARDANDO_APROVACAO', name: 'Aguard. Aprovação', color: 'amber', stage_type: 'AGUARDANDO_APROVACAO', sort_order: 2, is_initial: false, is_final: false },
        { id: 'st-ger-execucao', workflow_id: 'wf-geral', code: 'EM_EXECUCAO', name: 'Em Execução', color: 'blue', stage_type: 'EM_ANDAMENTO', sort_order: 3, is_initial: false, is_final: false },
        { id: 'st-ger-pronto', workflow_id: 'wf-geral', code: 'FINALIZADO', name: 'Concluído', color: 'emerald', stage_type: 'CONCLUIDO', sort_order: 4, is_initial: false, is_final: true }
      ]
    }
  }
};

export const SEGMENT_PRESETS = BUSINESS_PRESETS;

// ============================================================================
// 2. SEED DATA (COMPANIES, PLANS, USERS & DEMO DATA)
// ============================================================================

export const MOCK_COMPANY_SUPREME: Company = {
  id: 'b2000000-0000-0000-0000-000000000001',
  corporate_name: 'Supreme Soluções Tecnológicas LTDA',
  trade_name: 'Supreme Informática & Recargas',
  cnpj: '12.345.678/0001-90',
  phone: '(11) 3456-7890',
  whatsapp: '(11) 98765-4321',
  email: 'contato@supreme.com.br',
  address: 'Av. Paulista, 1000 - Bela Vista',
  city: 'São Paulo',
  state: 'SP',
  zip_code: '01310-100',
  responsible_name: 'Carlos Oliveira',
  active_template_keys: ['RECARGA_CARTUCHOS', 'ASSISTENCIA_INFORMATICA', 'ASSISTENCIA_CELULARES'],
  is_active: true,
  created_at: new Date('2026-01-01').toISOString(),
  updated_at: new Date('2026-01-01').toISOString()
};

export const MOCK_COMPANY_ALFA: Company = {
  id: 'b2000000-0000-0000-0000-000000000002',
  corporate_name: 'Alfa Motores & Ferramentas LTDA',
  trade_name: 'Alfa Oficina e Motores',
  cnpj: '98.765.432/0001-10',
  phone: '(19) 3210-9876',
  whatsapp: '(19) 99876-5432',
  email: 'contato@alfamotores.com.br',
  address: 'Rua Barão de Jaguara, 500 - Centro',
  city: 'Campinas',
  state: 'SP',
  zip_code: '13015-001',
  responsible_name: 'Marcos Almeida',
  active_template_keys: ['FERRAMENTAS_MOTORES', 'OFICINA_GERAL'],
  is_active: true,
  created_at: new Date('2026-02-01').toISOString(),
  updated_at: new Date('2026-02-01').toISOString()
};

export const MOCK_COMPANIES: Company[] = [
  MOCK_COMPANY_SUPREME,
  MOCK_COMPANY_ALFA
];

export interface SystemModuleDef {
  key: string;
  label: string;
  description: string;
  category: 'Atendimento & Balcão' | 'Oficina & Bancada' | 'Financeiro & Gestão' | 'Segurança & Multi-Loja';
  keywords: string[];
}

export const SYSTEM_MODULES: SystemModuleDef[] = [
  {
    key: 'balcao_os',
    label: 'Recepção de Balcão & Ordens de Serviço',
    description: 'Abertura rápida de OS 1:N, histórico de entradas e baixa de entregas.',
    category: 'Atendimento & Balcão',
    keywords: ['ordens de serviço', 'recepção de balcão', 'atendimentos ilimitados', 'emissão de comandas']
  },
  {
    key: 'comandas_qr',
    label: 'Comandas Térmicas (58mm e 80mm) & QR Code',
    description: 'Impressão térmica em 1 ou 2 vias e rastreio online público via QR Code.',
    category: 'Atendimento & Balcão',
    keywords: ['comandas térmicas', 'qr code', 'rastreio online']
  },
  {
    key: 'clientes_whatsapp',
    label: 'Gestão de Clientes & Notificação WhatsApp',
    description: 'Cadastro rápido de clientes e disparo de aviso de OS pronta em 1 clique.',
    category: 'Atendimento & Balcão',
    keywords: ['cadastro rápido de clientes', 'gestão de clientes', 'notificação whatsapp']
  },
  {
    key: 'whatsapp_api',
    label: 'API Oficial do WhatsApp (Meta Cloud)',
    description: 'Disparos automáticos pela API oficial da Meta (abertura, OS pronta, aprovação de fotos) com controle de entrega e custo zero de plataforma.',
    category: 'Atendimento & Balcão',
    keywords: ['api oficial', 'whatsapp cloud', 'whatsapp api']
  },
  {
    key: 'catalogo_modelos',
    label: 'Catálogo de Modelos, Marcas & Serviços',
    description: 'Tabela padronizada de equipamentos, insumos, marcas e preços sugeridos.',
    category: 'Atendimento & Balcão',
    keywords: ['tabela de modelos', 'catálogo de modelos']
  },
  {
    key: 'bancada_kanban',
    label: 'Bancada Técnica Kanban & Laudos',
    description: 'Fila visual em tempo real para técnicos, checklists e diagnóstico.',
    category: 'Oficina & Bancada',
    keywords: ['kanban técnico', 'bancada técnica']
  },
  {
    key: 'pesagem_precisao',
    label: 'Pesagem de Precisão (Entrada vs Saída)',
    description: 'Cálculo automático de gramas injetados e controle de circuito (CID).',
    category: 'Oficina & Bancada',
    keywords: ['pesagem de precisão']
  },
  {
    key: 'frente_caixa',
    label: 'Frente de Caixa Diário (PDV)',
    description: 'Abertura de turno, fundo de troco, sangrias, suprimentos e fechamento.',
    category: 'Financeiro & Gestão',
    keywords: ['frente de caixa', 'pdv']
  },
  {
    key: 'relatorios_financeiros',
    label: 'Relatórios de Faturamento & Comissões',
    description: 'Indicadores financeiros por forma de pagamento e produtividade técnica.',
    category: 'Financeiro & Gestão',
    keywords: ['relatórios de faturamento', 'relatórios financeiros']
  },
  {
    key: 'permissoes_rbac',
    label: 'Gestão de Permissões Granulares (RBAC)',
    description: 'Grupos de acesso personalizados e alçada máxima de desconto por operador.',
    category: 'Segurança & Multi-Loja',
    keywords: ['permissões granulares', 'rbac']
  },
  {
    key: 'auditoria_lgpd',
    label: 'Auditoria Imutável & Backup Completo LGPD',
    description: 'Trilha de auditoria de ações críticas, exportação de dados e anonimização.',
    category: 'Segurança & Multi-Loja',
    keywords: ['auditoria imutável', 'backup completo lgpd', 'auditoria completa']
  },
  {
    key: 'multi_segmento',
    label: 'Múltiplos Segmentos Simultâneos',
    description: 'Atuação combinada em recargas, informática, celulares e oficinas.',
    category: 'Segurança & Multi-Loja',
    keywords: ['múltiplos segmentos']
  },
  {
    key: 'sessao_unica',
    label: 'Sessão Única e Segurança Avançada',
    description: 'Proteção contra logins simultâneos na mesma conta e auto-logout por inatividade.',
    category: 'Segurança & Multi-Loja',
    keywords: ['sessão única', 'segurança avançada']
  }
];

const ESSENTIAL_MODULE_KEYS = ['balcao_os', 'comandas_qr', 'clientes_whatsapp', 'catalogo_modelos', 'bancada_kanban'];
const BASIC_MODULE_KEYS = [...ESSENTIAL_MODULE_KEYS, 'pesagem_precisao', 'frente_caixa', 'relatorios_financeiros'];

export const MOCK_PLANS: Plan[] = [
  {
    id: 'a1000000-0000-0000-0000-000000000001',
    name: 'Plano Inicial',
    code: 'INICIAL',
    description: '1 Administrador, 3 Atendentes, 1 Técnico',
    max_users: 3,
    monthly_price: 19.90,
    extra_user_price: 15.00,
    features: SYSTEM_MODULES.filter(m => ESSENTIAL_MODULE_KEYS.includes(m.key)).map(m => m.label),
    is_active: true
  },
  {
    id: 'a1000000-0000-0000-0000-000000000002',
    name: 'Plano Básico',
    code: 'BASICO',
    description: '1 Administrador, 5 Atendentes, 2 Técnicos',
    max_users: 5,
    monthly_price: 39.90,
    extra_user_price: 15.00,
    features: SYSTEM_MODULES.filter(m => BASIC_MODULE_KEYS.includes(m.key)).map(m => m.label),
    is_active: true
  },
  {
    id: 'a1000000-0000-0000-0000-000000000003',
    name: 'Plano Profissional',
    code: 'PROFISSIONAL',
    description: '2 Administradores, 10 Atendentes, 5 Técnicos',
    max_users: 10,
    monthly_price: 59.90,
    extra_user_price: 15.00,
    features: SYSTEM_MODULES.map(m => m.label),
    is_active: true
  }
];

export const MOCK_SUBSCRIPTIONS: Subscription[] = [
  {
    id: 'sub-supreme-01',
    tenant_id: MOCK_COMPANY_SUPREME.id,
    plan_id: 'a1000000-0000-0000-0000-000000000003',
    status: 'ACTIVE',
    starts_at: '2026-01-01T00:00:00Z',
    extra_users: 2,
    custom_price: 149.90,
    billing_cycle: 'MONTHLY',
    notes: 'Cliente modelo - 10 usuários contratados'
  },
  {
    id: 'sub-alfa-02',
    tenant_id: MOCK_COMPANY_ALFA.id,
    plan_id: 'a1000000-0000-0000-0000-000000000002',
    status: 'ACTIVE',
    starts_at: '2026-02-01T00:00:00Z',
    extra_users: 0,
    billing_cycle: 'MONTHLY'
  }
];

export const DEFAULT_PERMISSION_GROUPS: PermissionGroup[] = [
  {
    id: 'default-admin-group',
    name: 'Administrador (Acesso Total)',
    description: 'Controle total da empresa, gestão financeira, relatórios, equipe e configurações.',
    is_system_default: true,
    default_role: 'ADMINISTRADOR',
    default_max_discount_percent: 100,
    permissions: {
      create_entry: true,
      view_entries: true,
      edit_entry: true,
      register_delivery: true,
      close_uncompleted_entry: true,
      apply_discount_on_delivery: true,
      allow_zero_value_delivery: true,
      print_ticket: true,
      view_customers: true,
      create_customer: true,
      edit_customer: true,
      technical_workbench: true,
      update_tech_status: true,
      transfer_assigned_tech_order: true,
      edit_other_technician_orders: true,
      adjust_item_services: true,
      change_item_model: true,
      customize_kanban: true,
      reopen_entry: true,
      edit_delivered_order: true,
      delete_entry: true,
      change_assigned_technician: true,
      manage_models: true,
      manage_services: true,
      manage_prices: true,
      view_financial_reports: true,
      view_dashboard: true,
      view_audit_logs: true,
      manage_company: true,
      manage_users: true,
      cash_register_operate: true,
      cash_register_sangria: true,
      cash_register_close: true,
      cash_register_view_expected: true,
      view_pickup_reminders: true,
      manage_pickup_reminders: true
    }
  },
  {
    id: 'default-attendant-group',
    name: 'Atendente (Balcão de Atendimento)',
    description: 'Abertura de ordens de serviço, emissão de tickets, cadastro de clientes e baixa de entrega.',
    is_system_default: true,
    default_role: 'ATENDENTE',
    default_max_discount_percent: 10,
    permissions: {
      create_entry: true,
      view_entries: true,
      edit_entry: false,
      register_delivery: true,
      close_uncompleted_entry: false,
      apply_discount_on_delivery: true,
      allow_zero_value_delivery: false,
      print_ticket: true,
      view_customers: true,
      create_customer: true,
      edit_customer: true,
      technical_workbench: false,
      update_tech_status: false,
      transfer_assigned_tech_order: false,
      edit_other_technician_orders: false,
      adjust_item_services: false,
      change_item_model: false,
      customize_kanban: false,
      reopen_entry: false,
      edit_delivered_order: false,
      delete_entry: false,
      change_assigned_technician: false,
      manage_models: false,
      manage_services: false,
      manage_prices: false,
      view_financial_reports: false,
      view_dashboard: true,
      view_audit_logs: false,
      manage_company: false,
      manage_users: false,
      cash_register_operate: true,
      cash_register_sangria: true,
      cash_register_close: true,
      cash_register_view_expected: false,
      view_pickup_reminders: true,
      manage_pickup_reminders: false
    }
  },
  {
    id: 'default-tech-group',
    name: 'Técnico (Bancada & Oficina)',
    description: 'Acesso à bancada técnica Kanban, execução de testes, pesagem e diagnóstico de itens.',
    is_system_default: true,
    default_role: 'TECNICO',
    default_max_discount_percent: 0,
    permissions: {
      create_entry: false,
      view_entries: false,
      edit_entry: false,
      register_delivery: false,
      close_uncompleted_entry: false,
      apply_discount_on_delivery: false,
      allow_zero_value_delivery: false,
      print_ticket: false,
      view_customers: false,
      create_customer: false,
      edit_customer: false,
      technical_workbench: true,
      update_tech_status: true,
      transfer_assigned_tech_order: false,
      edit_other_technician_orders: false,
      adjust_item_services: false,
      change_item_model: false,
      customize_kanban: false,
      reopen_entry: false,
      edit_delivered_order: false,
      delete_entry: false,
      change_assigned_technician: false,
      manage_models: false,
      manage_services: false,
      manage_prices: false,
      view_financial_reports: false,
      view_dashboard: true,
      view_audit_logs: false,
      manage_company: false,
      manage_users: false,
      cash_register_operate: false,
      cash_register_sangria: false,
      cash_register_close: false,
      cash_register_view_expected: false,
      view_pickup_reminders: false,
      manage_pickup_reminders: false
    }
  }
];

export function buildDefaultPermissionGroupsForTenant(tenantId: string): PermissionGroup[] {
  const adminBase = DEFAULT_PERMISSION_GROUPS[0];
  const attendantBase = DEFAULT_PERMISSION_GROUPS[1];
  const techBase = DEFAULT_PERMISSION_GROUPS[2];
  return [
    {
      ...adminBase,
      id: `default-admin-${tenantId}`,
      tenant_id: tenantId,
      name: 'Administrador',
      is_system_default: true,
      default_inactivity_timeout_minutes: 0,
      permissions: { ...(adminBase?.permissions || {}) }
    },
    {
      ...attendantBase,
      id: `default-attendant-${tenantId}`,
      tenant_id: tenantId,
      name: 'Atendente',
      is_system_default: true,
      default_inactivity_timeout_minutes: 0,
      permissions: { ...(attendantBase?.permissions || {}) }
    },
    {
      ...techBase,
      id: `default-tech-${tenantId}`,
      tenant_id: tenantId,
      name: 'Técnico',
      is_system_default: true,
      default_inactivity_timeout_minutes: 0,
      permissions: { ...(techBase?.permissions || {}) }
    }
  ];
}

// SECURITY: demo credentials are only available outside production builds.
// In production, profiles must come from the database with hashed passwords.
const demoPassword = (pwd: string): string | undefined =>
  process.env.NODE_ENV === 'production' ? undefined : pwd;

export const MOCK_PROFILES: Profile[] = process.env.NODE_ENV === 'production' ? [] : [
  {
    id: 'd4000000-0000-0000-0000-000000000099',
    tenant_id: MOCK_COMPANY_SUPREME.id,
    full_name: 'Super Administrador',
    email: 'super@supreme.com.br',
    password: demoPassword('super123'),
    phone: '(11) 99999-0000',
    role: 'SUPER_ADMIN',
    max_discount_percent: 100,
    is_active: true,
    created_at: new Date('2026-01-01').toISOString()
  },
  {
    id: 'd4000000-0000-0000-0000-000000000001',
    tenant_id: MOCK_COMPANY_SUPREME.id,
    full_name: 'Carlos Oliveira (Admin)',
    email: 'admin@supreme.com.br',
    password: demoPassword('admin123'),
    phone: '(11) 98765-1001',
    role: 'ADMINISTRADOR',
    group_id: 'default-admin-group',
    group_name: 'Administrador (Acesso Total)',
    max_discount_percent: 100,
    is_active: true,
    created_at: new Date('2026-01-01').toISOString()
  },
  {
    id: 'd4000000-0000-0000-0000-000000000002',
    tenant_id: MOCK_COMPANY_SUPREME.id,
    full_name: 'Mariana Santos (Atendente 1)',
    email: 'atendente1@supreme.com.br',
    password: demoPassword('atendente123'),
    phone: '(11) 98765-2001',
    role: 'ATENDENTE',
    group_id: 'default-attendant-group',
    group_name: 'Atendente (Balcão de Atendimento)',
    max_discount_percent: 10,
    is_active: true,
    created_at: new Date('2026-01-01').toISOString()
  },
  {
    id: 'd4000000-0000-0000-0000-000000000004',
    tenant_id: MOCK_COMPANY_SUPREME.id,
    full_name: 'Lucas Lima (Atendente 2)',
    email: 'atendente2@supreme.com.br',
    password: demoPassword('atendente123'),
    phone: '(11) 98765-2002',
    role: 'ATENDENTE',
    group_id: 'default-attendant-group',
    group_name: 'Atendente (Balcão de Atendimento)',
    max_discount_percent: 10,
    is_active: true,
    created_at: new Date('2026-01-01').toISOString()
  },
  {
    id: 'd4000000-0000-0000-0000-000000000003',
    tenant_id: MOCK_COMPANY_SUPREME.id,
    full_name: 'Rafael Souza (Técnico 1)',
    email: 'tecnico1@supreme.com.br',
    password: demoPassword('tecnico123'),
    phone: '(11) 98765-3001',
    role: 'TECNICO',
    group_id: 'default-tech-group',
    group_name: 'Técnico (Bancada & Oficina)',
    max_discount_percent: 0,
    is_active: true,
    created_at: new Date('2026-01-01').toISOString()
  },
  {
    id: 'd4000000-0000-0000-0000-000000000006',
    tenant_id: MOCK_COMPANY_SUPREME.id,
    full_name: 'Marcos Rocha (Técnico 2)',
    email: 'tecnico2@supreme.com.br',
    password: demoPassword('tecnico123'),
    phone: '(11) 98765-3002',
    role: 'TECNICO',
    group_id: 'default-tech-group',
    group_name: 'Técnico (Bancada & Oficina)',
    max_discount_percent: 0,
    is_active: true,
    created_at: new Date('2026-01-01').toISOString()
  }
];

export const MOCK_CUSTOMERS: Customer[] = [];

// Initial Categories, Brands, Models & Services (Clean State for Manual Population)
const INITIAL_CATEGORIES: ItemCategory[] = [];

const INITIAL_BRANDS: Brand[] = [];

const INITIAL_MODELS: ItemModel[] = [];

const INITIAL_SERVICES: Service[] = [];

const INITIAL_WORKFLOW_STATES: WorkflowState[] = [
  { id: 'a4000000-0000-0000-0000-000000000001', tenant_id: MOCK_COMPANY_SUPREME.id, workflow_id: 'a3000000-0000-0000-0000-000000000001', code: 'RECEBIDO', name: 'Recebido na Recepção', color: 'slate', stage_type: 'RECEBIDO', sort_order: 1, is_initial: true, is_final: false },
  { id: 'a4000000-0000-0000-0000-000000000002', tenant_id: MOCK_COMPANY_SUPREME.id, workflow_id: 'a3000000-0000-0000-0000-000000000001', code: 'AGUARDANDO_VERIFICACAO', name: 'Aguard. Verificação', color: 'amber', stage_type: 'EM_ANDAMENTO', sort_order: 2, is_initial: false, is_final: false },
  { id: 'a4000000-0000-0000-0000-000000000003', tenant_id: MOCK_COMPANY_SUPREME.id, workflow_id: 'a3000000-0000-0000-0000-000000000001', code: 'EM_VERIFICACAO', name: 'Em Verificação', color: 'amber', stage_type: 'EM_ANDAMENTO', sort_order: 3, is_initial: false, is_final: false },
  { id: 'a4000000-0000-0000-0000-000000000004', tenant_id: MOCK_COMPANY_SUPREME.id, workflow_id: 'a3000000-0000-0000-0000-000000000001', code: 'AGUARDANDO_RECARGA', name: 'Aguard. Execução / Recarga', color: 'purple', stage_type: 'EM_ANDAMENTO', sort_order: 4, is_initial: false, is_final: false },
  { id: 'a4000000-0000-0000-0000-000000000005', tenant_id: MOCK_COMPANY_SUPREME.id, workflow_id: 'a3000000-0000-0000-0000-000000000001', code: 'EM_RECARGA', name: 'Em Execução / Bancada', color: 'purple', stage_type: 'EM_ANDAMENTO', sort_order: 5, is_initial: false, is_final: false },
  { id: 'a4000000-0000-0000-0000-000000000006', tenant_id: MOCK_COMPANY_SUPREME.id, workflow_id: 'a3000000-0000-0000-0000-000000000001', code: 'AGUARDANDO_TESTE', name: 'Aguard. Testes', color: 'blue', stage_type: 'EM_ANDAMENTO', sort_order: 6, is_initial: false, is_final: false },
  { id: 'a4000000-0000-0000-0000-000000000007', tenant_id: MOCK_COMPANY_SUPREME.id, workflow_id: 'a3000000-0000-0000-0000-000000000001', code: 'EM_TESTE', name: 'Em Testes Finais', color: 'blue', stage_type: 'EM_ANDAMENTO', sort_order: 7, is_initial: false, is_final: false },
  { id: 'a4000000-0000-0000-0000-000000000008', tenant_id: MOCK_COMPANY_SUPREME.id, workflow_id: 'a3000000-0000-0000-0000-000000000001', code: 'FINALIZADO', name: 'Pronto p/ Retirada', color: 'emerald', stage_type: 'CONCLUIDO', sort_order: 8, is_initial: false, is_final: true },
  { id: 'a4000000-0000-0000-0000-000000000009', tenant_id: MOCK_COMPANY_SUPREME.id, workflow_id: 'a3000000-0000-0000-0000-000000000001', code: 'ENTREGUE', name: 'Entregue ao Cliente', color: 'slate', stage_type: 'CONCLUIDO', sort_order: 9, is_initial: false, is_final: true },
  { id: 'a4000000-0000-0000-0000-000000000010', tenant_id: MOCK_COMPANY_SUPREME.id, workflow_id: 'a3000000-0000-0000-0000-000000000001', code: 'COM_PROBLEMA', name: 'Com Problema / Aguardando', color: 'rose', stage_type: 'EM_ANDAMENTO', sort_order: 10, is_initial: false, is_final: false },
  { id: 'a4000000-0000-0000-0000-000000000011', tenant_id: MOCK_COMPANY_SUPREME.id, workflow_id: 'a3000000-0000-0000-0000-000000000001', code: 'SEM_REPARO', name: 'Sem Reparo (Inviável)', color: 'rose', stage_type: 'CONCLUIDO', sort_order: 11, is_initial: false, is_final: true }
];

const INITIAL_CHECKLISTS: ChecklistTemplate[] = [];

export const INITIAL_SERVICE_ORDERS: ServiceOrder[] = [];

export const INITIAL_PAYMENTS: Payment[] = [];

export const INITIAL_AUDIT_LOGS: AuditLog[] = [];

export function buildFullReceiptCopyConfig(overrides?: Partial<ReceiptCopyConfig>): ReceiptCopyConfig {
  return {
    custom_title: undefined,
    section_order: [...DEFAULT_RECEIPT_SECTION_ORDER],
    section_align: { ...DEFAULT_RECEIPT_SECTION_ALIGN },
    show_header_slogan: true,
    show_company_cnpj: true,
    show_company_contact: true,
    show_company_address: true,
    show_attendant: true,
    show_technician: true,
    show_customer_phone: true,
    show_customer_document: true,
    show_items: true,
    show_item_serial: true,
    show_item_services: true,
    show_reported_issue: true,
    show_checklist: true,
    show_accessories: true,
    show_notes: true,
    show_prices: true,
    show_payment_details: true,
    show_qr_code: true,
    show_footer_terms: true,
    show_customer_signature: true,
    show_attendant_signature: false,
    ...overrides
  };
}

export function buildCompactReceiptCopyConfig(overrides?: Partial<ReceiptCopyConfig>): ReceiptCopyConfig {
  return {
    custom_title: undefined,
    section_order: [...DEFAULT_RECEIPT_SECTION_ORDER],
    section_align: { ...DEFAULT_RECEIPT_SECTION_ALIGN },
    show_header_slogan: true,
    show_company_cnpj: false,
    show_company_contact: true,
    show_company_address: false,
    show_attendant: false,
    show_technician: false,
    show_customer_phone: false,
    show_customer_document: false,
    show_items: true,
    show_item_serial: true,
    show_item_services: false,
    show_reported_issue: false,
    show_checklist: false,
    show_accessories: false,
    show_notes: false,
    show_prices: true,
    show_payment_details: false,
    show_qr_code: true,
    show_footer_terms: true,
    show_customer_signature: false,
    show_attendant_signature: false,
    ...overrides
  };
}

export function resolveReceiptCopyConfig(settings: CompanySettings, copyNumber: 1 | 2): ReceiptCopyConfig {
  const baseFromLegacy: ReceiptCopyConfig = {
    custom_title: undefined,
    section_order: [...DEFAULT_RECEIPT_SECTION_ORDER],
    section_align: { ...DEFAULT_RECEIPT_SECTION_ALIGN },
    show_header_slogan: true,
    show_company_cnpj: settings.show_company_cnpj ?? true,
    show_company_contact: settings.show_company_contact ?? true,
    show_company_address: settings.show_company_address ?? true,
    show_attendant: true,
    show_technician: settings.show_technician_on_receipt ?? true,
    show_customer_phone: true,
    show_customer_document: true,
    show_items: true,
    show_item_serial: true,
    show_item_services: true,
    show_reported_issue: settings.show_reported_issue_on_receipt ?? true,
    show_checklist: settings.show_checklist_on_receipt ?? true,
    show_accessories: settings.show_accessories_on_receipt ?? true,
    show_notes: true,
    show_prices: settings.show_prices_on_receipt ?? true,
    show_payment_details: true,
    show_qr_code: settings.show_qr_code_on_receipt ?? true,
    show_footer_terms: true,
    show_customer_signature: settings.show_customer_signature_line ?? true,
    show_attendant_signature: settings.show_attendant_signature_line ?? false
  };

  const saved = copyNumber === 1 ? settings.receipt_copy_1_config : settings.receipt_copy_2_config;
  if (!saved || typeof saved !== 'object') {
    return baseFromLegacy;
  }
  const merged: ReceiptCopyConfig = {
    ...baseFromLegacy,
    ...saved,
    section_order: normalizeReceiptSectionOrder(saved.section_order),
    section_align: {
      ...DEFAULT_RECEIPT_SECTION_ALIGN,
      ...(saved.section_align || {})
    }
  };
  return {
    ...merged,
    layout_rows: saved.layout_rows ? resolveReceiptLayoutRows(merged) : undefined
  };
}

export const MOCK_COMPANY_SETTINGS: CompanySettings = {
  id: 'sett-001',
  tenant_id: MOCK_COMPANY_SUPREME.id,
  active_templates: ['RECARGA_CARTUCHOS', 'ASSISTENCIA_INFORMATICA', 'ASSISTENCIA_CELULARES'],
  thermal_paper_width_mm: 80,
  printer_paper_width: '80mm',
  printer_font_size: 'normal',
  printer_density: 'normal',
  print_entry_copies: 2, // Por padrão: 2 vias na entrada (1ª Via Loja/Oficina + 2ª Via Cliente)
  print_delivery_copies: 1, // Por padrão: 1 via na entrega (Comprovante do Cliente)
  auto_print_on_entry: true,
  auto_print_on_delivery: true,
  print_dispatch_mode: 'BROWSER',
  direct_print_on_button_click: false,
  allow_per_terminal_printer: true,
  default_printer_mode: 'ESC_POS_NETWORK',
  default_printer_name: '',
  default_printer_host: '',
  default_printer_port: 9100,
  printer_auto_cut: true,
  show_prices_on_receipt: true,
  show_qr_code_on_receipt: true,
  show_checklist_on_receipt: true,
  show_accessories_on_receipt: true,
  show_reported_issue_on_receipt: true,
  show_technician_on_receipt: true,
  show_customer_signature_line: true,
  show_attendant_signature_line: false,
  show_company_cnpj: true,
  show_company_contact: true,
  show_company_address: true,
  receipt_header: 'Especialistas em Cartuchos, Toners, Informática e Manutenção Especializada',
  receipt_header_note: 'Agradecemos a preferência! Tradição e qualidade no atendimento.',
  receipt_footer: 'Garantia legal de 90 dias para serviços executados. Equipamentos prontos não retirados em 90 dias estão sujeitos a cobrança de taxa de guarda ou descarte conforme Art. 1.275 do Código Civil.',
  receipt_footer_note: 'Acompanhe online com o QR Code ao lado.',
  receipt_delivery_footer: 'Declaro que retirei o equipamento testado, conferido e em perfeitas condições de funcionamento.',
  require_customer_document: false,
  require_item_serial: true,
  require_technician_on_entry: false,
  sku_mode: 'AUTO_INCREMENT',
  sku_prefix: 'OS-',
  sku_start_number: 1,
  sku_digits: 4,
  item_description_display_mode: 'BASIC',
  technician_group_ids: ['default-tech-group'],
  receipt_copy_1_config: buildFullReceiptCopyConfig(),
  receipt_copy_2_config: buildFullReceiptCopyConfig(),
  receipt_style_config: { ...DEFAULT_RECEIPT_STYLE_CONFIG },
  cash_register_mode: 'SHARED',
  cash_register_policy: 'AUTO_OPEN',
  default_cash_register_float: 0,
  external_payment_mode: false,
  require_nfce_on_external_delivery: false,
  external_payment_method_mode: 'NONE',
  sync_operation_mode: 'CLOUD_ONLY',
  lan_hub_url: '',
  lan_hub_token: '',
  lan_hub_port: 4321,
  lan_hub_auto_fallback: true
};

export const DEFAULT_PLATFORM_SETTINGS: PlatformSaasSettings = {
  id: 'global',
  platform_name: 'Agil OS',
  support_whatsapp: '5511999999999',
  support_email: 'suporte@supremeapps.com.br',
  pix_key: 'pix@supremeapps.com.br',
  pix_beneficiary: 'SUPREME INFORMATICA SISTEMAS',
  pix_city: 'SAO PAULO',
  default_trial_days: 14,
  annual_discount_percent: 20,
  global_announcement: '',
  global_announcement_type: 'info'
};

// ============================================================================
// 3. APPSTORE CLASS IMPLEMENTATION (GENERIC STORE LAYER)
// ============================================================================

export class AppStore {
  private static memoryStore: any = null;

  private static getStoreData() {
    if (typeof window === 'undefined') {
      if (!this.memoryStore) {
        this.memoryStore = {
          companies: [...MOCK_COMPANIES],
          plans: [...MOCK_PLANS],
          subscriptions: [...MOCK_SUBSCRIPTIONS],
          profiles: [...MOCK_PROFILES],
          permissionGroups: [...DEFAULT_PERMISSION_GROUPS],
          customers: [...MOCK_CUSTOMERS],
          categories: [...INITIAL_CATEGORIES],
          brands: [...INITIAL_BRANDS],
          models: [...INITIAL_MODELS],
          services: [...INITIAL_SERVICES],
          workflowStates: [...INITIAL_WORKFLOW_STATES],
          checklistTemplates: [...INITIAL_CHECKLISTS],
          serviceOrders: [...INITIAL_SERVICE_ORDERS],
          payments: [...INITIAL_PAYMENTS],
          auditLogs: [...INITIAL_AUDIT_LOGS],
          cashRegisters: [],
          scheduledPriceAdjustments: [],
          settings: { ...MOCK_COMPANY_SETTINGS },
          platformSettings: { ...DEFAULT_PLATFORM_SETTINGS },
          company: { ...MOCK_COMPANY_SUPREME }
        };
      }
      return this.memoryStore;
    }

    const rawStorage = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!rawStorage) {
      const initial = {
        companies: MOCK_COMPANIES,
        plans: MOCK_PLANS,
        subscriptions: MOCK_SUBSCRIPTIONS,
        profiles: MOCK_PROFILES,
        permissionGroups: DEFAULT_PERMISSION_GROUPS,
        customers: MOCK_CUSTOMERS,
        categories: INITIAL_CATEGORIES,
        brands: INITIAL_BRANDS,
        models: INITIAL_MODELS,
        services: INITIAL_SERVICES,
        workflowStates: INITIAL_WORKFLOW_STATES,
        checklistTemplates: INITIAL_CHECKLISTS,
        serviceOrders: INITIAL_SERVICE_ORDERS,
        payments: INITIAL_PAYMENTS,
        auditLogs: INITIAL_AUDIT_LOGS,
        cashRegisters: [],
        scheduledPriceAdjustments: [],
        settings: MOCK_COMPANY_SETTINGS,
        platformSettings: DEFAULT_PLATFORM_SETTINGS,
        company: MOCK_COMPANY_SUPREME
      };
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }

    try {
      // Auto-migrate legacy 00000000-... IDs to official Supabase b2000000-... and d4000000-... IDs
      const migratedRaw = rawStorage
        .replace(/00000000-0000-0000-0000-000000000001/g, 'b2000000-0000-0000-0000-000000000001')
        .replace(/00000000-0000-0000-0000-000000000010/g, 'd4000000-0000-0000-0000-000000000001')
        .replace(/00000000-0000-0000-0000-000000000020/g, 'd4000000-0000-0000-0000-000000000002')
        .replace(/00000000-0000-0000-0000-000000000021/g, 'd4000000-0000-0000-0000-000000000004')
        .replace(/00000000-0000-0000-0000-000000000030/g, 'd4000000-0000-0000-0000-000000000003')
        .replace(/00000000-0000-0000-0000-000000000031/g, 'd4000000-0000-0000-0000-000000000006')
        .replace(/00000000-0000-0000-0000-000000000099/g, 'd4000000-0000-0000-0000-000000000099');

      const parsed = JSON.parse(migratedRaw);
      if (!Array.isArray(parsed.companies) || parsed.companies.length === 0) parsed.companies = MOCK_COMPANIES;
      if (!Array.isArray(parsed.plans) || parsed.plans.length === 0) parsed.plans = MOCK_PLANS;
      if (!Array.isArray(parsed.subscriptions) || parsed.subscriptions.length === 0) parsed.subscriptions = MOCK_SUBSCRIPTIONS;
      if (!Array.isArray(parsed.profiles) || parsed.profiles.length === 0) parsed.profiles = MOCK_PROFILES;
      if (!Array.isArray(parsed.permissionGroups) || parsed.permissionGroups.length === 0) parsed.permissionGroups = DEFAULT_PERMISSION_GROUPS;
      if (!Array.isArray(parsed.customers)) parsed.customers = [];
      if (!Array.isArray(parsed.categories)) parsed.categories = [];
      if (!Array.isArray(parsed.brands)) parsed.brands = [];
      if (!Array.isArray(parsed.models)) parsed.models = [];
      if (!Array.isArray(parsed.services)) parsed.services = [];
      if (!Array.isArray(parsed.workflowStates) || parsed.workflowStates.length === 0) parsed.workflowStates = INITIAL_WORKFLOW_STATES;
      if (!Array.isArray(parsed.checklistTemplates)) parsed.checklistTemplates = [];
      if (!Array.isArray(parsed.serviceOrders)) parsed.serviceOrders = [];
      if (!Array.isArray(parsed.payments)) parsed.payments = [];
      if (!Array.isArray(parsed.auditLogs)) parsed.auditLogs = [];
      if (!Array.isArray(parsed.cashRegisters)) parsed.cashRegisters = [];
      if (!Array.isArray(parsed.scheduledPriceAdjustments)) parsed.scheduledPriceAdjustments = [];
      if (!parsed.settings) parsed.settings = MOCK_COMPANY_SETTINGS;
      if (!parsed.settingsByTenant || typeof parsed.settingsByTenant !== 'object') {
        parsed.settingsByTenant = parsed.settings?.tenant_id
          ? { [parsed.settings.tenant_id]: parsed.settings }
          : {};
      }
      if (!parsed.platformSettings) parsed.platformSettings = DEFAULT_PLATFORM_SETTINGS;
      if (!parsed.company) parsed.company = MOCK_COMPANY_SUPREME;

      if (migratedRaw !== rawStorage) {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(parsed));
      }
      return parsed;
    } catch {
      return {
        companies: MOCK_COMPANIES,
        plans: MOCK_PLANS,
        subscriptions: MOCK_SUBSCRIPTIONS,
        profiles: MOCK_PROFILES,
        permissionGroups: DEFAULT_PERMISSION_GROUPS,
        customers: MOCK_CUSTOMERS,
        categories: INITIAL_CATEGORIES,
        brands: INITIAL_BRANDS,
        models: INITIAL_MODELS,
        services: INITIAL_SERVICES,
        workflowStates: INITIAL_WORKFLOW_STATES,
        checklistTemplates: INITIAL_CHECKLISTS,
        serviceOrders: INITIAL_SERVICE_ORDERS,
        payments: INITIAL_PAYMENTS,
        auditLogs: INITIAL_AUDIT_LOGS,
        cashRegisters: [],
        scheduledPriceAdjustments: [],
        settings: MOCK_COMPANY_SETTINGS,
        company: MOCK_COMPANY_SUPREME
      };
    }
  }

  private static saveStoreData(data: any, emitEvent = true) {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
      } catch (e) {
        console.warn('localStorage quota warning ao salvar snapshot, mantendo espelho em memória/IndexedDB:', e);
        this.memoryStore = data;
      }
      idbSet('store_snapshot', data).catch(() => {});
      if (emitEvent) {
        window.dispatchEvent(new CustomEvent('supreme_store_updated', { detail: data }));
        if (syncBroadcastChannel) {
          try {
            syncBroadcastChannel.postMessage({ type: 'STORE_UPDATED', detail: data });
          } catch {}
        }
      }
    } else {
      this.memoryStore = data;
    }
  }

  // --------------------------------------------------------------------------
  // OFFLINE RESILIENCE & QUEUE MANAGEMENT
  // --------------------------------------------------------------------------
  static getOfflineQueue(): OfflineMutation[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  static getOfflineConflicts(): OfflineMutation[] {
    return this.getOfflineQueue().filter(m => m.status === 'CONFLICT');
  }

  static saveOfflineQueue(queue: OfflineMutation[]) {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
    } catch (e) {
      console.error('Error saving offline queue to localStorage:', e);
    }
    idbSet('offline_queue', queue).catch(() => {});
    this.notifySyncStatus();
  }

  private static isFlushingQueue = false;

  static getSyncStatus(): {
    isOnline: boolean;
    pendingCount: number;
    conflictCount: number;
    isSyncing: boolean;
    mode: SyncOperationMode;
    lanHubConnected: boolean;
    lanHubClients: number;
  } {
    const isOnline = typeof navigator !== 'undefined' && navigator.onLine !== undefined ? navigator.onLine : true;
    const queue = this.getOfflineQueue();
    const pendingCount = queue.length;
    const conflictCount = queue.filter(m => m.status === 'CONFLICT').length;
    let mode: SyncOperationMode = 'CLOUD_ONLY';
    try {
      const data = this.getStoreData();
      mode = data?.settings?.sync_operation_mode || 'CLOUD_ONLY';
    } catch {}
    const lanStatus = lanHubClient.getStatus();
    return {
      isOnline,
      pendingCount,
      conflictCount,
      isSyncing: this.isFlushingQueue,
      mode,
      lanHubConnected: lanStatus.connected,
      lanHubClients: lanStatus.connectedClients
    };
  }

  static notifySyncStatus(isSyncing?: boolean) {
    if (typeof window === 'undefined') return;
    const base = this.getSyncStatus();
    const status = {
      ...base,
      isSyncing: isSyncing !== undefined ? isSyncing : this.isFlushingQueue
    };
    window.dispatchEvent(new CustomEvent('supreme_sync_status_updated', { detail: status }));
    if (syncBroadcastChannel) {
      try {
        syncBroadcastChannel.postMessage({ type: 'SYNC_STATUS_CHANGED', detail: status });
      } catch {}
    }
  }

  private static mutationExecutionChain: Promise<any> = Promise.resolve();

  private static isDuplicateKeyError(error: any): boolean {
    if (!error) return false;
    return String(error.code) === '23505' || /duplicate key|unique constraint/i.test(String(error.message || ''));
  }

  private static sanitizeItemModelDbPayload(raw: Record<string, any> | null | undefined): Record<string, any> {
    if (!raw || typeof raw !== 'object') return {};

    const ALLOWED_COLUMNS = new Set([
      'id',
      'tenant_id',
      'category_id',
      'brand_id',
      'brand_name',
      'name',
      'internal_code',
      'description',
      'technical_notes',
      'attributes',
      'service_prices',
      'empty_weight_grams',
      'full_weight_grams',
      'is_active',
      'updated_at'
    ]);
    const NULLABLE_COLUMNS = new Set([
      'internal_code',
      'description',
      'technical_notes',
      'brand_name',
      'empty_weight_grams',
      'full_weight_grams'
    ]);

    const out: Record<string, any> = {};

    if ('attributes' in raw || 'custom_attributes' in raw || 'barcode' in raw) {
      const mergedAttrs: Record<string, any> = {
        ...(raw.attributes && typeof raw.attributes === 'object' ? raw.attributes : {}),
        ...(raw.custom_attributes && typeof raw.custom_attributes === 'object' ? raw.custom_attributes : {})
      };
      if ('barcode' in raw) {
        const cleanBarcode = typeof raw.barcode === 'string' ? raw.barcode.trim() : raw.barcode;
        if (cleanBarcode) {
          mergedAttrs.barcode = cleanBarcode;
        } else {
          delete mergedAttrs.barcode;
        }
      }
      out.attributes = mergedAttrs;
    }

    for (const key of Object.keys(raw)) {
      if (!ALLOWED_COLUMNS.has(key) || key === 'attributes') continue;
      const val = raw[key];

      if (key === 'brand_id') {
        out.brand_id = val ? val : null;
      } else if (key === 'category_id') {
        if (val) out.category_id = val;
      } else if (key === 'service_prices') {
        out.service_prices = val && typeof val === 'object' ? val : {};
      } else if (NULLABLE_COLUMNS.has(key)) {
        out[key] = val === undefined || val === '' ? null : val;
      } else if (val !== undefined) {
        out[key] = val;
      }
    }

    return out;
  }

  private static async executeSingleMutation(item: OfflineMutation): Promise<any> {
    const payload =
      item.table === 'item_models' && (item.action === 'UPDATE' || item.action === 'INSERT') && item.payload
        ? this.sanitizeItemModelDbPayload(item.payload)
        : item.payload;

    if (item.action === 'INSERT') {
      return await supabase.from(item.table).insert(payload);
    } else if (item.action === 'UPSERT') {
      const conflict = item.onConflict || (item.table === 'company_settings' ? 'tenant_id' : undefined);
      return await supabase.from(item.table).upsert(payload, conflict ? { onConflict: conflict } : undefined);
    } else if (item.action === 'UPDATE') {
      const field = item.matchField || 'id';
      return await supabase.from(item.table).update(payload).eq(field, item.matchValue);
    } else if (item.action === 'DELETE') {
      const field = item.matchField || 'id';
      return await supabase.from(item.table).delete().eq(field, item.matchValue);
    }
    return { error: null };
  }

  private static async resolveServiceOrderCollision(
    item: OfflineMutation,
    queue: OfflineMutation[]
  ): Promise<{ resolved: boolean; error?: any }> {
    if (item.table !== 'service_orders' || item.action !== 'INSERT' || !item.payload?.tenant_id) {
      return { resolved: false };
    }

    const tenantId = item.payload.tenant_id;
    const oldNumber = item.payload.order_number;

    try {
      // 1. Verificar se esta mesma OS (mesmo UUID) já subiu antes (re-tentativa idempotente)
      const { data: existingById } = await supabase
        .from('service_orders')
        .select('id')
        .eq('id', item.payload.id)
        .maybeSingle();

      if (existingById?.id) {
        return { resolved: true };
      }

      // 2. Reservar próximo número atômico na nuvem para eliminar colisão entre PCs offline
      let newOrderNumber = '';
      let newSeq = 0;
      let newYear = Number(item.payload.order_year || new Date().getFullYear());

      const { data: rpcData, error: rpcErr } = await supabase.rpc('generate_next_service_order_number', {
        p_tenant_id: tenantId
      });

      const rpcRow = Array.isArray(rpcData) ? rpcData[0] : rpcData;
      if (!rpcErr && rpcRow?.out_order_number) {
        newOrderNumber = rpcRow.out_order_number;
        newSeq = Number(rpcRow.out_sequence);
        newYear = Number(rpcRow.out_year || newYear);
      } else {
        // Fallback se a RPC não estiver disponível no ambiente
        const { data: maxRows } = await supabase
          .from('service_orders')
          .select('order_sequence')
          .eq('tenant_id', tenantId)
          .eq('order_year', newYear)
          .order('order_sequence', { ascending: false })
          .limit(1);
        const currentMax = Number(maxRows?.[0]?.order_sequence || 0);
        newSeq = currentMax + 1;
        newOrderNumber = `${newYear}-${String(newSeq).padStart(6, '0')}`;
      }

      // 3. Atualizar payload, registro local e mutações filhas na fila com o novo número
      item.payload = {
        ...item.payload,
        order_number: newOrderNumber,
        order_sequence: newSeq,
        order_year: newYear
      };

      const data = this.getStoreData();
      const localOrderIdx = (data.serviceOrders || []).findIndex((o: ServiceOrder) => o.id === item.payload.id);
      if (localOrderIdx !== -1) {
        const localOrder = data.serviceOrders[localOrderIdx];
        const renumNote = `[Renumeração automática pós-offline: #${oldNumber} → #${newOrderNumber}]`;
        localOrder.order_number = newOrderNumber;
        localOrder.order_sequence = newSeq;
        localOrder.order_year = newYear;
        localOrder.internal_notes = localOrder.internal_notes
          ? `${localOrder.internal_notes}\n${renumNote}`
          : renumNote;
        (localOrder.items || []).forEach((it: ServiceOrderItem) => {
          it.order_number = newOrderNumber;
        });
        this.saveStoreData(data);
      }

      for (const pending of queue) {
        if (pending.table === 'cash_register_movements' && pending.payload?.order_id === item.payload.id) {
          pending.payload.order_number = newOrderNumber;
          if (typeof pending.payload.description === 'string' && oldNumber) {
            pending.payload.description = pending.payload.description.replace(oldNumber, newOrderNumber);
          }
        }
      }

      const retryRes = await this.executeSingleMutation(item);
      if (!retryRes?.error) {
        return { resolved: true };
      }
      return { resolved: false, error: retryRes.error };
    } catch (err) {
      return { resolved: false, error: err };
    }
  }

  private static buildLanEntitySnapshot(mutation: Omit<OfflineMutation, 'id' | 'created_at' | 'retry_count'>) {
    try {
      const data = this.getStoreData();
      const payload = mutation.payload || {};
      if (mutation.table === 'service_orders' && (payload.id || mutation.matchValue)) {
        const id = payload.id || mutation.matchValue;
        const serviceOrder = (data.serviceOrders || []).find((o: ServiceOrder) => o.id === id);
        if (serviceOrder) return { serviceOrder };
      }
      if (mutation.table === 'service_order_items' && (payload.service_order_id || mutation.matchValue)) {
        const itemId = payload.id || mutation.matchValue;
        const serviceOrder = (data.serviceOrders || []).find((o: ServiceOrder) =>
          o.id === payload.service_order_id || (o.items || []).some((it: ServiceOrderItem) => it.id === itemId)
        );
        if (serviceOrder) return { serviceOrder };
      }
      if (mutation.table === 'customers' && (payload.id || mutation.matchValue)) {
        const id = payload.id || mutation.matchValue;
        const customer = (data.customers || []).find((c: Customer) => c.id === id);
        if (customer) return { customer };
      }
      if (mutation.table === 'payments' && payload.id) {
        const payment = (data.payments || []).find((p: Payment) => p.id === payload.id);
        if (payment) return { payment };
      }
      if ((mutation.table === 'cash_registers' || mutation.table === 'cash_register_movements') && (payload.register_id || payload.id || mutation.matchValue)) {
        const regId = payload.register_id || payload.id || mutation.matchValue;
        const cashRegister = (data.cashRegisters || []).find((r: CashRegisterSession) => r.id === regId);
        if (cashRegister) return { cashRegister };
      }
    } catch {}
    return undefined;
  }

  private static pushMutationToLanHubIfEnabled(fullMutation: OfflineMutation) {
    try {
      if (typeof window === 'undefined') return;
      const data = this.getStoreData();
      if (data?.settings?.sync_operation_mode !== 'HYBRID_LAN_HUB') return;
      const hubUrl = resolveEffectiveHubUrl(data.settings?.lan_hub_url);
      if (!hubUrl) return;
      const snap = this.buildLanEntitySnapshot(fullMutation);
      lanHubClient.pushMutation(fullMutation, snap).catch(() => {});
    } catch {}
  }

  private static isRemoteAuthBridgeAvailable(): boolean {
    return (
      typeof window !== 'undefined' &&
      process.env.NODE_ENV !== 'test' &&
      Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
      Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
    );
  }

  private static isPermanentPermissionError(err: any): boolean {
    const code = String(err?.code || '');
    const msg = String(err?.message || err || '');
    return (
      code === '42501' ||
      /Auto-escalonamento|altera[çc][aã]o pr[oó]pria de credenciais|row-level security|permission denied/i.test(msg)
    );
  }

  private static readonly AUTH_MANAGED_PROFILE_KEYS = new Set([
    'password',
    'must_change_password',
    'email',
    'active_session_token',
    'active_session_device',
    'active_session_ip',
    'active_session_at',
    'updated_at'
  ]);

  private static isAuthManagedProfileMutation(
    mutation: Pick<OfflineMutation, 'table' | 'action' | 'payload'>
  ): boolean {
    if (mutation.table !== 'profiles' || mutation.action !== 'UPDATE') return false;
    if (!mutation.payload || typeof mutation.payload !== 'object' || Array.isArray(mutation.payload)) return false;
    const keys = Object.keys(mutation.payload);
    if (keys.length === 0) return false;
    return keys.every(k => this.AUTH_MANAGED_PROFILE_KEYS.has(k));
  }

  static async enqueueOrExecuteMutation(mutation: Omit<OfflineMutation, 'id' | 'created_at' | 'retry_count'>) {
    const fullMutation: OfflineMutation = {
      ...mutation,
      id: generateUUID(),
      created_at: new Date().toISOString(),
      retry_count: 0,
      status: 'PENDING',
      terminal_id: getTerminalSyncConfig().terminalId
    };

    this.pushMutationToLanHubIfEnabled(fullMutation);

    // If browser is explicitly offline, queue immediately
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const queue = this.getOfflineQueue();
      queue.push(fullMutation);
      this.saveOfflineQueue(queue);
      return;
    }

    // Chain execution sequentially to prevent race conditions with foreign keys (e.g. order -> items -> services)
    this.mutationExecutionChain = this.mutationExecutionChain.then(async () => {
      try {
        const res = await this.executeSingleMutation(fullMutation);
        if (res?.error) {
          if (this.isDuplicateKeyError(res.error) && fullMutation.table === 'service_orders' && fullMutation.action === 'INSERT') {
            const resolved = await this.resolveServiceOrderCollision(fullMutation, this.getOfflineQueue());
            if (resolved.resolved) {
              return;
            }
          }
          if (this.isPermanentPermissionError(res.error)) {
            if (this.isAuthManagedProfileMutation(fullMutation)) {
              console.warn('Auth-managed profile mutation rejected by direct RLS/trigger (discarded from offline queue):', res.error);
              return;
            }
            console.warn(`Permanent permission error mutating ${fullMutation.table}, moving directly to CONFLICT:`, res.error);
            const queue = this.getOfflineQueue();
            queue.push({
              ...fullMutation,
              retry_count: 1,
              status: 'CONFLICT',
              last_error: res.error?.message || String(res.error)
            });
            this.saveOfflineQueue(queue);
            return;
          }
          console.warn(`Mutation to ${fullMutation.table} failed, enqueueing offline:`, res.error);
          const queue = this.getOfflineQueue();
          queue.push(fullMutation);
          this.saveOfflineQueue(queue);
        }
      } catch (err) {
        console.warn(`Network error mutating ${fullMutation.table}, enqueueing offline:`, err);
        const queue = this.getOfflineQueue();
        queue.push(fullMutation);
        this.saveOfflineQueue(queue);
      }
    });

    return this.mutationExecutionChain;
  }

  static async waitForPendingMutations(): Promise<void> {
    await this.mutationExecutionChain;
  }

  static async flushOfflineQueue(): Promise<{ processed: number; failed: number }> {
    if (this.isFlushingQueue) return { processed: 0, failed: 0 };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { processed: 0, failed: 0 };
    }

    const queue = this.getOfflineQueue();
    if (queue.length === 0) return { processed: 0, failed: 0 };

    this.isFlushingQueue = true;
    this.notifySyncStatus(true);

    const remaining: OfflineMutation[] = [];
    let processed = 0;
    let failed = 0;

    for (let idx = 0; idx < queue.length; idx++) {
      const item = queue[idx];

      // Mutações legadas de credenciais/sessão em profiles que já são tratadas pelo agilos-auth
      // são descartadas automaticamente se tiverem falhado pelo trigger de auto-alteração
      if (
        this.isAuthManagedProfileMutation(item) &&
        /Auto-escalonamento|altera[çc][aã]o pr[oó]pria de credenciais/i.test(String(item.last_error || ''))
      ) {
        processed++;
        continue;
      }

      // Recuperação única de mutações antigas de permissões/grupo de Admin que ficaram em CONFLICT (10x)
      // antes da Migration 0037
      if (
        item.table === 'profiles' &&
        item.action === 'UPDATE' &&
        item.status === 'CONFLICT' &&
        (item.retry_count || 0) >= 10 &&
        !this.isAuthManagedProfileMutation(item) &&
        /Auto-escalonamento|altera[çc][aã]o pr[oó]pria de credenciais/i.test(String(item.last_error || ''))
      ) {
        item.status = 'PENDING';
        item.retry_count = 0;
        item.last_error = undefined;
      }

      // Mutações antigas de item_models que falharam por colunas inexistentes (custom_attributes/barcode/PGRST204)
      // são recuperadas automaticamente após a sanitização do payload
      if (
        item.status === 'CONFLICT' &&
        item.table === 'item_models' &&
        /custom_attributes|barcode|PGRST204|schema cache/i.test(String(item.last_error || ''))
      ) {
        item.status = 'PENDING';
        item.retry_count = 0;
      }

      // Mutações marcadas como CONFLICT ficam preservadas na fila até ação manual do usuário
      if (item.status === 'CONFLICT') {
        remaining.push(item);
        continue;
      }

      try {
        let res = await this.executeSingleMutation(item);

        if (res?.error && this.isDuplicateKeyError(res.error) && item.table === 'service_orders' && item.action === 'INSERT') {
          const collision = await this.resolveServiceOrderCollision(item, queue.slice(idx + 1));
          if (collision.resolved) {
            res = { error: null };
          } else if (collision.error) {
            res = { error: collision.error };
          }
        }

        if (res?.error) {
          if (this.isPermanentPermissionError(res.error)) {
            if (this.isAuthManagedProfileMutation(item)) {
              processed++;
              continue;
            }
            item.retry_count = (item.retry_count || 0) + 1;
            item.last_error = res.error?.message || String(res.error);
            item.status = 'CONFLICT';
            remaining.push(item);
            failed++;
            continue;
          }
          item.retry_count = (item.retry_count || 0) + 1;
          item.last_error = res.error?.message || String(res.error);
          if (item.retry_count >= 10) {
            item.status = 'CONFLICT';
            console.warn('Mutation moved to CONFLICT queue after 10 attempts (preserved safely):', item, res.error);
          } else {
            item.status = 'PENDING';
          }
          remaining.push(item);
          failed++;
        } else {
          processed++;
        }
      } catch (err: any) {
        item.retry_count = (item.retry_count || 0) + 1;
        item.last_error = err?.message || 'Erro de rede';
        item.status = 'PENDING';
        remaining.push(item);
        // Preservar ordem estrita do restante da fila quando a rede ainda estiver indisponível
        for (let j = idx + 1; j < queue.length; j++) {
          remaining.push(queue[j]);
        }
        failed++;
        break;
      }
    }

    this.saveOfflineQueue(remaining);
    this.isFlushingQueue = false;
    this.notifySyncStatus(false);

    return { processed, failed };
  }

  static async retryConflictMutation(mutationId: string): Promise<{ processed: number; failed: number }> {
    const queue = this.getOfflineQueue();
    const target = queue.find(m => m.id === mutationId);
    if (!target) return { processed: 0, failed: 0 };
    target.retry_count = 0;
    target.status = 'PENDING';
    target.last_error = undefined;
    this.saveOfflineQueue(queue);
    return this.flushOfflineQueue();
  }

  static discardOfflineMutation(mutationId: string): void {
    const queue = this.getOfflineQueue().filter(m => m.id !== mutationId);
    this.saveOfflineQueue(queue);
  }


  // --------------------------------------------------------------------------
  // COMPANIES & TENANTS
  // --------------------------------------------------------------------------
  static getCompanies(): Company[] {
    const data = this.getStoreData();
    return data.companies || MOCK_COMPANIES;
  }

  static getCompany(id: string): Company {
    const companies = this.getCompanies();
    return companies.find(c => c.id === id) || companies[0] || MOCK_COMPANY_SUPREME;
  }

  static addCompany(
    company: Partial<Company>,
    initialAdmin?: { fullName: string; email: string; password?: string; phone?: string },
    planId?: string,
    performedByName?: string,
    initialTemplateKey?: BusinessTemplateKey
  ): Company {
    const data = this.getStoreData();
    const companyId = company.id || generateUUID();
    const templateKey = initialTemplateKey || (company as any).business_segment || 'RECARGA_CARTUCHOS';
    const newCompany: Company = {
      id: companyId,
      corporate_name: company.corporate_name || company.trade_name || 'Nova Empresa',
      trade_name: company.trade_name || 'Nova Empresa',
      cnpj: company.cnpj || '00.000.000/0001-00',
      phone: company.phone || '(11) 99999-9999',
      whatsapp: company.whatsapp,
      email: company.email || 'contato@empresa.com.br',
      address: company.address,
      city: company.city,
      state: company.state,
      responsible_name: company.responsible_name,
      active_template_keys: company.active_template_keys || [templateKey],
      is_active: company.is_active !== false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    if (!Array.isArray(data.companies)) data.companies = [];
    data.companies.push(newCompany);

    const tenantDefaultGroups = buildDefaultPermissionGroupsForTenant(companyId);
    if (!Array.isArray(data.permissionGroups)) data.permissionGroups = [];
    for (const grp of tenantDefaultGroups) {
      if (!data.permissionGroups.some((g: PermissionGroup) => g.id === grp.id)) {
        data.permissionGroups.push(grp);
      }
    }

    const adminGroup = tenantDefaultGroups[0];
    let adminProfile: Profile | null = null;
    if (initialAdmin && initialAdmin.email) {
      adminProfile = {
        id: generateUUID(),
        tenant_id: companyId,
        full_name: initialAdmin.fullName,
        email: initialAdmin.email,
        phone: initialAdmin.phone,
        password: (() => {
          if (!initialAdmin.password || initialAdmin.password.length < 8) {
            throw new Error('A senha inicial do administrador deve ter no mínimo 8 caracteres.');
          }
          return hashPassword(initialAdmin.password);
        })(),
        role: 'ADMINISTRADOR',
        group_id: adminGroup.id,
        group_name: adminGroup.name,
        is_active: true,
        created_at: new Date().toISOString()
      };
      if (!Array.isArray(data.profiles)) data.profiles = [];
      data.profiles.push(adminProfile);
    }

    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'companies', action: 'INSERT', payload: newCompany });

    if (planId) {
      this.assignPlanToCompany(companyId, planId, undefined, performedByName);
    }

    if (adminProfile) {
      this.enqueueOrExecuteMutation({ table: 'profiles', action: 'INSERT', payload: adminProfile, tenant_id: companyId });
    }

    return newCompany;
  }

  static updateCompany(id: string, updates: Partial<Company>, performedByName?: string): Company {
    const data = this.getStoreData();
    const idx = data.companies.findIndex((c: Company) => c.id === id);
    if (idx === -1) throw new Error('Empresa não encontrada');
    const old = data.companies[idx];
    const updated = { ...old, ...updates, updated_at: new Date().toISOString() };
    data.companies[idx] = updated;
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'companies', action: 'UPDATE', payload: updates, matchField: 'id', matchValue: id });

    const diffs: string[] = [];
    if (updates.trade_name !== undefined && updates.trade_name !== old.trade_name) diffs.push(`Nome Fantasia de "${old.trade_name}" para "${updates.trade_name}"`);
    if (updates.corporate_name !== undefined && updates.corporate_name !== old.corporate_name) diffs.push(`Razão Social de "${old.corporate_name || '(vazio)'}" para "${updates.corporate_name || '(vazio)'}"`);
    if (updates.cnpj !== undefined && updates.cnpj !== old.cnpj) diffs.push(`CNPJ de "${old.cnpj || '(vazio)'}" para "${updates.cnpj || '(vazio)'}"`);
    if (updates.phone !== undefined && updates.phone !== old.phone) diffs.push(`Telefone de "${old.phone || '(vazio)'}" para "${updates.phone || '(vazio)'}"`);
    if (updates.whatsapp !== undefined && updates.whatsapp !== old.whatsapp) diffs.push(`WhatsApp de "${old.whatsapp || '(vazio)'}" para "${updates.whatsapp || '(vazio)'}"`);
    if (updates.email !== undefined && updates.email !== old.email) diffs.push(`E-mail de "${old.email || '(vazio)'}" para "${updates.email || '(vazio)'}"`);
    if (updates.address !== undefined && updates.address !== old.address) diffs.push(`Endereço de "${old.address || '(vazio)'}" para "${updates.address || '(vazio)'}"`);
    if (updates.city !== undefined && updates.city !== old.city) diffs.push(`Cidade de "${old.city || '(vazio)'}" para "${updates.city || '(vazio)'}"`);
    if (updates.state !== undefined && updates.state !== old.state) diffs.push(`UF de "${old.state || '(vazio)'}" para "${updates.state || '(vazio)'}"`);
    if (updates.responsible_name !== undefined && updates.responsible_name !== old.responsible_name) diffs.push(`Responsável de "${old.responsible_name || '(vazio)'}" para "${updates.responsible_name || '(vazio)'}"`);

    this.logAudit({
      tenant_id: id,
      user_name: performedByName || 'Administrador',
      action: 'ALTERACAO_EMPRESA',
      resource: 'companies',
      resource_id: id,
      details: diffs.length > 0
        ? `Alterados dados cadastrais da empresa "${old.trade_name}": ${diffs.join('; ')}`
        : `Atualizado cadastro da empresa "${old.trade_name}"`
    });

    return updated;
  }

  static setCompanySegment(companyId: string, segment: BusinessTemplateKey, performedByName?: string): Company {
    const data = this.getStoreData();
    const comp = data.companies.find((c: Company) => c.id === companyId);
    if (!comp) throw new Error('Empresa não encontrada');
    const oldSegment = comp.business_segment || comp.active_template_keys?.[0] || 'RECARGA_CARTUCHOS';
    comp.active_template_keys = [segment];
    comp.business_segment = segment;
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({
      table: 'companies',
      action: 'UPDATE',
      payload: { active_template_keys: [segment], business_segment: segment },
      matchField: 'id',
      matchValue: companyId
    });

    this.logAudit({
      tenant_id: companyId,
      user_name: performedByName || 'Administrador',
      action: 'ALTERACAO_SEGMENTO',
      resource: 'companies',
      resource_id: companyId,
      details: `Segmento de atuação alterado de "${oldSegment}" para "${segment}"`
    });

    return comp;
  }

  static acceptCompanyTerms(companyId: string, performedByName: string, version: string = '2026.1'): Company {
    const data = this.getStoreData();
    const idx = data.companies.findIndex((c: Company) => c.id === companyId);
    if (idx === -1) throw new Error('Empresa não encontrada');
    const old = data.companies[idx];
    const acceptedAt = new Date().toISOString();
    const updated: Company = {
      ...old,
      terms_accepted_at: acceptedAt,
      terms_accepted_by: performedByName,
      terms_version: version,
      updated_at: acceptedAt
    };
    data.companies[idx] = updated;
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({
      table: 'companies',
      action: 'UPDATE',
      payload: {
        terms_accepted_at: acceptedAt,
        terms_accepted_by: performedByName,
        terms_version: version
      },
      matchField: 'id',
      matchValue: companyId
    });

    this.logAudit({
      tenant_id: companyId,
      user_name: performedByName,
      action: 'ACEITE_TERMOS_USO',
      resource: 'companies',
      resource_id: companyId,
      details: `Termos de Uso e Licença de Software (versão ${version}) aceitos digitalmente por ${performedByName}`
    });

    return updated;
  }

  static getTenantBackupData(tenantId: string) {
    const data = this.getStoreData();
    const company = (data.companies || []).find((c: Company) => c.id === tenantId);
    const settings = data.settings || {};
    const customers = (data.customers || []).filter((c: Customer) => c.tenant_id === tenantId);
    const categories = (data.categories || []).filter((c: ItemCategory) => !c.tenant_id || c.tenant_id === tenantId);
    const brands = (data.brands || []).filter((b: Brand) => !b.tenant_id || b.tenant_id === tenantId);
    const models = (data.models || []).filter((m: ItemModel) => !m.tenant_id || m.tenant_id === tenantId);
    const services = (data.services || []).filter((s: Service) => !s.tenant_id || s.tenant_id === tenantId);
    const orders = (data.serviceOrders || []).filter((o: ServiceOrder) => o.tenant_id === tenantId);
    const payments = (data.payments || []).filter((p: Payment) => p.tenant_id === tenantId);
    const users = (data.profiles || []).filter((p: Profile) => p.tenant_id === tenantId);

    return {
      exported_at: new Date().toISOString(),
      platform: 'Agilis OS v2',
      tenant_id: tenantId,
      company,
      settings,
      stats: {
        total_customers: customers.length,
        total_models: models.length,
        total_services: services.length,
        total_orders: orders.length,
        total_payments: payments.length,
        total_users: users.length
      },
      customers,
      categories,
      brands,
      models,
      services,
      orders,
      payments,
      users
    };
  }

  static deleteCompany(id: string, performedByName?: string): boolean {
    const data = this.getStoreData();
    const old = (data.companies || []).find((c: Company) => c.id === id);
    data.companies = (data.companies || []).filter((c: Company) => c.id !== id);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'companies', action: 'DELETE', payload: null, matchField: 'id', matchValue: id });

    if (old) {
      this.logAudit({
        tenant_id: id,
        user_name: performedByName || 'Super Administrador',
        action: 'EXCLUSAO_EMPRESA',
        resource: 'companies',
        resource_id: id,
        details: `Excluída empresa "${old.trade_name}" (CNPJ: ${old.cnpj || 'N/A'})`
      });
    }

    return true;
  }

  // --------------------------------------------------------------------------
  // PLANS & SUBSCRIPTIONS (Unified User Capacity)
  // --------------------------------------------------------------------------
  static extractPlanModules(features?: string[]): { moduleKeys: string[]; extraFeatures: string[] } {
    const moduleKeys: string[] = [];
    const extraFeatures: string[] = [];
    const list = Array.isArray(features) ? features : [];

    for (const rawItem of list) {
      const item = String(rawItem || '').trim();
      if (!item) continue;
      const lower = item.toLowerCase();

      const matchedMod = SYSTEM_MODULES.find(
        m =>
          m.label.toLowerCase() === lower ||
          m.keywords.some(kw => lower.includes(kw.toLowerCase()))
      );

      if (matchedMod) {
        if (!moduleKeys.includes(matchedMod.key)) {
          moduleKeys.push(matchedMod.key);
        }
      } else {
        extraFeatures.push(item);
      }
    }

    return { moduleKeys, extraFeatures };
  }

  static isModuleEnabledForTenant(tenantId: string, moduleKey: string): boolean {
    const { plan } = this.getEffectiveLimits(tenantId);
    if (!plan.features || plan.features.length === 0) {
      return true;
    }
    const { moduleKeys } = this.extractPlanModules(plan.features);
    if (moduleKeys.length === 0) {
      return true;
    }
    return moduleKeys.includes(moduleKey);
  }

  private static normalizePlan(p: any): Plan {
    return {
      ...p,
      monthly_price: Number(p.monthly_price ?? 0),
      max_users: Number(p.max_users ?? p.max_total_users ?? 5),
      extra_user_price: Number(p.extra_user_price ?? 15),
      features: Array.isArray(p.features) ? p.features : [],
      is_active: p.is_active !== false,
    };
  }

  static getPlans(): Plan[] {
    const data = this.getStoreData();
    const rawPlans = data.plans || MOCK_PLANS;
    return rawPlans
      .map((p: any) => this.normalizePlan(p))
      .sort((a: Plan, b: Plan) => a.monthly_price - b.monthly_price);
  }

  static async syncPublicPlans(): Promise<Plan[]> {
    try {
      const { data: plansData, error } = await supabase
        .from('plans')
        .select('*')
        .order('monthly_price', { ascending: true });

      if (!error && Array.isArray(plansData) && plansData.length > 0) {
        const normalized = plansData.map(p => this.normalizePlan(p));
        const current = this.getStoreData();
        current.plans = normalized;
        this.saveStoreData(current, true);
        return normalized;
      }
    } catch (err) {
      console.warn('Error syncing public plans from Supabase:', err);
    }
    return this.getPlans();
  }

  static addPlan(plan: Omit<Plan, 'id' | 'created_at' | 'updated_at'>, performedByName?: string): Plan {
    const data = this.getStoreData();
    const now = new Date().toISOString();
    const newPlan: Plan = this.normalizePlan({ ...plan, id: generateUUID(), created_at: now, updated_at: now });
    data.plans.push(newPlan);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({
      table: 'plans',
      action: 'INSERT',
      payload: {
        id: newPlan.id,
        name: newPlan.name,
        code: newPlan.code,
        description: newPlan.description,
        monthly_price: newPlan.monthly_price,
        max_users: newPlan.max_users,
        extra_user_price: newPlan.extra_user_price,
        features: newPlan.features || [],
        is_active: newPlan.is_active !== false,
        created_at: now,
        updated_at: now,
      },
    });

    this.logAudit({
      user_name: performedByName || 'Super Administrador',
      action: 'CADASTRO_PLANO',
      resource: 'plans',
      resource_id: newPlan.id,
      details: `Criado novo plano "${newPlan.name}" (R$ ${newPlan.monthly_price}/mês, ${newPlan.max_users} usuários base)`
    });

    return newPlan;
  }

  static updatePlan(id: string, updates: Partial<Plan>, performedByName?: string): Plan {
    const data = this.getStoreData();
    const idx = data.plans.findIndex((p: Plan) => p.id === id);
    if (idx === -1) throw new Error('Plano não encontrado');
    const old = data.plans[idx];
    const now = new Date().toISOString();
    const updated = this.normalizePlan({ ...old, ...updates, updated_at: now });
    data.plans[idx] = updated;
    this.saveStoreData(data);

    const dbPayload: Record<string, any> = { updated_at: now };
    if (updates.name !== undefined) dbPayload.name = updates.name;
    if (updates.code !== undefined) dbPayload.code = updates.code;
    if (updates.description !== undefined) dbPayload.description = updates.description;
    if (updates.monthly_price !== undefined) dbPayload.monthly_price = Number(updates.monthly_price);
    if (updates.max_users !== undefined) dbPayload.max_users = Number(updates.max_users);
    if (updates.extra_user_price !== undefined) dbPayload.extra_user_price = Number(updates.extra_user_price);
    if (updates.features !== undefined) dbPayload.features = updates.features;
    if (updates.is_active !== undefined) dbPayload.is_active = updates.is_active;

    this.enqueueOrExecuteMutation({ table: 'plans', action: 'UPDATE', payload: dbPayload, matchField: 'id', matchValue: id });

    this.logAudit({
      user_name: performedByName || 'Super Administrador',
      action: 'ALTERACAO_PLANO',
      resource: 'plans',
      resource_id: id,
      details: `Atualizado plano "${old.name}" (Preço: R$ ${updated.monthly_price}, Limite: ${updated.max_users} usuários)`
    });

    return updated;
  }

  static deletePlan(id: string, performedByName?: string): boolean {
    const data = this.getStoreData();
    const old = data.plans.find((p: Plan) => p.id === id);
    data.plans = data.plans.filter((p: Plan) => p.id !== id);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'plans', action: 'DELETE', payload: null, matchField: 'id', matchValue: id });

    if (old) {
      this.logAudit({
        user_name: performedByName || 'Super Administrador',
        action: 'EXCLUSAO_PLANO',
        resource: 'plans',
        resource_id: id,
        details: `Excluído plano "${old.name}"`
      });
    }

    return true;
  }

  static getSubscriptions(): Subscription[] {
    const data = this.getStoreData();
    return data.subscriptions || MOCK_SUBSCRIPTIONS;
  }

  static assignPlanToCompany(tenantId: string, planId: string, extras?: Partial<Subscription>, performedByName?: string): Subscription {
    const data = this.getStoreData();
    const plan = (data.plans || MOCK_PLANS).find((p: Plan) => p.id === planId) || MOCK_PLANS[0];
    const idx = data.subscriptions.findIndex((s: Subscription) => s.tenant_id === tenantId);
    let sub: Subscription;

    if (idx !== -1) {
      const existing = data.subscriptions[idx];
      const nextCustomMaxUsers =
        extras && 'custom_max_users' in extras
          ? (extras.custom_max_users !== null && extras.custom_max_users !== undefined ? Number(extras.custom_max_users) : undefined)
          : (existing.custom_max_users !== null && existing.custom_max_users !== undefined ? Number(existing.custom_max_users) : undefined);
      const nextCustomPrice =
        extras && 'custom_price' in extras
          ? (extras.custom_price !== null && extras.custom_price !== undefined ? Number(extras.custom_price) : undefined)
          : (existing.custom_price !== null && existing.custom_price !== undefined ? Number(existing.custom_price) : undefined);

      sub = {
        ...existing,
        plan_id: planId,
        plan,
        extra_users: extras?.extra_users !== undefined ? Number(extras.extra_users) || 0 : Number(existing.extra_users) || 0,
        custom_max_users: nextCustomMaxUsers,
        custom_price: nextCustomPrice,
        status: extras?.status || existing.status || 'ACTIVE',
        expires_at: extras && 'expires_at' in extras ? extras.expires_at : existing.expires_at,
        billing_cycle: extras?.billing_cycle || existing.billing_cycle || 'MONTHLY',
        notes: extras && 'notes' in extras ? extras.notes : existing.notes
      };
      data.subscriptions[idx] = sub;
      const dbSubUpdates = {
        plan_id: sub.plan_id,
        status: sub.status,
        expires_at: sub.expires_at || null,
        extra_users: sub.extra_users || 0,
        custom_max_users: sub.custom_max_users ?? null,
        custom_price: sub.custom_price ?? null,
        billing_cycle: sub.billing_cycle || 'MONTHLY',
        notes: sub.notes || null,
        updated_at: new Date().toISOString()
      };
      this.saveStoreData(data);
      if (isValidUUID(sub.id)) {
        this.enqueueOrExecuteMutation({ table: 'subscriptions', action: 'UPDATE', payload: dbSubUpdates, matchField: 'id', matchValue: sub.id, tenant_id: tenantId });
      }
    } else {
      const subId = generateUUID();
      const startsAt = new Date().toISOString();
      sub = {
        id: subId,
        tenant_id: tenantId,
        plan_id: planId,
        plan,
        status: extras?.status || 'ACTIVE',
        starts_at: startsAt,
        expires_at: extras?.expires_at,
        extra_users: Number(extras?.extra_users) || 0,
        custom_max_users: extras?.custom_max_users !== null && extras?.custom_max_users !== undefined ? Number(extras.custom_max_users) : undefined,
        custom_price: extras?.custom_price !== null && extras?.custom_price !== undefined ? Number(extras.custom_price) : undefined,
        billing_cycle: extras?.billing_cycle || 'MONTHLY',
        notes: extras?.notes
      };
      data.subscriptions.unshift(sub);
      const dbSubInsert = {
        id: sub.id,
        tenant_id: sub.tenant_id,
        plan_id: sub.plan_id,
        status: sub.status,
        starts_at: sub.starts_at,
        expires_at: sub.expires_at || null,
        extra_users: sub.extra_users || 0,
        custom_max_users: sub.custom_max_users ?? null,
        custom_price: sub.custom_price ?? null,
        billing_cycle: sub.billing_cycle || 'MONTHLY',
        notes: sub.notes || null
      };
      this.saveStoreData(data);
      this.enqueueOrExecuteMutation({ table: 'subscriptions', action: 'INSERT', payload: dbSubInsert, tenant_id: tenantId });
    }
    return sub;
  }

  static renewSubscription(tenantId: string, days: number = 30, performedByName?: string): Subscription {
    const data = this.getStoreData();
    const plans: Plan[] = data.plans || MOCK_PLANS;
    const subIdx = (data.subscriptions || []).findIndex((s: Subscription) => s.tenant_id === tenantId);
    const existingSub: Subscription | undefined = subIdx !== -1 ? data.subscriptions[subIdx] : undefined;

    const nowMs = Date.now();
    const baseMs = existingSub?.expires_at && new Date(existingSub.expires_at).getTime() > nowMs
      ? new Date(existingSub.expires_at).getTime()
      : nowMs;
    const newExpiresAt = new Date(baseMs + days * 86400000).toISOString();
    const planId = existingSub?.plan_id || plans[0]?.id;

    const updatedSub = this.assignPlanToCompany(
      tenantId,
      planId,
      {
        status: 'ACTIVE',
        expires_at: newExpiresAt,
        extra_users: existingSub?.extra_users || 0,
        custom_max_users: existingSub?.custom_max_users,
        custom_price: existingSub?.custom_price,
        billing_cycle: existingSub?.billing_cycle || 'MONTHLY'
      },
      performedByName
    );

    const freshData = this.getStoreData();
    const compIdx = (freshData.companies || []).findIndex((c: Company) => c.id === tenantId);
    if (compIdx !== -1 && freshData.companies[compIdx].is_active === false) {
      freshData.companies[compIdx].is_active = true;
      freshData.companies[compIdx].updated_at = new Date().toISOString();
      this.saveStoreData(freshData);
      this.enqueueOrExecuteMutation({
        table: 'companies',
        action: 'UPDATE',
        payload: { is_active: true, updated_at: freshData.companies[compIdx].updated_at },
        matchField: 'id',
        matchValue: tenantId
      });
    }

    const companyName = freshData.companies?.find((c: Company) => c.id === tenantId)?.trade_name || tenantId;
    this.logAudit({
      tenant_id: tenantId,
      user_name: performedByName || 'Super Administrador',
      action: 'RENOVACAO_ASSINATURA',
      resource: 'subscriptions',
      resource_id: updatedSub.id,
      details: `Assinatura da empresa "${companyName}" renovada por +${days} dias (novo vencimento: ${new Date(newExpiresAt).toLocaleDateString('pt-BR')})`
    });

    return updatedSub;
  }

  static extendTrialSubscription(tenantId: string, days: number = 7, performedByName?: string): Subscription {
    const data = this.getStoreData();
    const plans: Plan[] = data.plans || MOCK_PLANS;
    const subIdx = (data.subscriptions || []).findIndex((s: Subscription) => s.tenant_id === tenantId);
    const existingSub: Subscription | undefined = subIdx !== -1 ? data.subscriptions[subIdx] : undefined;

    const nowMs = Date.now();
    const baseMs = existingSub?.expires_at && new Date(existingSub.expires_at).getTime() > nowMs
      ? new Date(existingSub.expires_at).getTime()
      : nowMs;
    const newExpiresAt = new Date(baseMs + days * 86400000).toISOString();
    const planId = existingSub?.plan_id || plans[0]?.id;

    const updatedSub = this.assignPlanToCompany(
      tenantId,
      planId,
      {
        status: 'TRIAL',
        expires_at: newExpiresAt,
        extra_users: existingSub?.extra_users || 0,
        custom_max_users: existingSub?.custom_max_users,
        custom_price: existingSub?.custom_price,
        billing_cycle: existingSub?.billing_cycle || 'MONTHLY'
      },
      performedByName
    );

    const companyName = (data.companies || []).find((c: Company) => c.id === tenantId)?.trade_name || tenantId;
    this.logAudit({
      tenant_id: tenantId,
      user_name: performedByName || 'Super Administrador',
      action: 'EXTENSAO_TRIAL',
      resource: 'subscriptions',
      resource_id: updatedSub.id,
      details: `Período de testes (Trial) da empresa "${companyName}" estendido por +${days} dias (expira em ${new Date(newExpiresAt).toLocaleDateString('pt-BR')})`
    });

    return updatedSub;
  }

  static getPlatformSettings(): PlatformSaasSettings {
    const data = this.getStoreData();
    return {
      ...DEFAULT_PLATFORM_SETTINGS,
      ...(data.platformSettings || {})
    };
  }

  static updatePlatformSettings(
    updates: Partial<PlatformSaasSettings>,
    performedByName?: string
  ): PlatformSaasSettings {
    const data = this.getStoreData();
    const current = this.getPlatformSettings();
    const now = new Date().toISOString();
    const updated: PlatformSaasSettings = {
      ...current,
      ...updates,
      id: 'global',
      default_trial_days: Math.max(1, Number(updates.default_trial_days ?? current.default_trial_days ?? 14)),
      annual_discount_percent: Math.min(90, Math.max(0, Number(updates.annual_discount_percent ?? current.annual_discount_percent ?? 20))),
      updated_at: now
    };
    data.platformSettings = updated;
    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'platform_settings',
      action: 'UPSERT',
      payload: updated,
      onConflict: 'id'
    });

    this.logAudit({
      user_name: performedByName || 'Super Administrador',
      action: 'ALTERACAO_CONFIG_PLATAFORMA',
      resource: 'platform_settings',
      resource_id: 'global',
      details: `Atualizadas configurações globais da plataforma (Pix: ${updated.pix_key}, Trial padrão: ${updated.default_trial_days}d)`
    });

    return updated;
  }

  static getEffectiveLimits(tenantId: string) {
    const data = this.getStoreData();
    const plans: Plan[] = this.getPlans();
    const subscriptions: Subscription[] = data.subscriptions || MOCK_SUBSCRIPTIONS;
    const profiles: Profile[] = data.profiles || MOCK_PROFILES;

    const sub = subscriptions.find(s => s.tenant_id === tenantId) || {
      id: 'default',
      tenant_id: tenantId,
      plan_id: plans[0]?.id || 'default',
      status: 'ACTIVE' as const,
      starts_at: new Date().toISOString(),
      extra_users: 0
    };

    const plan = plans.find(p => p.id === sub.plan_id) || plans[0] || MOCK_PLANS[0];
    const extraUsers = Number(sub.extra_users) || 0;
    const basePlanUsers = Number(plan.max_users ?? plan.max_total_users ?? 5) || 5;
    const hasCustomMaxUsers =
      sub.custom_max_users !== undefined &&
      sub.custom_max_users !== null &&
      String(sub.custom_max_users).trim() !== '' &&
      Number(sub.custom_max_users) > 0;
    const maxUsers = hasCustomMaxUsers ? Number(sub.custom_max_users) : basePlanUsers + extraUsers;

    const tenantProfiles = profiles.filter(p => p.tenant_id === tenantId && p.is_active !== false && p.role !== 'SUPER_ADMIN');
    const usedUsers = tenantProfiles.length;
    const availableUsers = Math.max(0, maxUsers - usedUsers);
    const canAddUser = usedUsers < maxUsers;
    const extraUserPrice = Number(plan.extra_user_price ?? 15) || 15;
    const calculatedPrice = (Number(plan.monthly_price) || 0) + (extraUsers * extraUserPrice);
    const hasCustomPrice =
      sub.custom_price !== undefined &&
      sub.custom_price !== null &&
      String(sub.custom_price).trim() !== '' &&
      !Number.isNaN(Number(sub.custom_price));
    const finalMonthlyPrice = hasCustomPrice ? Number(sub.custom_price) : calculatedPrice;

    return {
      subscription: sub,
      plan,
      maxUsers,
      usedUsers,
      availableUsers,
      canAddUser,
      extraUsers,
      extraUserPrice,
      finalMonthlyPrice,
      maxTotal: maxUsers,
      usedTotal: usedUsers,
      usedAdmins: tenantProfiles.filter(p => p.role === 'ADMINISTRADOR').length,
      usedAttendants: tenantProfiles.filter(p => p.role === 'ATENDENTE').length,
      usedTechs: tenantProfiles.filter(p => p.role === 'TECNICO').length
    };
  }

  // --------------------------------------------------------------------------
  // PROFILES & PERMISSION GROUPS
  // --------------------------------------------------------------------------
  static getAllProfiles(): Profile[] {
    const data = this.getStoreData();
    return data.profiles || MOCK_PROFILES;
  }

  static getUsers(tenantId: string): Profile[] {
    const data = this.getStoreData();
    return (data.profiles || MOCK_PROFILES).filter((p: Profile) => p.tenant_id === tenantId);
  }

  static getEligibleTechnicians(tenantId: string): Profile[] {
    const users = this.getUsers(tenantId).filter(u => u.is_active !== false);
    const settings = this.getSettings(tenantId);
    const allowedGroupIds = settings.technician_group_ids;

    if (Array.isArray(allowedGroupIds) && allowedGroupIds.length > 0) {
      return users.filter(u => {
        if (u.group_id && allowedGroupIds.includes(u.group_id)) return true;
        if (allowedGroupIds.includes('default-tech-group') && u.role === 'TECNICO') return true;
        if (allowedGroupIds.includes('default-admin-group') && (u.role === 'ADMINISTRADOR' || u.role === 'SUPER_ADMIN')) return true;
        if (allowedGroupIds.includes('default-atendente-group') && u.role === 'ATENDENTE') return true;
        return false;
      });
    }

    // Default: only users in default-tech-group or with role TECNICO
    return users.filter(u => {
      if (u.group_id === 'default-tech-group') return true;
      if (u.role === 'TECNICO') return true;
      if (u.group_name && (u.group_name.toLowerCase().includes('técnico') || u.group_name.toLowerCase().includes('tecnico'))) return true;
      return false;
    });
  }

  static getPermissionGroups(tenantId?: string): PermissionGroup[] {
    const data = this.getStoreData();
    const groups: PermissionGroup[] = data.permissionGroups || DEFAULT_PERMISSION_GROUPS;
    return groups.filter(g => !g.tenant_id || !tenantId || g.tenant_id === tenantId);
  }

  static addPermissionGroup(group: Omit<PermissionGroup, 'id' | 'created_at' | 'updated_at'>, performedByName?: string): PermissionGroup {
    const data = this.getStoreData();
    const newGroup: PermissionGroup = { ...group, id: generateUUID(), is_system_default: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    data.permissionGroups.push(newGroup);
    this.saveStoreData(data);
    const { default_inactivity_timeout_minutes, ...dbGroup } = newGroup as any;
    this.enqueueOrExecuteMutation({ table: 'permission_groups', action: 'INSERT', payload: dbGroup, tenant_id: newGroup.tenant_id });

    this.logAudit({
      tenant_id: newGroup.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'CRIACAO_GRUPO_PERMISSOES',
      resource: 'permission_groups',
      resource_id: newGroup.id,
      details: `Criado grupo de permissões "${newGroup.name}" (Perfil base: ${newGroup.default_role}, Limite Desconto: ${newGroup.default_max_discount_percent}%)`
    });

    return newGroup;
  }

  static updatePermissionGroup(id: string, updates: Partial<PermissionGroup>, performedByName?: string): PermissionGroup {
    const data = this.getStoreData();
    const idx = data.permissionGroups.findIndex((g: PermissionGroup) => g.id === id);
    if (idx === -1) throw new Error('Grupo não encontrado');
    const old = data.permissionGroups[idx];
    const updated = { ...old, ...updates, updated_at: new Date().toISOString() };
    data.permissionGroups[idx] = updated;
    this.saveStoreData(data);
    const { default_inactivity_timeout_minutes, ...dbUpdates } = updates as any;
    if (Object.keys(dbUpdates).length > 0) {
      this.enqueueOrExecuteMutation({ table: 'permission_groups', action: 'UPDATE', payload: dbUpdates, matchField: 'id', matchValue: id });
    }

    const diffs: string[] = [];
    if (updates.name !== undefined && updates.name !== old.name) diffs.push(`Nome de "${old.name}" para "${updates.name}"`);
    if (updates.description !== undefined && updates.description !== old.description) diffs.push(`Descrição de "${old.description}" para "${updates.description}"`);
    if (updates.default_role !== undefined && updates.default_role !== old.default_role) diffs.push(`Função base de "${old.default_role}" para "${updates.default_role}"`);
    if (updates.default_max_discount_percent !== undefined && updates.default_max_discount_percent !== old.default_max_discount_percent) {
      diffs.push(`Limite de desconto de ${old.default_max_discount_percent}% para ${updates.default_max_discount_percent}%`);
    }
    if (updates.default_inactivity_timeout_minutes !== undefined && updates.default_inactivity_timeout_minutes !== old.default_inactivity_timeout_minutes) {
      diffs.push(`Timeout de inatividade de ${old.default_inactivity_timeout_minutes ?? 0}min para ${updates.default_inactivity_timeout_minutes}min`);
    }
    if (updates.permissions) {
      const activeCount = Object.values(updates.permissions).filter(Boolean).length;
      diffs.push(`Permissões atualizadas (${activeCount} ativas)`);
    }

    this.logAudit({
      tenant_id: old.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'ALTERACAO_GRUPO_PERMISSOES',
      resource: 'permission_groups',
      resource_id: id,
      details: diffs.length > 0
        ? `Atualizado grupo de permissões "${old.name}": ${diffs.join('; ')}`
        : `Atualizado grupo de permissões "${old.name}"`
    });

    return updated;
  }

  static deletePermissionGroup(id: string, performedByName?: string): boolean {
    const data = this.getStoreData();
    const group = data.permissionGroups.find((g: PermissionGroup) => g.id === id);
    if (group?.is_system_default) throw new Error('Grupos padrão do sistema não podem ser excluídos.');
    data.permissionGroups = data.permissionGroups.filter((g: PermissionGroup) => g.id !== id);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'permission_groups', action: 'DELETE', payload: null, matchField: 'id', matchValue: id });

    if (group) {
      this.logAudit({
        tenant_id: group.tenant_id,
        user_name: performedByName || 'Administrador',
        action: 'EXCLUSAO_GRUPO_PERMISSOES',
        resource: 'permission_groups',
        resource_id: id,
        details: `Excluído grupo de permissões "${group.name}"`
      });
    }

    return true;
  }

  static addUser(user: Omit<Profile, 'id' | 'created_at'>, performedByName?: string): Profile {
    const data = this.getStoreData();
    if (user.tenant_id) {
      const limits = this.getEffectiveLimits(user.tenant_id);
      if (!limits.canAddUser) throw new Error(`Limite máximo de usuários atingido (${limits.maxUsers} usuários). Adquira usuários extras.`);
    }
    const finalPassword = user.password
      ? (isPasswordHashed(user.password) ? user.password : hashPassword(user.password))
      : undefined;
    const mustChange = user.must_change_password !== undefined ? user.must_change_password : true;

    const newUser: Profile = {
      ...user,
      email: normalizeUserEmail(user.email),
      id: generateUUID(),
      password: finalPassword,
      must_change_password: mustChange,
      created_at: new Date().toISOString()
    };
    data.profiles.push(newUser);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'profiles', action: 'INSERT', payload: newUser, tenant_id: newUser.tenant_id });

    if (typeof window !== 'undefined' && user.password) {
      void syncUserAuthViaBridge({
        targetUserId: newUser.id,
        email: newUser.email,
        password: user.password,
        isActive: newUser.is_active !== false,
        mustChangePassword: mustChange
      }).catch(() => {});
    }

    this.logAudit({
      tenant_id: newUser.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'CADASTRO_USUARIO',
      resource: 'profiles',
      resource_id: newUser.id,
      details: `Cadastrado novo usuário "${newUser.full_name}" (Função: ${newUser.role}, Grupo: ${newUser.group_name || 'Nenhum'}, E-mail: ${newUser.email}${newUser.phone ? `, Tel: ${newUser.phone}` : ''})`
    });

    return newUser;
  }

  static updateUser(id: string, updates: Partial<Profile>, performedByName?: string): Profile {
    const data = this.getStoreData();
    const idx = data.profiles.findIndex((p: Profile) => p.id === id);
    if (idx === -1) throw new Error('Usuário não encontrado');
    const old = data.profiles[idx];
    const sanitizedUpdates = { ...updates };
    if (sanitizedUpdates.email !== undefined) {
      sanitizedUpdates.email = normalizeUserEmail(sanitizedUpdates.email);
    }
    if (sanitizedUpdates.password && !isPasswordHashed(sanitizedUpdates.password)) {
      sanitizedUpdates.password = hashPassword(sanitizedUpdates.password);
    }
    const updated = { ...old, ...sanitizedUpdates };
    data.profiles[idx] = updated;
    this.saveStoreData(data);

    const directDbUpdates: Record<string, any> = { ...sanitizedUpdates };
    if (this.isRemoteAuthBridgeAvailable()) {
      delete directDbUpdates.password;
      delete directDbUpdates.email;
      delete directDbUpdates.must_change_password;
    }
    if (Object.keys(directDbUpdates).length > 0) {
      this.enqueueOrExecuteMutation({ table: 'profiles', action: 'UPDATE', payload: directDbUpdates, matchField: 'id', matchValue: id, tenant_id: old.tenant_id });
    }

    if (
      typeof window !== 'undefined' &&
      (updates.password !== undefined || updates.email !== undefined || updates.is_active !== undefined || updates.must_change_password !== undefined)
    ) {
      void syncUserAuthViaBridge({
        targetUserId: id,
        email: updates.email,
        password: updates.password,
        isActive: updates.is_active,
        mustChangePassword: updates.must_change_password
      }).catch(() => {});
    }

    const diffs: string[] = [];
    if (updates.full_name !== undefined && updates.full_name !== old.full_name) diffs.push(`Nome de "${old.full_name}" para "${updates.full_name}"`);
    if (updates.email !== undefined && updates.email !== old.email) diffs.push(`E-mail de "${old.email}" para "${updates.email}"`);
    if (updates.phone !== undefined && updates.phone !== old.phone) diffs.push(`Telefone de "${old.phone || '(vazio)'}" para "${updates.phone || '(vazio)'}"`);
    if (updates.role !== undefined && updates.role !== old.role) diffs.push(`Função de "${old.role}" para "${updates.role}"`);
    if (updates.group_name !== undefined && updates.group_name !== old.group_name) diffs.push(`Grupo de "${old.group_name || 'Nenhum'}" para "${updates.group_name}"`);
    if (updates.is_active !== undefined && updates.is_active !== old.is_active) diffs.push(updates.is_active ? `Status ativado` : `Status desativado (Inativo)`);
    if (updates.max_discount_percent !== undefined && updates.max_discount_percent !== old.max_discount_percent) {
      diffs.push(`Limite de desconto de ${old.max_discount_percent ?? 10}% para ${updates.max_discount_percent}%`);
    }
    if (updates.inactivity_timeout_minutes !== undefined && updates.inactivity_timeout_minutes !== old.inactivity_timeout_minutes) {
      diffs.push(`Timeout de inatividade de ${old.inactivity_timeout_minutes ?? 0}min para ${updates.inactivity_timeout_minutes}min`);
    }

    this.logAudit({
      tenant_id: old.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'ALTERACAO_USUARIO',
      resource: 'profiles',
      resource_id: id,
      details: diffs.length > 0
        ? `Alterado usuário "${old.full_name}": ${diffs.join('; ')}`
        : `Atualizado cadastro do usuário "${old.full_name}"`
    });

    return updated;
  }

  static async changeUserEmailAsync(params: {
    targetUserId: string;
    newEmail: string;
    actor: Profile;
    hasManageUsersPermission: boolean;
  }): Promise<Profile> {
    const validation = validateUserEmail(params.newEmail);
    if (!validation.valid) {
      throw new Error(validation.error || 'Informe um endereço de e-mail válido.');
    }

    const initialData = this.getStoreData();
    const target = (initialData.profiles || []).find((p: Profile) => p.id === params.targetUserId);
    if (!target) {
      throw new Error('Usuário não encontrado.');
    }

    const perm = canManageUserEmail(params.actor, target, params.hasManageUsersPermission);
    if (!perm.allowed) {
      throw new Error(perm.reason || 'Sem permissão para alterar o e-mail deste usuário.');
    }

    const previousEmail = normalizeUserEmail(target.email);
    if (validation.normalized === previousEmail) {
      throw new Error('O novo e-mail é igual ao e-mail atual do colaborador.');
    }

    const localConflict = (initialData.profiles || []).find(
      (p: Profile) => p.id !== target.id && normalizeUserEmail(p.email) === validation.normalized
    );
    if (localConflict) {
      throw new Error('Este endereço de e-mail já está em uso por outro usuário.');
    }

    let bridgeRes: { ok: boolean; emailChanged?: boolean; user?: Profile; error?: string };
    try {
      bridgeRes = await syncUserAuthViaBridge({
        targetUserId: target.id,
        email: validation.normalized
      });
    } catch (err: any) {
      if (err instanceof AuthBridgeHttpError) {
        throw err;
      }
      throw new Error('Não foi possível conectar ao servidor para alterar o e-mail. Verifique sua conexão e tente novamente.');
    }

    if (!bridgeRes?.ok) {
      throw new Error(bridgeRes?.error || 'Não foi possível atualizar o e-mail de acesso.');
    }

    const freshData = this.getStoreData();
    const idx = (freshData.profiles || []).findIndex((p: Profile) => p.id === target.id);
    if (idx === -1) {
      throw new Error('Usuário não encontrado.');
    }

    const isSelf = params.actor.id === target.id;
    const updatedUser: Profile = {
      ...freshData.profiles[idx],
      ...(bridgeRes.user ? sanitizeRemoteProfile(bridgeRes.user) : {}),
      email: validation.normalized
    };
    if (!isSelf) {
      updatedUser.active_session_token = undefined;
      updatedUser.active_session_device = undefined;
      updatedUser.active_session_ip = undefined;
      updatedUser.active_session_at = undefined;
    }

    freshData.profiles[idx] = updatedUser;

    if (!Array.isArray(freshData.auditLogs)) freshData.auditLogs = [];
    freshData.auditLogs.unshift({
      id: generateUUID(),
      tenant_id: target.tenant_id,
      user_id: params.actor.id,
      user_name: params.actor.full_name || 'Administrador',
      action: 'ALTERACAO_EMAIL_USUARIO',
      resource: 'profiles',
      resource_id: target.id,
      details: `Alterado e-mail de acesso do usuário "${target.full_name}" de "${target.email}" para "${validation.normalized}"`,
      created_at: new Date().toISOString()
    });

    this.saveStoreData(freshData);
    return updatedUser;
  }

  static deleteUser(id: string, performedByName?: string): boolean {
    const data = this.getStoreData();
    const old = (data.profiles || []).find((p: Profile) => p.id === id);
    data.profiles = (data.profiles || []).filter((p: Profile) => p.id !== id);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'profiles', action: 'DELETE', payload: null, matchField: 'id', matchValue: id, tenant_id: old?.tenant_id });

    if (old) {
      this.logAudit({
        tenant_id: old.tenant_id,
        user_name: performedByName || 'Administrador',
        action: 'EXCLUSAO_USUARIO',
        resource: 'profiles',
        resource_id: id,
        details: `Excluído usuário "${old.full_name}" (${old.email}, Função: ${old.role})`
      });
    }

    return true;
  }

  static changeUserPassword(
    id: string,
    newPass: string,
    performedByName?: string,
    resetMustChange: boolean = false,
    currentPassword?: string
  ): Profile {
    const data = this.getStoreData();
    const idx = data.profiles.findIndex((p: Profile) => p.id === id);
    if (idx === -1) throw new Error('Usuário não encontrado');
    const user = data.profiles[idx];
    const hashedPassword = isPasswordHashed(newPass) ? newPass : hashPassword(newPass);
    user.password = hashedPassword;
    if (resetMustChange) {
      user.must_change_password = false;
    }
    this.saveStoreData(data);

    if (!this.isRemoteAuthBridgeAvailable()) {
      this.enqueueOrExecuteMutation({
        table: 'profiles',
        action: 'UPDATE',
        payload: {
          password: hashedPassword,
          ...(resetMustChange ? { must_change_password: false } : {})
        },
        matchField: 'id',
        matchValue: id,
        tenant_id: user.tenant_id
      });
    }

    if (typeof window !== 'undefined') {
      void syncUserAuthViaBridge({
        targetUserId: id,
        currentPassword,
        password: newPass,
        mustChangePassword: resetMustChange ? false : undefined
      }).catch(() => {});
    }

    this.logAudit({
      tenant_id: user.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'ALTERACAO_SENHA',
      resource: 'profiles',
      resource_id: id,
      details: `Redefinida a senha de acesso do usuário "${user.full_name}" (${user.email})`
    });

    return user;
  }

  static changeOwnPassword(id: string, currentPass: string, newPass: string): Profile {
    if (!currentPass || !currentPass.trim()) {
      throw new Error('Informe a sua senha atual para confirmar a alteração.');
    }
    if (!newPass || newPass.trim().length < 4) {
      throw new Error('A nova senha deve ter no mínimo 4 caracteres.');
    }
    if (currentPass === newPass) {
      throw new Error('A nova senha deve ser diferente da senha atual.');
    }

    const data = this.getStoreData();
    const idx = (data.profiles || []).findIndex((p: Profile) => p.id === id);
    if (idx === -1) throw new Error('Usuário não encontrado.');
    const user = data.profiles[idx];

    if (!user.password || !verifyPassword(currentPass, user.password)) {
      throw new Error('A senha atual informada está incorreta.');
    }

    return this.changeUserPassword(id, newPass, user.full_name, true, currentPass);
  }

  private static maskEmailAddress(email: string): string {
    const [local, domain] = email.split('@');
    if (!local || !domain) return email;
    if (local.length <= 2) return `${local[0] || '*'}*@${domain}`;
    return `${local.slice(0, 2)}${'*'.repeat(Math.max(2, local.length - 3))}${local.slice(-1)}@${domain}`;
  }

  static async requestPasswordResetByEmail(email: string): Promise<{
    success: boolean;
    maskedEmail: string;
    resetCode: string;
    message: string;
  }> {
    const normalizedEmail = (email || '').toLowerCase().trim();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      throw new Error('Informe um endereço de e-mail válido.');
    }

    if (process.env.NODE_ENV !== 'test') {
      const maskedEmail = this.maskEmailAddress(normalizedEmail);
      const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined;
      try {
        await requestPasswordResetViaAuthBridge({ email: normalizedEmail, redirectTo });
      } catch {
        try {
          await supabase.auth.resetPasswordForEmail(normalizedEmail, redirectTo ? { redirectTo } : undefined);
        } catch {
          // ignore offline SMTP errors
        }
      }
      return {
        success: true,
        maskedEmail,
        resetCode: '',
        message: `Se o e-mail ${maskedEmail} estiver cadastrado e ativo, enviamos as instruções de redefinição. Caso não receba em alguns minutos, solicite ao administrador da empresa.`
      };
    }

    const data = this.getStoreData();
    if (!Array.isArray(data.profiles)) data.profiles = [];
    let user: Profile | undefined = data.profiles.find(
      (p: Profile) => p.email?.toLowerCase().trim() === normalizedEmail
    );

    const isTestEnv = process.env.NODE_ENV === 'test';
    const maskedEmail = this.maskEmailAddress(normalizedEmail);
    const bytes = new Uint32Array(1);
    globalThis.crypto.getRandomValues(bytes);
    const resetCode = isTestEnv ? String((bytes[0] % 900000) + 100000) : '';

    if (user && user.is_active !== false) {
      if (isTestEnv && resetCode) {
        const expiresAt = Date.now() + 15 * 60 * 1000;
        const updatedCustomPerms: Record<string, any> = {
          ...(user.custom_permissions || {}),
          _reset_code_hash: hashPassword(resetCode),
          _reset_expires_at: expiresAt
        };
        user.custom_permissions = updatedCustomPerms;
        this.saveStoreData(data);
      }

      this.logAudit({
        tenant_id: user.tenant_id,
        user_name: user.full_name,
        action: 'SOLICITACAO_REDEFINICAO_EMAIL',
        resource: 'profiles',
        resource_id: user.id,
        details: `Solicitada redefinição de senha para o e-mail cadastrado (${maskedEmail})`
      });

      try {
        const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined;
        await supabase.auth.resetPasswordForEmail(normalizedEmail, redirectTo ? { redirectTo } : undefined);
      } catch {
        // Supabase Auth SMTP optional in local/offline environments
      }
    }

    return {
      success: true,
      maskedEmail,
      resetCode,
      message: `Se o e-mail ${maskedEmail} estiver cadastrado e ativo, enviamos as instruções de redefinição. Caso não receba em alguns minutos, solicite ao administrador da empresa.`
    };
  }

  static confirmPasswordResetByEmail(email: string, code: string, newPass: string): Profile {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Utilize o link de redefinição enviado por e-mail ou solicite ao administrador.');
    }
    const normalizedEmail = (email || '').toLowerCase().trim();
    const cleanCode = (code || '').trim();
    if (!cleanCode) {
      throw new Error('Informe o código de verificação recebido no e-mail.');
    }
    if (!newPass || newPass.trim().length < 8) {
      throw new Error('A nova senha deve ter no mínimo 8 caracteres.');
    }

    const data = this.getStoreData();
    const idx = (data.profiles || []).findIndex(
      (p: Profile) => p.email?.toLowerCase().trim() === normalizedEmail && p.is_active !== false
    );
    if (idx === -1) {
      throw new Error('Código de verificação inválido ou expirado.');
    }

    const user = data.profiles[idx];
    const perms: Record<string, any> = user.custom_permissions || {};
    const storedHash = typeof perms._reset_code_hash === 'string' ? perms._reset_code_hash : '';
    const expiresAt = Number(perms._reset_expires_at || 0);

    if (!storedHash || !expiresAt || Date.now() > expiresAt || !verifyPassword(cleanCode, storedHash)) {
      throw new Error('Código de verificação inválido ou expirado.');
    }

    const cleanedPerms: Record<string, any> = { ...perms };
    delete cleanedPerms._reset_code_hash;
    delete cleanedPerms._reset_expires_at;
    user.custom_permissions = cleanedPerms;
    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'profiles',
      action: 'UPDATE',
      payload: { custom_permissions: cleanedPerms },
      matchField: 'id',
      matchValue: user.id,
      tenant_id: user.tenant_id
    });

    return this.changeUserPassword(user.id, newPass, user.full_name, true);
  }

  static updateUserPermissions(
    id: string,
    permissions: Record<string, boolean>,
    performedByName?: string,
    maxDiscountPercent?: number,
    inactivityTimeoutMinutes?: number,
    groupUpdate?: {
      group_id: string;
      group_name: string;
      role?: UserRole;
    }
  ): Profile {
    const data = this.getStoreData();
    const idx = data.profiles.findIndex((p: Profile) => p.id === id);
    if (idx === -1) throw new Error('Usuário não encontrado');
    const oldUser = data.profiles[idx];
    const prevGroupId = oldUser.group_id;
    const prevGroupName = oldUser.group_name;
    const prevRole = oldUser.role;
    const newPermCount = Object.values(permissions || {}).filter(Boolean).length;

    data.profiles[idx].custom_permissions = permissions;
    if (maxDiscountPercent !== undefined) {
      data.profiles[idx].max_discount_percent = maxDiscountPercent;
    }
    if (inactivityTimeoutMinutes !== undefined) {
      data.profiles[idx].inactivity_timeout_minutes = inactivityTimeoutMinutes;
    }
    if (groupUpdate) {
      data.profiles[idx].group_id = groupUpdate.group_id;
      data.profiles[idx].group_name = groupUpdate.group_name;
      if (groupUpdate.role !== undefined && groupUpdate.role !== prevRole) {
        data.profiles[idx].role = groupUpdate.role;
      }
    }
    this.saveStoreData(data);

    const dbUpdates: any = {
      custom_permissions: permissions
    };
    if (maxDiscountPercent !== undefined) dbUpdates.max_discount_percent = maxDiscountPercent;
    if (inactivityTimeoutMinutes !== undefined) dbUpdates.inactivity_timeout_minutes = inactivityTimeoutMinutes;
    if (groupUpdate) {
      dbUpdates.group_id = groupUpdate.group_id;
      dbUpdates.group_name = groupUpdate.group_name;
      if (groupUpdate.role !== undefined && groupUpdate.role !== prevRole) {
        dbUpdates.role = groupUpdate.role;
      }
    }

    this.enqueueOrExecuteMutation({ table: 'profiles', action: 'UPDATE', payload: dbUpdates, matchField: 'id', matchValue: id, tenant_id: oldUser.tenant_id });

    const extraNotes: string[] = [];
    if (groupUpdate && (groupUpdate.group_id !== prevGroupId || groupUpdate.group_name !== prevGroupName)) {
      extraNotes.push(`Grupo: "${prevGroupName || 'Nenhum'}" → "${groupUpdate.group_name}"`);
    }
    if (groupUpdate?.role !== undefined && groupUpdate.role !== prevRole) {
      extraNotes.push(`Função: ${prevRole} → ${groupUpdate.role}`);
    }
    if (maxDiscountPercent !== undefined) extraNotes.push(`Limite Desconto: ${maxDiscountPercent}%`);
    if (inactivityTimeoutMinutes !== undefined) extraNotes.push(`Timeout Inatividade: ${inactivityTimeoutMinutes === 0 ? 'Desativado' : `${inactivityTimeoutMinutes}min`}`);

    this.logAudit({
      tenant_id: oldUser.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'PERMISSOES_USUARIO',
      resource: 'profiles',
      resource_id: id,
      details: `Atualizadas permissões personalizadas do usuário "${oldUser.full_name}" (${newPermCount} permissões concedidas${extraNotes.length > 0 ? `, ${extraNotes.join(', ')}` : ''})`
    });

    return data.profiles[idx];
  }

  static terminateUserSession(userId: string, performedByName?: string): Profile {
    const data = this.getStoreData();
    const idx = (data.profiles || []).findIndex((p: Profile) => p.id === userId);
    if (idx === -1) throw new Error('Usuário não encontrado');
    const user = data.profiles[idx];
    const prevDevice = user.active_session_device || 'Sessão Ativa';
    
    user.active_session_token = undefined;
    user.active_session_device = undefined;
    user.active_session_ip = undefined;
    user.active_session_at = undefined;
    data.profiles[idx] = { ...user };
    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'profiles',
      action: 'UPDATE',
      payload: {
        active_session_token: null,
        active_session_device: null,
        active_session_ip: null,
        active_session_at: null
      },
      matchField: 'id',
      matchValue: userId,
      tenant_id: user.tenant_id
    });

    this.logAudit({
      tenant_id: user.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'ENCERRAR_SESSAO',
      resource: 'profiles',
      resource_id: userId,
      details: `Encerramento forçado de sessão ativa do usuário "${user.full_name}" (${prevDevice})`
    });

    return data.profiles[idx];
  }

  static updateUserInactivityTimeout(userId: string, timeoutMinutes: number, performedByName?: string): Profile {
    const data = this.getStoreData();
    const idx = (data.profiles || []).findIndex((p: Profile) => p.id === userId);
    if (idx === -1) throw new Error('Usuário não encontrado');
    const user = data.profiles[idx];
    const oldTimeout = user.inactivity_timeout_minutes ?? 0;
    const cleanTimeout = Math.max(0, Number(timeoutMinutes) || 0);

    user.inactivity_timeout_minutes = cleanTimeout;
    data.profiles[idx] = { ...user };
    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'profiles',
      action: 'UPDATE',
      payload: {
        inactivity_timeout_minutes: cleanTimeout
      },
      matchField: 'id',
      matchValue: userId,
      tenant_id: user.tenant_id
    });

    this.logAudit({
      tenant_id: user.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'ALTERACAO_TIMEOUT_INATIVIDADE',
      resource: 'profiles',
      resource_id: userId,
      details: `Alterado tempo de inatividade do usuário "${user.full_name}" de ${oldTimeout}min para ${cleanTimeout}min`
    });

    return data.profiles[idx];
  }

  static getUserInactivityTimeout(userId: string): number {
    const data = this.getStoreData();
    const user = (data.profiles || []).find((p: Profile) => p.id === userId);
    if (!user) return 0;
    if (user.inactivity_timeout_minutes !== undefined && user.inactivity_timeout_minutes !== null) {
      return Number(user.inactivity_timeout_minutes);
    }
    if (user.group_id) {
      const group = (data.permissionGroups || []).find((g: PermissionGroup) => g.id === user.group_id);
      if (group && group.default_inactivity_timeout_minutes !== undefined && group.default_inactivity_timeout_minutes !== null) {
        return Number(group.default_inactivity_timeout_minutes);
      }
    }
    if (user.tenant_id) {
      const settings = this.getSettings(user.tenant_id);
      if (settings && settings.default_inactivity_timeout_minutes !== undefined && settings.default_inactivity_timeout_minutes !== null) {
        return Number(settings.default_inactivity_timeout_minutes);
      }
    }
    return 0;
  }

  static getUserMaxDiscountPercent(userId: string): number {
    const data = this.getStoreData();
    const user = (data.profiles || []).find((p: Profile) => p.id === userId);
    if (!user) return 0;
    if (user.role === 'ADMINISTRADOR' || user.role === 'SUPER_ADMIN') return 100;
    if (user.max_discount_percent !== undefined && user.max_discount_percent !== null) {
      return Number(user.max_discount_percent);
    }
    if (user.group_id) {
      const group = (data.permissionGroups || []).find((g: PermissionGroup) => g.id === user.group_id);
      if (group && group.default_max_discount_percent !== undefined && group.default_max_discount_percent !== null) {
        return Number(group.default_max_discount_percent);
      }
    }
    if (user.role === 'ATENDENTE') return 10;
    return 0;
  }

  // --------------------------------------------------------------------------
  // CUSTOMERS
  // --------------------------------------------------------------------------
  static getCustomers(tenantId: string): Customer[] {
    const data = this.getStoreData();
    return (data.customers || MOCK_CUSTOMERS).filter((c: Customer) => c.tenant_id === tenantId);
  }

  static addCustomer(customer: Omit<Customer, 'id' | 'internal_code' | 'created_at'>, performedByName?: string): Customer {
    const data = this.getStoreData();
    const tenantCustomers = (data.customers || []).filter((c: Customer) => c.tenant_id === customer.tenant_id);

    const conflict = findCustomerDuplicateConflict(tenantCustomers, {
      phone: customer.phone,
      secondary_phone: customer.secondary_phone,
      document: customer.document
    });
    if (conflict) {
      throw new Error(conflict.message);
    }

    const formattedPhone =
      normalizePhoneDigits(customer.phone).length >= 10
        ? formatPhoneMask(customer.phone)
        : (customer.phone || '').trim();
    const formattedSecondary =
      customer.secondary_phone && normalizePhoneDigits(customer.secondary_phone).length >= 10
        ? formatPhoneMask(customer.secondary_phone)
        : (customer.secondary_phone || '').trim();
    const docDigits = normalizeDocumentDigits(customer.document);
    const formattedDoc =
      docDigits.length === 11 || docDigits.length === 14
        ? formatCpfCnpjMask(docDigits)
        : (customer.document || '').trim();
    const normalizedName = normalizeSingleSpaceText(customer.name);
    const normalizedCompanyName =
      customer.company_name !== undefined ? normalizeSingleSpaceText(customer.company_name) || undefined : undefined;

    const maxCode = tenantCustomers.reduce((max: number, c: Customer) => (c.internal_code > max ? c.internal_code : max), 100);
    const newCustomer: Customer = {
      ...customer,
      name: normalizedName,
      company_name: normalizedCompanyName,
      phone: formattedPhone,
      secondary_phone: formattedSecondary || undefined,
      document: formattedDoc || undefined,
      whatsapp_opt_in: customer.whatsapp_opt_in !== false,
      id: generateUUID(),
      internal_code: maxCode + 1,
      created_at: new Date().toISOString()
    };
    data.customers.push(newCustomer);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({
      table: 'customers',
      action: 'INSERT',
      payload: {
        id: newCustomer.id,
        tenant_id: newCustomer.tenant_id,
        internal_code: newCustomer.internal_code,
        name: newCustomer.name,
        document: newCustomer.document || null,
        phone: newCustomer.phone,
        whatsapp: newCustomer.whatsapp || null,
        email: newCustomer.email || null,
        company_name: newCustomer.company_name || null,
        notes: newCustomer.notes || null,
        phone_is_whatsapp: newCustomer.phone_is_whatsapp || false,
        secondary_phone: newCustomer.secondary_phone || null,
        secondary_phone_is_whatsapp: newCustomer.secondary_phone_is_whatsapp || false,
        whatsapp_opt_in: newCustomer.whatsapp_opt_in !== false
      },
      tenant_id: newCustomer.tenant_id
    });

    this.logAudit({
      tenant_id: newCustomer.tenant_id,
      user_name: performedByName || 'Atendente',
      action: 'CADASTRO_CLIENTE',
      resource: 'customers',
      resource_id: newCustomer.id,
      details: `Cadastrado cliente "${newCustomer.name}" (Cód: ${newCustomer.internal_code}, Tel: ${newCustomer.phone}${newCustomer.document ? `, Doc: ${newCustomer.document}` : ''}${newCustomer.email ? `, E-mail: ${newCustomer.email}` : ''}${newCustomer.company_name ? `, Razão: ${newCustomer.company_name}` : ''})`
    });

    return newCustomer;
  }

  static updateCustomer(id: string, updates: Partial<Customer>, performedByName?: string): Customer {
    const data = this.getStoreData();
    const idx = data.customers.findIndex((c: Customer) => c.id === id);
    if (idx === -1) throw new Error('Cliente não encontrado');
    const old = data.customers[idx];

    const normalizedUpdates: Partial<Customer> = { ...updates };
    if (normalizedUpdates.name !== undefined) {
      normalizedUpdates.name = normalizeSingleSpaceText(normalizedUpdates.name);
    }
    if (normalizedUpdates.company_name !== undefined) {
      normalizedUpdates.company_name = normalizeSingleSpaceText(normalizedUpdates.company_name) || undefined;
    }
    if (normalizedUpdates.phone !== undefined && normalizePhoneDigits(normalizedUpdates.phone).length >= 10) {
      normalizedUpdates.phone = formatPhoneMask(normalizedUpdates.phone);
    }
    if (
      normalizedUpdates.secondary_phone !== undefined &&
      normalizedUpdates.secondary_phone &&
      normalizePhoneDigits(normalizedUpdates.secondary_phone).length >= 10
    ) {
      normalizedUpdates.secondary_phone = formatPhoneMask(normalizedUpdates.secondary_phone);
    }
    if (normalizedUpdates.document !== undefined && normalizedUpdates.document) {
      const dDigits = normalizeDocumentDigits(normalizedUpdates.document);
      if (dDigits.length === 11 || dDigits.length === 14) {
        normalizedUpdates.document = formatCpfCnpjMask(dDigits);
      }
    }

    if (
      normalizedUpdates.phone !== undefined ||
      normalizedUpdates.secondary_phone !== undefined ||
      normalizedUpdates.document !== undefined
    ) {
      const tenantCustomers = (data.customers || []).filter((c: Customer) => c.tenant_id === old.tenant_id);
      const conflict = findCustomerDuplicateConflict(
        tenantCustomers,
        {
          phone: normalizedUpdates.phone !== undefined ? normalizedUpdates.phone : old.phone,
          secondary_phone:
            normalizedUpdates.secondary_phone !== undefined ? normalizedUpdates.secondary_phone : old.secondary_phone,
          document: normalizedUpdates.document !== undefined ? normalizedUpdates.document : old.document
        },
        id
      );
      if (conflict) {
        throw new Error(conflict.message);
      }
    }

    const updated = { ...old, ...normalizedUpdates, updated_at: new Date().toISOString() };
    data.customers[idx] = updated;
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'customers', action: 'UPDATE', payload: normalizedUpdates, matchField: 'id', matchValue: id, tenant_id: old.tenant_id });

    const diffs: string[] = [];
    if (updates.name !== undefined && updates.name !== old.name) diffs.push(`Nome de "${old.name}" para "${updates.name}"`);
    if (updates.phone !== undefined && updates.phone !== old.phone) diffs.push(`Telefone de "${old.phone || '(vazio)'}" para "${updates.phone}"`);
    if (updates.secondary_phone !== undefined && updates.secondary_phone !== old.secondary_phone) diffs.push(`Tel. Secundário de "${old.secondary_phone || '(vazio)'}" para "${updates.secondary_phone || '(vazio)'}"`);
    if (updates.whatsapp_opt_in !== undefined && Boolean(updates.whatsapp_opt_in) !== Boolean(old.whatsapp_opt_in ?? true)) {
      diffs.push(`Avisos automáticos WhatsApp: ${updates.whatsapp_opt_in ? 'Ativado' : 'Desativado'}`);
    }
    if (updates.whatsapp !== undefined && updates.whatsapp !== old.whatsapp) diffs.push(`WhatsApp de "${old.whatsapp || '(vazio)'}" para "${updates.whatsapp || '(vazio)'}"`);
    if (updates.document !== undefined && updates.document !== old.document) diffs.push(`Documento/CPF/CNPJ de "${old.document || '(vazio)'}" para "${updates.document || '(vazio)'}"`);
    if (updates.email !== undefined && updates.email !== old.email) diffs.push(`E-mail de "${old.email || '(vazio)'}" para "${updates.email || '(vazio)'}"`);
    if (updates.company_name !== undefined && updates.company_name !== old.company_name) diffs.push(`Razão Social/Empresa de "${old.company_name || '(vazio)'}" para "${updates.company_name || '(vazio)'}"`);
    if (updates.notes !== undefined && updates.notes !== old.notes) diffs.push(`Observações atualizadas`);

    this.logAudit({
      tenant_id: old.tenant_id,
      user_name: performedByName || 'Atendente',
      action: 'ALTERACAO_CLIENTE',
      resource: 'customers',
      resource_id: id,
      details: diffs.length > 0
        ? `Alterado cliente "${old.name}" (Cód: ${old.internal_code}): ${diffs.join('; ')}`
        : `Atualizado cadastro do cliente "${old.name}"`
    });

    return updated;
  }

  static deleteCustomer(id: string, performedByName?: string): boolean {
    const data = this.getStoreData();
    const old = (data.customers || []).find((c: Customer) => c.id === id);
    data.customers = (data.customers || []).filter((c: Customer) => c.id !== id);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'customers', action: 'UPDATE', payload: { deleted_at: new Date().toISOString() }, matchField: 'id', matchValue: id, tenant_id: old?.tenant_id });

    if (old) {
      this.logAudit({
        tenant_id: old.tenant_id,
        user_name: performedByName || 'Administrador',
        action: 'EXCLUSAO_CLIENTE',
        resource: 'customers',
        resource_id: id,
        details: `Excluído cliente "${old.name}" (Cód: ${old.internal_code}, Tel: ${old.phone || 'N/A'})`
      });
    }

    return true;
  }

  static anonymizeCustomer(id: string, performedByName?: string): Customer {
    const data = this.getStoreData();
    const idx = (data.customers || []).findIndex((c: Customer) => c.id === id);
    if (idx === -1) throw new Error('Cliente não encontrado');
    const old = data.customers[idx];
    const anonData = buildLgpdAnonymizedCustomer(id);
    const updated: Customer = {
      ...old,
      ...anonData,
      updated_at: new Date().toISOString()
    };
    data.customers[idx] = updated;

    // Update customer reference in linked service orders
    if (Array.isArray(data.serviceOrders)) {
      data.serviceOrders.forEach((so: ServiceOrder) => {
        if (so.customer_id === id) {
          so.customer = updated;
        }
      });
    }

    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({
      table: 'customers',
      action: 'UPDATE',
      payload: anonData,
      matchField: 'id',
      matchValue: id,
      tenant_id: old.tenant_id
    });

    this.logAudit({
      tenant_id: old.tenant_id,
      user_name: performedByName || 'Encarregado DPO / Admin',
      action: 'ANONIMIZACAO_LGPD',
      resource: 'customers',
      resource_id: id,
      details: `Anonimização irrevogável executada para o titular Cód. #${old.internal_code} com base no Art. 18 da LGPD.`
    });

    return updated;
  }

  // --------------------------------------------------------------------------
  // GENERIC CATALOG: CATEGORIES, BRANDS, MODELS & SERVICES
  // --------------------------------------------------------------------------
  static getCategories(tenantId?: string): ItemCategory[] {
    const data = this.getStoreData();
    const cats: ItemCategory[] = data.categories || INITIAL_CATEGORIES;
    return cats
      .filter(c => !c.tenant_id || !tenantId || c.tenant_id === tenantId)
      .map(c => enrichCategoryWithDefaults(c));
  }

  static addCategory(category: Omit<ItemCategory, 'id' | 'created_at' | 'updated_at'>, performedByName?: string): ItemCategory {
    const data = this.getStoreData();
    const normalizedName = normalizeSingleSpaceText(category.name);
    const normalizedDesc =
      category.description !== undefined ? normalizeSingleSpaceText(category.description) || undefined : undefined;
    const newCategory: ItemCategory = {
      ...category,
      name: normalizedName,
      description: normalizedDesc,
      checklist_visibility: category.checklist_visibility || 'BOTH',
      input_weight_visibility: category.input_weight_visibility || 'BOTH',
      id: generateUUID(),
      slug: category.slug || normalizedName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''),
      is_active: category.is_active !== false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    if (!Array.isArray(data.categories)) data.categories = [...INITIAL_CATEGORIES];
    data.categories.push(newCategory);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({
      table: 'item_categories',
      action: 'INSERT',
      payload: {
        id: newCategory.id,
        tenant_id: newCategory.tenant_id || null,
        name: newCategory.name,
        slug: newCategory.slug,
        description: newCategory.description || null,
        icon: newCategory.icon || 'Layers',
        identifier_label: newCategory.identifier_label || 'Nº de Série',
        inspection_type: newCategory.inspection_type || 'STANDARD',
        inspection_type_label: newCategory.inspection_type_label || null,
        checklist_items: newCategory.checklist_items || [],
        checklist_visibility: newCategory.checklist_visibility || 'BOTH',
        input_weight_visibility: newCategory.input_weight_visibility || 'BOTH',
        custom_fields: newCategory.custom_fields || [],
        technical_verdicts: newCategory.technical_verdicts || [],
        is_system: newCategory.is_system || false,
        is_active: newCategory.is_active !== false
      },
      tenant_id: newCategory.tenant_id
    });

    this.logAudit({
      tenant_id: newCategory.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'CADASTRO_CATEGORIA',
      resource: 'categories',
      resource_id: newCategory.id,
      details: `Cadastrada categoria de equipamento "${newCategory.name}" (Tipo de inspeção: ${newCategory.inspection_type})`
    });

    return newCategory;
  }

  static updateCategory(id: string, updates: Partial<ItemCategory>, performedByName?: string): ItemCategory {
    const data = this.getStoreData();
    if (!Array.isArray(data.categories)) data.categories = [...INITIAL_CATEGORIES];
    const idx = data.categories.findIndex((c: ItemCategory) => c.id === id);
    if (idx === -1) throw new Error('Categoria não encontrada');
    const old = data.categories[idx];
    const normalizedUpdates: Partial<ItemCategory> = { ...updates };
    if (normalizedUpdates.name !== undefined) {
      normalizedUpdates.name = normalizeSingleSpaceText(normalizedUpdates.name);
    }
    if (normalizedUpdates.description !== undefined) {
      normalizedUpdates.description = normalizeSingleSpaceText(normalizedUpdates.description) || undefined;
    }
    const updated = { ...old, ...normalizedUpdates, updated_at: new Date().toISOString() };
    data.categories[idx] = updated;
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'item_categories', action: 'UPDATE', payload: normalizedUpdates, matchField: 'id', matchValue: id, tenant_id: old.tenant_id });

    const diffs: string[] = [];
    if (normalizedUpdates.name !== undefined && normalizedUpdates.name !== old.name) diffs.push(`Nome de "${old.name}" para "${normalizedUpdates.name}"`);
    if (updates.inspection_type !== undefined && updates.inspection_type !== old.inspection_type) diffs.push(`Tipo de inspeção de "${old.inspection_type}" para "${updates.inspection_type}"`);
    if (updates.identifier_label !== undefined && updates.identifier_label !== old.identifier_label) diffs.push(`Rótulo do identificador de "${old.identifier_label}" para "${updates.identifier_label}"`);
    if (updates.checklist_visibility !== undefined && updates.checklist_visibility !== (old.checklist_visibility || 'BOTH')) {
      diffs.push(`Visibilidade do checklist: ${updates.checklist_visibility === 'WORKBENCH_ONLY' ? 'Somente na Bancada' : 'Balcão e Bancada'}`);
    }
    if (updates.input_weight_visibility !== undefined && updates.input_weight_visibility !== (old.input_weight_visibility || 'BOTH')) {
      diffs.push(`Visibilidade do peso de entrada: ${updates.input_weight_visibility === 'WORKBENCH_ONLY' ? 'Somente na Bancada' : 'Balcão e Bancada'}`);
    }
    if (updates.technical_verdicts) diffs.push(`Pareceres técnicos atualizados (${updates.technical_verdicts.length} opções)`);
    if (updates.custom_fields) diffs.push(`Campos personalizados atualizados (${updates.custom_fields.length} campos)`);

    this.logAudit({
      tenant_id: old.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'ALTERACAO_CATEGORIA',
      resource: 'categories',
      resource_id: id,
      details: diffs.length > 0
        ? `Alterada categoria "${old.name}": ${diffs.join('; ')}`
        : `Atualizada categoria "${old.name}"`
    });

    return updated;
  }

  static deleteCategory(id: string, performedByName?: string): boolean {
    const data = this.getStoreData();
    if (!Array.isArray(data.categories)) data.categories = [...INITIAL_CATEGORIES];
    const old = data.categories.find((c: ItemCategory) => c.id === id);
    data.categories = data.categories.filter((c: ItemCategory) => c.id !== id);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'item_categories', action: 'DELETE', payload: null, matchField: 'id', matchValue: id, tenant_id: old?.tenant_id });

    if (old) {
      this.logAudit({
        tenant_id: old.tenant_id,
        user_name: performedByName || 'Administrador',
        action: 'EXCLUSAO_CATEGORIA',
        resource: 'categories',
        resource_id: id,
        details: `Excluída categoria de equipamento "${old.name}"`
      });
    }

    return true;
  }

  static getBrands(tenantId?: string): Brand[] {
    const data = this.getStoreData();
    const brands: Brand[] = data.brands || INITIAL_BRANDS;
    return brands.filter(b => !b.tenant_id || !tenantId || b.tenant_id === tenantId);
  }

  static addBrand(brand: Omit<Brand, 'id' | 'created_at' | 'updated_at'>, performedByName?: string): Brand {
    const data = this.getStoreData();
    const normalizedName = normalizeSingleSpaceText(brand.name);
    const newBrand: Brand = {
      ...brand,
      name: normalizedName,
      id: generateUUID(),
      slug: brand.slug || normalizedName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''),
      is_active: brand.is_active !== false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    if (!Array.isArray(data.brands)) data.brands = [...INITIAL_BRANDS];
    data.brands.push(newBrand);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({
      table: 'brands',
      action: 'INSERT',
      payload: {
        id: newBrand.id,
        tenant_id: newBrand.tenant_id || null,
        name: newBrand.name,
        slug: newBrand.slug,
        is_system: newBrand.is_system || false,
        is_active: newBrand.is_active !== false
      },
      tenant_id: newBrand.tenant_id
    });

    this.logAudit({
      tenant_id: newBrand.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'CADASTRO_MARCA',
      resource: 'brands',
      resource_id: newBrand.id,
      details: `Cadastrada marca "${newBrand.name}"`
    });

    return newBrand;
  }

  static updateBrand(id: string, updates: Partial<Brand>, performedByName?: string): Brand {
    const data = this.getStoreData();
    if (!Array.isArray(data.brands)) data.brands = [...INITIAL_BRANDS];
    const idx = data.brands.findIndex((b: Brand) => b.id === id);
    if (idx === -1) throw new Error('Marca não encontrada');
    const old = data.brands[idx];
    const normalizedUpdates: Partial<Brand> = { ...updates };
    if (normalizedUpdates.name !== undefined) {
      normalizedUpdates.name = normalizeSingleSpaceText(normalizedUpdates.name);
    }
    const updated = { ...old, ...normalizedUpdates, updated_at: new Date().toISOString() };
    data.brands[idx] = updated;
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'brands', action: 'UPDATE', payload: normalizedUpdates, matchField: 'id', matchValue: id, tenant_id: old.tenant_id });

    this.logAudit({
      tenant_id: old.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'ALTERACAO_MARCA',
      resource: 'brands',
      resource_id: id,
      details: `Alterada marca "${old.name}" para "${updated.name}"`
    });

    return updated;
  }

  static deleteBrand(id: string, performedByName?: string): boolean {
    const data = this.getStoreData();
    if (!Array.isArray(data.brands)) data.brands = [...INITIAL_BRANDS];
    const old = data.brands.find((b: Brand) => b.id === id);
    data.brands = data.brands.filter((b: Brand) => b.id !== id);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'brands', action: 'DELETE', payload: null, matchField: 'id', matchValue: id, tenant_id: old?.tenant_id });

    if (old) {
      this.logAudit({
        tenant_id: old.tenant_id,
        user_name: performedByName || 'Administrador',
        action: 'EXCLUSAO_MARCA',
        resource: 'brands',
        resource_id: id,
        details: `Excluída marca "${old.name}"`
      });
    }

    return true;
  }

  static getServicePriceForModel(serviceId: string, modelId?: string): number {
    const data = this.getStoreData();
    const services = data.services || INITIAL_SERVICES;
    const srv = services.find((s: Service) => s.id === serviceId);
    if (!srv) return 0;
    if (srv.allow_custom_price) return 0;

    if (modelId) {
      const models = data.models || INITIAL_MODELS;
      const model = models.find((m: ItemModel) => m.id === modelId);
      if (model?.service_prices && model.service_prices[serviceId] !== undefined) {
        return Number(model.service_prices[serviceId]);
      }
    }
    return Number(srv.default_price || 0);
  }

  static getNextSku(tenantId: string): string {
    const settings = this.getSettings(tenantId);
    const mode = settings.sku_mode || 'MANUAL';
    if (mode !== 'AUTO_INCREMENT') return '';

    const prefix = settings.sku_prefix !== undefined ? settings.sku_prefix : 'MOD-';
    const digits = settings.sku_digits || 4;
    const startNum = settings.sku_start_number || 1;

    const data = this.getStoreData();
    const models = (data.models || INITIAL_MODELS).filter((m: ItemModel) => !m.tenant_id || m.tenant_id === tenantId);
    
    let maxSeq = startNum - 1;
    models.forEach((m: ItemModel) => {
      if (m.internal_code) {
        if (prefix && m.internal_code.startsWith(prefix)) {
          const numPart = m.internal_code.substring(prefix.length).replace(/\D/g, '');
          const val = parseInt(numPart, 10);
          if (!isNaN(val) && val > maxSeq) {
            maxSeq = val;
          }
        } else if (!prefix && /^\d+$/.test(m.internal_code)) {
          const val = parseInt(m.internal_code, 10);
          if (!isNaN(val) && val > maxSeq) {
            maxSeq = val;
          }
        }
      }
    });

    const nextSeq = Math.max(maxSeq + 1, settings.sku_current_number || startNum);
    const padded = String(nextSeq).padStart(digits, '0');
    return `${prefix}${padded}`;
  }

  static getModels(tenantId: string): ItemModel[] {
    const data = this.getStoreData();
    return (data.models || INITIAL_MODELS).filter((m: ItemModel) => m.tenant_id === tenantId || !m.tenant_id);
  }

  static addModel(model: Omit<ItemModel, 'id' | 'created_at' | 'updated_at'>, performedByName?: string): ItemModel {
    const data = this.getStoreData();
    const assignedCode = model.internal_code?.trim() || this.getNextSku(model.tenant_id) || undefined;
    const normalizedName = normalizeSingleSpaceText(model.name);
    const normalizedDesc =
      model.description !== undefined ? normalizeSingleSpaceText(model.description) || undefined : undefined;
    const mergedAttributes = {
      ...(model.attributes || {}),
      ...(model.custom_attributes || {})
    };
    const newModel: ItemModel = {
      ...model,
      name: normalizedName,
      description: normalizedDesc,
      attributes: mergedAttributes,
      custom_attributes: mergedAttributes,
      internal_code: assignedCode,
      id: generateUUID(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    if (!Array.isArray(data.models)) data.models = [];
    data.models.push(newModel);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({
      table: 'item_models',
      action: 'INSERT',
      payload: this.sanitizeItemModelDbPayload({
        id: newModel.id,
        tenant_id: newModel.tenant_id,
        category_id: newModel.category_id,
        brand_id: newModel.brand_id || null,
        brand_name: newModel.brand_name || null,
        name: newModel.name,
        internal_code: newModel.internal_code || null,
        description: newModel.description || null,
        technical_notes: newModel.technical_notes || null,
        attributes: mergedAttributes,
        barcode: newModel.barcode,
        service_prices: newModel.service_prices || {},
        empty_weight_grams: newModel.empty_weight_grams ?? null,
        full_weight_grams: newModel.full_weight_grams ?? null,
        is_active: newModel.is_active !== false
      }),
      tenant_id: newModel.tenant_id
    });

    const cat = (data.categories || INITIAL_CATEGORIES).find((c: ItemCategory) => c.id === model.category_id);
    this.logAudit({
      tenant_id: newModel.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'CADASTRO_MODELO',
      resource: 'models',
      resource_id: newModel.id,
      details: `Cadastrado modelo "${newModel.name}" (Cód: ${newModel.internal_code || 'N/A'}, Categoria: ${cat?.name || 'Geral'}${newModel.brand_name ? `, Marca: ${newModel.brand_name}` : ''})`
    });

    return newModel;
  }

  static updateModel(id: string, updates: Partial<ItemModel>, performedByName?: string): ItemModel {
    const data = this.getStoreData();
    const idx = data.models.findIndex((m: ItemModel) => m.id === id);
    if (idx === -1) throw new Error('Modelo não encontrado');
    const old = data.models[idx];
    const nowIso = new Date().toISOString();
    const normalizedUpdates: Partial<ItemModel> = { ...updates };
    if (normalizedUpdates.name !== undefined) {
      normalizedUpdates.name = normalizeSingleSpaceText(normalizedUpdates.name);
    }
    if (normalizedUpdates.description !== undefined) {
      normalizedUpdates.description = normalizeSingleSpaceText(normalizedUpdates.description) || undefined;
    }
    const hasAttrChanges = 'attributes' in normalizedUpdates || 'custom_attributes' in normalizedUpdates || 'barcode' in normalizedUpdates;
    const mergedAttributes: Record<string, any> = hasAttrChanges
      ? {
          ...(old.attributes || {}),
          ...(old.custom_attributes || {}),
          ...(normalizedUpdates.attributes || {}),
          ...(normalizedUpdates.custom_attributes || {})
        }
      : { ...(old.attributes || {}) };
    if ('barcode' in normalizedUpdates) {
      const cleanBarcode = typeof normalizedUpdates.barcode === 'string' ? normalizedUpdates.barcode.trim() : normalizedUpdates.barcode;
      if (cleanBarcode) {
        mergedAttributes.barcode = cleanBarcode;
      } else {
        delete mergedAttributes.barcode;
      }
    }

    const updated: ItemModel = {
      ...old,
      ...normalizedUpdates,
      ...(hasAttrChanges ? { attributes: mergedAttributes, custom_attributes: mergedAttributes } : {}),
      updated_at: nowIso
    };
    data.models[idx] = updated;
    this.saveStoreData(data);

    const dbPayload = this.sanitizeItemModelDbPayload({
      ...normalizedUpdates,
      ...(hasAttrChanges ? { attributes: mergedAttributes } : {}),
      updated_at: nowIso
    });
    this.enqueueOrExecuteMutation({ table: 'item_models', action: 'UPDATE', payload: dbPayload, matchField: 'id', matchValue: id, tenant_id: old.tenant_id });

    const diffs: string[] = [];
    if (normalizedUpdates.name !== undefined && normalizedUpdates.name !== old.name) diffs.push(`Nome de "${old.name}" para "${normalizedUpdates.name}"`);
    if (normalizedUpdates.internal_code !== undefined && normalizedUpdates.internal_code !== old.internal_code) diffs.push(`Código de "${old.internal_code || '(vazio)'}" para "${normalizedUpdates.internal_code || '(vazio)'}"`);
    if (normalizedUpdates.brand_name !== undefined && normalizedUpdates.brand_name !== old.brand_name) diffs.push(`Marca de "${old.brand_name || '(vazio)'}" para "${normalizedUpdates.brand_name || '(vazio)'}"`);
    if (normalizedUpdates.description !== undefined && normalizedUpdates.description !== old.description) diffs.push(`Descrição atualizada`);
    if (updates.empty_weight_grams !== undefined && updates.empty_weight_grams !== old.empty_weight_grams) diffs.push(`Peso vazio de ${old.empty_weight_grams ?? '--'}g para ${updates.empty_weight_grams}g`);
    if (updates.full_weight_grams !== undefined && updates.full_weight_grams !== old.full_weight_grams) diffs.push(`Peso cheio de ${old.full_weight_grams ?? '--'}g para ${updates.full_weight_grams}g`);
    if (updates.service_prices) {
      diffs.push(`Tabela de preços de serviços atualizada (${Object.keys(updates.service_prices).length} preços vinculados)`);
    }

    this.logAudit({
      tenant_id: old.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'ALTERACAO_MODELO',
      resource: 'models',
      resource_id: id,
      details: diffs.length > 0
        ? `Alterado modelo "${old.name}": ${diffs.join('; ')}`
        : `Atualizado modelo "${old.name}"`
    });

    return updated;
  }

  static deleteModel(id: string, performedByName?: string): boolean {
    const data = this.getStoreData();
    const old = (data.models || []).find((m: ItemModel) => m.id === id);
    data.models = data.models.filter((m: ItemModel) => m.id !== id);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'item_models', action: 'DELETE', payload: null, matchField: 'id', matchValue: id, tenant_id: old?.tenant_id });

    if (old) {
      this.logAudit({
        tenant_id: old.tenant_id,
        user_name: performedByName || 'Administrador',
        action: 'EXCLUSAO_MODELO',
        resource: 'models',
        resource_id: id,
        details: `Excluído modelo "${old.name}" (Cód: ${old.internal_code || 'N/A'})`
      });
    }

    return true;
  }

  static getServices(tenantId: string): Service[] {
    const data = this.getStoreData();
    return (data.services || INITIAL_SERVICES).filter((s: Service) => s.tenant_id === tenantId || !s.tenant_id);
  }

  static addService(service: Omit<Service, 'id' | 'created_at' | 'updated_at'>, performedByName?: string): Service {
    const data = this.getStoreData();
    const normalizedName = normalizeSingleSpaceText(service.name);
    const normalizedDesc =
      service.description !== undefined ? normalizeSingleSpaceText(service.description) || undefined : undefined;
    const allowCustomPrice = Boolean(service.allow_custom_price);
    const allowCourtesy = allowCustomPrice ? false : Boolean(service.allow_courtesy);
    const defaultPrice = allowCustomPrice ? 0 : (Number(service.default_price) || 0);

    const newService: Service = {
      ...service,
      name: normalizedName,
      description: normalizedDesc,
      default_price: defaultPrice,
      allow_courtesy: allowCourtesy,
      allow_custom_price: allowCustomPrice,
      id: generateUUID(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    if (!Array.isArray(data.services)) data.services = [];
    data.services.push(newService);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({
      table: 'services',
      action: 'INSERT',
      payload: {
        id: newService.id,
        tenant_id: newService.tenant_id,
        name: newService.name,
        code: newService.code,
        description: newService.description || null,
        default_price: newService.default_price || 0,
        allow_courtesy: Boolean(newService.allow_courtesy),
        allow_custom_price: Boolean(newService.allow_custom_price),
        estimated_time_minutes: newService.estimated_time_minutes || 60,
        category_ids: newService.category_ids || [],
        is_active: newService.is_active !== false
      },
      tenant_id: newService.tenant_id
    });

    const modeSummary = newService.allow_custom_price
      ? 'Valor ajustável na OS'
      : newService.allow_courtesy
        ? 'Cortesia permitida'
        : 'Preço fixo padrão';

    this.logAudit({
      tenant_id: newService.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'CADASTRO_SERVICO',
      resource: 'services',
      resource_id: newService.id,
      details: `Cadastrado serviço "${newService.name}" (Valor padrão: R$ ${(newService.default_price || 0).toFixed(2)}, Modalidade: ${modeSummary}, Código: ${newService.code})`
    });

    return newService;
  }

  static updateService(id: string, updates: Partial<Service>, performedByName?: string): Service {
    const data = this.getStoreData();
    const idx = data.services.findIndex((s: Service) => s.id === id);
    if (idx === -1) throw new Error('Serviço não encontrado');
    const old = data.services[idx];
    const normalizedUpdates: Partial<Service> = { ...updates };
    if (normalizedUpdates.name !== undefined) {
      normalizedUpdates.name = normalizeSingleSpaceText(normalizedUpdates.name);
    }
    if (normalizedUpdates.description !== undefined) {
      normalizedUpdates.description = normalizeSingleSpaceText(normalizedUpdates.description) || undefined;
    }
    // Mutual exclusivity between allow_courtesy and allow_custom_price
    if (normalizedUpdates.allow_custom_price === true) {
      normalizedUpdates.allow_courtesy = false;
      normalizedUpdates.default_price = 0;
    } else if (normalizedUpdates.allow_courtesy === true) {
      normalizedUpdates.allow_custom_price = false;
    }
    const updated = { ...old, ...normalizedUpdates, updated_at: new Date().toISOString() };
    data.services[idx] = updated;
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'services', action: 'UPDATE', payload: normalizedUpdates, matchField: 'id', matchValue: id, tenant_id: old.tenant_id });

    const diffs: string[] = [];
    if (normalizedUpdates.name !== undefined && normalizedUpdates.name !== old.name) diffs.push(`Nome de "${old.name}" para "${normalizedUpdates.name}"`);
    if (normalizedUpdates.code !== undefined && normalizedUpdates.code !== old.code) diffs.push(`Código de "${old.code}" para "${normalizedUpdates.code}"`);
    if (normalizedUpdates.default_price !== undefined && normalizedUpdates.default_price !== old.default_price) {
      diffs.push(`Preço padrão de R$ ${Number(old.default_price || 0).toFixed(2)} para R$ ${Number(normalizedUpdates.default_price || 0).toFixed(2)}`);
    }
    if (normalizedUpdates.allow_courtesy !== undefined && Boolean(normalizedUpdates.allow_courtesy) !== Boolean(old.allow_courtesy)) {
      diffs.push(`Cortesia na venda ${normalizedUpdates.allow_courtesy ? 'Habilitada' : 'Desabilitada'}`);
    }
    if (normalizedUpdates.allow_custom_price !== undefined && Boolean(normalizedUpdates.allow_custom_price) !== Boolean(old.allow_custom_price)) {
      diffs.push(`Valor ajustável na OS ${normalizedUpdates.allow_custom_price ? 'Habilitado' : 'Desabilitado'}`);
    }
    if (updates.estimated_time_minutes !== undefined && updates.estimated_time_minutes !== old.estimated_time_minutes) {
      diffs.push(`Tempo estimado de ${old.estimated_time_minutes || 0}min para ${updates.estimated_time_minutes}min`);
    }

    this.logAudit({
      tenant_id: old.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'ALTERACAO_SERVICO',
      resource: 'services',
      resource_id: id,
      details: diffs.length > 0
        ? `Alterado serviço "${old.name}": ${diffs.join('; ')}`
        : `Atualizado serviço "${old.name}"`
    });

    return updated;
  }

  static deleteService(id: string, performedByName?: string): boolean {
    const data = this.getStoreData();
    const old = (data.services || []).find((s: Service) => s.id === id);
    data.services = data.services.filter((s: Service) => s.id !== id);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'services', action: 'DELETE', payload: null, matchField: 'id', matchValue: id, tenant_id: old?.tenant_id });

    if (old) {
      this.logAudit({
        tenant_id: old.tenant_id,
        user_name: performedByName || 'Administrador',
        action: 'EXCLUSAO_SERVICO',
        resource: 'services',
        resource_id: id,
        details: `Excluído serviço "${old.name}" (Preço padrão: R$ ${(old.default_price || 0).toFixed(2)})`
      });
    }

    return true;
  }

  // --------------------------------------------------------------------------
  // WORKFLOW STATES & KANBAN COLUMNS
  // --------------------------------------------------------------------------
  static getWorkflowStates(tenantId: string): WorkflowState[] {
    const data = this.getStoreData();
    const states: WorkflowState[] = data.workflowStates || INITIAL_WORKFLOW_STATES;
    return states.filter(st => !st.tenant_id || st.tenant_id === tenantId).sort((a, b) => a.sort_order - b.sort_order);
  }

  static isItemStatusCompleted(tenantId: string, status?: string, statesOverride?: WorkflowState[]): boolean {
    const normalized = (status || '').trim().toUpperCase();
    if (!normalized) return false;
    if (['FINALIZADO', 'PRONTA', 'ENTREGUE', 'SEM_REPARO'].includes(normalized)) return true;
    const states = statesOverride ?? this.getWorkflowStates(tenantId);
    const matched = states.find((st: WorkflowState) => (st.code || '').trim().toUpperCase() === normalized);
    return Boolean(matched && (matched.stage_type === 'CONCLUIDO' || matched.is_final === true));
  }

  static isItemStatusCancelled(tenantId: string, status?: string, statesOverride?: WorkflowState[]): boolean {
    const normalized = (status || '').trim().toUpperCase();
    if (!normalized) return false;
    if (['CANCELADO', 'CANCELADA'].includes(normalized)) return true;
    const states = statesOverride ?? this.getWorkflowStates(tenantId);
    const matched = states.find((st: WorkflowState) => (st.code || '').trim().toUpperCase() === normalized);
    return Boolean(matched && matched.stage_type === 'CANCELADO');
  }

  private static isItemStatusInitial(status: string | undefined, tenantStates: WorkflowState[]): boolean {
    const normalized = (status || '').trim().toUpperCase();
    if (!normalized || normalized === 'RECEBIDO') return true;
    const matched = tenantStates.find((st: WorkflowState) => (st.code || '').trim().toUpperCase() === normalized);
    return Boolean(matched && (matched.is_initial === true || matched.stage_type === 'RECEBIDO'));
  }

  static computeOrderOperationalStatus(order: ServiceOrder, tenantStates: WorkflowState[]): OrderStatus {
    if (order.status === 'ENTREGUE' || order.status === 'CANCELADA') {
      return order.status;
    }
    const items = order.items || [];
    if (items.length === 0) {
      return order.status;
    }
    const isCompleted = (it: ServiceOrderItem) => this.isItemStatusCompleted(order.tenant_id, it.status, tenantStates);
    const isCancelled = (it: ServiceOrderItem) => this.isItemStatusCancelled(order.tenant_id, it.status, tenantStates);

    const hasAtLeastOneCompleted = items.some(isCompleted);
    const allCompletedOrCancelled = items.every(it => isCompleted(it) || isCancelled(it));

    if (hasAtLeastOneCompleted && allCompletedOrCancelled) {
      return 'PRONTA';
    }
    if (order.status === 'PRONTA') {
      return 'EM_ANDAMENTO';
    }
    if (order.status === 'ABERTA' && items.some(it => !this.isItemStatusInitial(it.status, tenantStates))) {
      return 'EM_ANDAMENTO';
    }
    return order.status;
  }

  private static resolveEffectiveTenantStates(data: any, tenantId: string): WorkflowState[] {
    const allStates: WorkflowState[] = Array.isArray(data.workflowStates) ? data.workflowStates : [...INITIAL_WORKFLOW_STATES];
    const specificStates = allStates.filter((st: WorkflowState) => st.tenant_id === tenantId);
    if (specificStates.length > 0) return specificStates;
    const globalStates = allStates.filter((st: WorkflowState) => !st.tenant_id);
    return globalStates.length > 0 ? globalStates : INITIAL_WORKFLOW_STATES;
  }

  private static reconcileOrdersForTenant(data: any, tenantId: string): ServiceOrder[] {
    const effectiveStates = this.resolveEffectiveTenantStates(data, tenantId);
    const changedOrders: ServiceOrder[] = [];
    const nowIso = new Date().toISOString();

    for (const order of (data.serviceOrders || []) as ServiceOrder[]) {
      if (order.tenant_id !== tenantId) continue;
      const nextStatus = this.computeOrderOperationalStatus(order, effectiveStates);
      if (nextStatus !== order.status) {
        order.status = nextStatus;
        order.updated_at = nowIso;
        changedOrders.push(order);
      }
    }

    return changedOrders;
  }

  static addWorkflowState(tenantId: string, state: Omit<WorkflowState, 'id'>, performedByName?: string): WorkflowState {
    const data = this.getStoreData();
    if (!Array.isArray(data.workflowStates)) data.workflowStates = [...INITIAL_WORKFLOW_STATES];
    const tenantStates = data.workflowStates.filter((s: WorkflowState) => !s.tenant_id || s.tenant_id === tenantId);
    const newState: WorkflowState = {
      ...state,
      id: generateUUID(),
      tenant_id: tenantId,
      workflow_id: state.workflow_id || 'a3000000-0000-0000-0000-000000000001',
      code: (state.code || state.name.toUpperCase().replace(/\s+/g, '_')).trim(),
      sort_order: state.sort_order || (tenantStates.length + 1)
    };
    data.workflowStates.push(newState);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({
      table: 'workflow_states',
      action: 'INSERT',
      payload: {
        id: newState.id,
        tenant_id: newState.tenant_id,
        workflow_id: newState.workflow_id,
        code: newState.code,
        name: newState.name,
        color: newState.color || 'slate',
        stage_type: newState.stage_type || 'EM_ANDAMENTO',
        sort_order: newState.sort_order,
        is_initial: newState.is_initial || false,
        is_final: newState.is_final || false,
        description: newState.description || null
      },
      tenant_id: newState.tenant_id
    });

    this.logAudit({
      tenant_id: tenantId,
      user_name: performedByName || 'Administrador',
      action: 'CRIACAO_ETAPA_KANBAN',
      resource: 'workflow_states',
      resource_id: newState.id,
      details: `Criada nova etapa no Kanban "${newState.name}" (Código: ${newState.code}, Tipo: ${newState.stage_type})`
    });

    return newState;
  }

  static updateWorkflowState(id: string, updates: Partial<WorkflowState>, performedByName?: string): WorkflowState {
    const data = this.getStoreData();
    if (!Array.isArray(data.workflowStates)) data.workflowStates = [...INITIAL_WORKFLOW_STATES];
    const idx = data.workflowStates.findIndex((st: WorkflowState) => st.id === id);
    if (idx === -1) throw new Error('Situação / Etapa não encontrada');
    const old = data.workflowStates[idx];
    const updated = { ...old, ...updates };
    data.workflowStates[idx] = updated;
    const stageCompletionChanged =
      updates.stage_type !== undefined ||
      updates.is_final !== undefined ||
      updates.code !== undefined;
    const reconciledOrders = stageCompletionChanged
      ? this.reconcileOrdersForTenant(data, old.tenant_id)
      : [];
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'workflow_states', action: 'UPDATE', payload: updates, matchField: 'id', matchValue: id, tenant_id: old.tenant_id });
    for (const ord of reconciledOrders) {
      this.enqueueOrExecuteMutation({
        table: 'service_orders',
        action: 'UPDATE',
        payload: { status: ord.status, updated_at: ord.updated_at },
        matchField: 'id',
        matchValue: ord.id,
        tenant_id: ord.tenant_id
      });
    }

    const diffs: string[] = [];
    if (updates.name !== undefined && updates.name !== old.name) diffs.push(`Nome de "${old.name}" para "${updates.name}"`);
    if (updates.code !== undefined && updates.code !== old.code) diffs.push(`Código de "${old.code}" para "${updates.code}"`);
    if (updates.color !== undefined && updates.color !== old.color) diffs.push(`Cor de "${old.color}" para "${updates.color}"`);
    if (updates.stage_type !== undefined && updates.stage_type !== old.stage_type) diffs.push(`Tipo de "${old.stage_type}" para "${updates.stage_type}"`);

    this.logAudit({
      tenant_id: old.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'ALTERACAO_ETAPA_KANBAN',
      resource: 'workflow_states',
      resource_id: id,
      details: diffs.length > 0
        ? `Alterada etapa do Kanban "${old.name}": ${diffs.join('; ')}`
        : `Atualizada etapa do Kanban "${old.name}"`
    });

    return updated;
  }

  static deleteWorkflowState(id: string, performedByName?: string): boolean {
    const data = this.getStoreData();
    if (!Array.isArray(data.workflowStates)) data.workflowStates = [...INITIAL_WORKFLOW_STATES];
    const old = data.workflowStates.find((st: WorkflowState) => st.id === id);
    data.workflowStates = data.workflowStates.filter((st: WorkflowState) => st.id !== id);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'workflow_states', action: 'DELETE', payload: null, matchField: 'id', matchValue: id, tenant_id: old?.tenant_id });

    if (old) {
      this.logAudit({
        tenant_id: old.tenant_id,
        user_name: performedByName || 'Administrador',
        action: 'EXCLUSAO_ETAPA_KANBAN',
        resource: 'workflow_states',
        resource_id: id,
        details: `Excluída etapa do Kanban "${old.name}" (Código: ${old.code})`
      });
    }

    return true;
  }

  static reorderWorkflowStates(tenantId: string, stateIds: string[], performedByName?: string): WorkflowState[] {
    const data = this.getStoreData();
    if (!Array.isArray(data.workflowStates)) data.workflowStates = [...INITIAL_WORKFLOW_STATES];
    stateIds.forEach((id, idx) => {
      const state = data.workflowStates.find((s: WorkflowState) => s.id === id);
      if (state) {
        state.sort_order = idx + 1;
        this.enqueueOrExecuteMutation({
          table: 'workflow_states',
          action: 'UPDATE',
          payload: { sort_order: idx + 1 },
          matchField: 'id',
          matchValue: id,
          tenant_id: tenantId
        });
      }
    });
    this.saveStoreData(data);

    this.logAudit({
      tenant_id: tenantId,
      user_name: performedByName || 'Administrador',
      action: 'REORDENACAO_KANBAN',
      resource: 'workflow_states',
      resource_id: tenantId,
      details: `Reordenadas as colunas do Kanban (${stateIds.length} etapas)`
    });

    return this.getWorkflowStates(tenantId);
  }

  static resetWorkflowStates(tenantId: string, performedByName?: string): WorkflowState[] {
    const data = this.getStoreData();
    data.workflowStates = [...INITIAL_WORKFLOW_STATES];
    this.saveStoreData(data);

    this.logAudit({
      tenant_id: tenantId,
      user_name: performedByName || 'Administrador',
      action: 'REORDENACAO_KANBAN',
      resource: 'workflow_states',
      resource_id: tenantId,
      details: `Restauradas as etapas padrão do Kanban`
    });

    return this.getWorkflowStates(tenantId);
  }

  static getKanbanColumns(tenantId: string): Array<{ id: string; title: string; color: any; statuses: string[] }> {
    const states = this.getWorkflowStates(tenantId);
    return states.map(st => ({
      id: st.code,
      title: st.name,
      color: st.color,
      statuses: [st.code]
    }));
  }

  // --------------------------------------------------------------------------
  // SERVICE ORDERS (ENTRIES) & ATOMIC NUMBER GENERATION
  // --------------------------------------------------------------------------
  static generateNextOrderNumber(tenantId: string): { orderNumber: string; sequence: number; year: number } {
    const data = this.getStoreData();
    const currentYear = new Date().getFullYear();
    const tenantOrders = (data.serviceOrders || []).filter((o: ServiceOrder) => o.tenant_id === tenantId && o.order_year === currentYear);
    const maxSeq = tenantOrders.reduce((max: number, o: ServiceOrder) => (o.order_sequence > max ? o.order_sequence : max), 0);
    const nextSeq = maxSeq + 1;
    const orderNumber = `${currentYear}-${String(nextSeq).padStart(6, '0')}`;
    return { orderNumber, sequence: nextSeq, year: currentYear };
  }

  static getServiceOrders(tenantId: string): ServiceOrder[] {
    const data = this.getStoreData();
    const orders: ServiceOrder[] = data.serviceOrders || INITIAL_SERVICE_ORDERS;
    const customers = data.customers || MOCK_CUSTOMERS;
    const models = data.models || INITIAL_MODELS;

    return orders
      .filter((o: ServiceOrder) => o.tenant_id === tenantId)
      .map(o => ({
        ...o,
        customer: customers.find((c: Customer) => c.id === o.customer_id) || o.customer,
        items: (o.items || []).map(it => ({
          ...it,
          model: models.find((m: ItemModel) => m.id === it.model_id) || it.model,
          customer_name: customers.find((c: Customer) => c.id === o.customer_id)?.name || o.customer?.name
        }))
      }))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }

  static getServiceOrderById(id: string): ServiceOrder | null {
    const data = this.getStoreData();
    const orders: ServiceOrder[] = data.serviceOrders || INITIAL_SERVICE_ORDERS;
    const order = orders.find((o: ServiceOrder) => o.id === id || o.order_number === id);
    if (!order) return null;
    const customers = data.customers || MOCK_CUSTOMERS;
    const models = data.models || INITIAL_MODELS;
    return {
      ...order,
      customer: customers.find((c: Customer) => c.id === order.customer_id) || order.customer,
      items: (order.items || []).map(it => ({
        ...it,
        model: models.find((m: ItemModel) => m.id === it.model_id) || it.model
      }))
    };
  }

  private static mapPublicTrackingRpcResult(rpcData: any): ServiceOrder | null {
    if (!rpcData?.order) return null;
    const orderData = rpcData.order;
    const companyData = rpcData.company || undefined;
    const assembledItems: ServiceOrderItem[] = Array.isArray(orderData.items)
      ? orderData.items.map((it: any) => ({
          ...it,
          order_number: orderData.order_number,
          quality_review: it.custom_field_values?.quality_review || it.quality_review
        }))
      : [];

    const assembledOrder: ServiceOrder = {
      ...orderData,
      items: assembledItems
    };
    if (companyData) {
      (assembledOrder as any).public_company = companyData;
    }
    return assembledOrder;
  }

  static getServiceOrderByTrackingToken(token: string): ServiceOrder | null {
    if (!token) return null;
    const cleanToken = token.trim().toLowerCase();
    const data = this.getStoreData();
    const orders: ServiceOrder[] = data.serviceOrders || INITIAL_SERVICE_ORDERS;
    // SECURITY: public tracking must match strictly by tracking_token (never order_number or id).
    const order = orders.find((o: ServiceOrder) =>
      Boolean(o.tracking_token && o.tracking_token.toLowerCase() === cleanToken)
    );
    if (!order) return null;
    return this.getServiceOrderById(order.id);
  }

  static async fetchRemoteServiceOrderByTrackingToken(token: string, preferRemote: boolean = false): Promise<ServiceOrder | null> {
    if (!token || !token.trim()) return null;
    const cleanToken = token.trim();

    // 1. Try local memory/localStorage store first unless remote refresh requested
    const local = this.getServiceOrderByTrackingToken(cleanToken);
    if (local && !preferRemote) return local;

    // 2. Fetch via strict projection RPC (get_public_order_tracking) using cryptographic 32-hex tracking_token only.
    try {
      const TRACKING_TOKEN_RE = /^[0-9a-f]{32}$/i;
      if (!TRACKING_TOKEN_RE.test(cleanToken)) return local || null;

      const { data: rpcData, error: rpcError } = await supabase.rpc('get_public_order_tracking', {
        p_token: cleanToken.toLowerCase()
      });
      if (rpcError || !rpcData || !rpcData.order) {
        return local || null;
      }

      const assembledOrder = this.mapPublicTrackingRpcResult(rpcData);
      if (!assembledOrder) {
        return local || null;
      }

      const storeData = this.getStoreData();
      const companyData = rpcData.company;
      let dirty = false;
      if (companyData && !(storeData.companies || []).some((c: Company) => c.id === companyData.id)) {
        storeData.companies = [...(storeData.companies || []), companyData];
        dirty = true;
      }
      const existingOrderIdx = (storeData.serviceOrders || []).findIndex((o: ServiceOrder) => o.id === assembledOrder.id);
      if (existingOrderIdx === -1) {
        storeData.serviceOrders = [assembledOrder, ...(storeData.serviceOrders || [])];
        dirty = true;
      }
      if (dirty) {
        this.saveStoreData(storeData, false);
      }

      return assembledOrder;
    } catch (e) {
      console.warn('Error fetching remote service order by tracking token:', e);
      return local || null;
    }
  }

  static addServiceOrder(
    orderData: {
      tenant_id: string;
      customer_id: string;
      opened_by: string;
      opened_by_name?: string;
      assigned_technician_id?: string;
      assigned_technician_name?: string;
      expected_at?: string;
      notes?: string;
      internal_notes?: string;
      discount_amount?: number;
      surcharge_amount?: number;
      surcharge_label?: string;
      initial_payment?: {
        amount: number;
        payment_method: PaymentMethod;
      };
      items: Array<{
        model_id: string;
        variant_id?: string;
        internal_identifier: string;
        reported_issue?: string;
        reception_notes?: string;
        accessories?: string;
        checklist?: Array<{ item: string; checked: boolean }>;
        custom_field_values?: Record<string, any>;
        assigned_technician_id?: string;
        assigned_technician_name?: string;
        services: Array<{
          service_id: string;
          quantity?: number;
          unit_price: number;
          discount_amount?: number;
          is_courtesy?: boolean;
          field_data?: Record<string, any>;
        }>;
      }>;
    },
    performedByName?: string
  ): ServiceOrder {
    const data = this.getStoreData();
    if (!Array.isArray(data.serviceOrders)) data.serviceOrders = [];

    if (orderData.initial_payment && orderData.initial_payment.amount > 0) {
      this.assertCashRegisterAllowsPayment(orderData.tenant_id, orderData.opened_by);
    }

    const { orderNumber, sequence, year } = this.generateNextOrderNumber(orderData.tenant_id);
    const orderId = generateUUID();
    const trackingToken = generateTrackingToken();

    let subtotal = 0;
    const orderItems: ServiceOrderItem[] = orderData.items.map((itInput, idx) => {
      const itemId = generateUUID();
      let itemSubtotal = 0;

      const itemServices: ServiceOrderItemService[] = (itInput.services || []).map(srvInput => {
        const srvObj = (data.services || INITIAL_SERVICES).find((s: Service) => s.id === srvInput.service_id);
        const qty = srvInput.quantity || 1;
        const isCourtesy = Boolean(srvInput.is_courtesy);
        const grossAmount = srvInput.unit_price * qty;
        const discountAmt = isCourtesy ? grossAmount : (srvInput.discount_amount || 0);
        const total = Math.max(0, grossAmount - discountAmt);
        itemSubtotal += total;

        return {
          id: generateUUID(),
          tenant_id: orderData.tenant_id,
          service_order_item_id: itemId,
          service_id: srvInput.service_id,
          service_name: srvObj?.name || 'Serviço',
          quantity: qty,
          unit_price: srvInput.unit_price,
          discount_amount: discountAmt,
          surcharge_amount: 0,
          total_amount: total,
          is_courtesy: isCourtesy,
          status: 'PENDENTE',
          field_data: {
            ...(srvInput.field_data || {}),
            ...(isCourtesy ? { is_courtesy: true } : {})
          },
          created_at: new Date().toISOString()
        };
      });

      subtotal += itemSubtotal;
      const modelObj = (data.models || INITIAL_MODELS).find((m: ItemModel) => m.id === itInput.model_id);

      const assignedTechId = itInput.assigned_technician_id || orderData.assigned_technician_id;
      const assignedTechName = itInput.assigned_technician_name || orderData.assigned_technician_name;

      return {
        id: itemId,
        tenant_id: orderData.tenant_id,
        service_order_id: orderId,
        model_id: itInput.model_id,
        variant_id: itInput.variant_id,
        item_index: idx + 1,
        internal_identifier: itInput.internal_identifier || 'S/N',
        reported_issue: itInput.reported_issue,
        reception_notes: itInput.reception_notes,
        accessories: itInput.accessories,
        checklist: itInput.checklist || [],
        custom_field_values: itInput.custom_field_values || {},
        current_state_id: 'st-rec-recebido',
        status: 'RECEBIDO',
        assigned_technician_id: assignedTechId,
        assigned_technician_name: assignedTechName,
        subtotal_amount: itemSubtotal,
        discount_amount: 0,
        total_amount: itemSubtotal,
        received_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        model: modelObj,
        services: itemServices,
        order_number: orderNumber
      };
    });

    const discount = Math.max(0, Number(orderData.discount_amount) || 0);
    const surcharge = Math.max(0, Number(orderData.surcharge_amount) || 0);
    const total = Math.max(0, subtotal - discount + surcharge);
    const surchargeNote =
      surcharge > 0 && orderData.surcharge_label?.trim()
        ? `Acréscimo (${orderData.surcharge_label.trim()}): +R$ ${surcharge.toFixed(2).replace('.', ',')}`
        : '';
    const effectiveNotes = [orderData.notes?.trim(), surchargeNote].filter(Boolean).join(' | ') || undefined;
    const paid = orderData.initial_payment ? Math.min(total, orderData.initial_payment.amount) : 0;
    const remaining = Math.max(0, total - paid);
    const financialStatus: FinancialStatus = paid >= total && total > 0 ? 'PAGO' : paid > 0 ? 'PAGO_PARCIAL' : 'PENDENTE';

    const customerObj = (data.customers || MOCK_CUSTOMERS).find((c: Customer) => c.id === orderData.customer_id);

    const newOrder: ServiceOrder = {
      id: orderId,
      tenant_id: orderData.tenant_id,
      order_number: orderNumber,
      order_sequence: sequence,
      order_year: year,
      customer_id: orderData.customer_id,
      opened_by: orderData.opened_by,
      opened_by_name: orderData.opened_by_name || performedByName || 'Atendente',
      assigned_technician_id: orderData.assigned_technician_id,
      assigned_technician_name: orderData.assigned_technician_name,
      opened_at: new Date().toISOString(),
      expected_at: orderData.expected_at,
      status: 'ABERTA',
      financial_status: financialStatus,
      subtotal_amount: subtotal,
      discount_amount: discount,
      surcharge_amount: surcharge,
      total_amount: total,
      paid_amount: paid,
      remaining_amount: remaining,
      tracking_token: trackingToken,
      notes: effectiveNotes,
      internal_notes: orderData.internal_notes,
      items: orderItems,
      customer: customerObj,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    data.serviceOrders.unshift(newOrder);

    // Initial Payment if provided
    let newPayment: Payment | null = null;
    if (orderData.initial_payment && orderData.initial_payment.amount > 0) {
      if (!Array.isArray(data.payments)) data.payments = [];
      newPayment = {
        id: generateUUID(),
        tenant_id: orderData.tenant_id,
        service_order_id: orderId,
        amount: orderData.initial_payment.amount,
        payment_method: orderData.initial_payment.payment_method,
        received_by: orderData.opened_by,
        received_by_name: orderData.opened_by_name || 'Atendente',
        paid_at: new Date().toISOString(),
        notes: 'Pagamento inicial registrado na abertura da OS',
        created_at: new Date().toISOString()
      };
      data.payments.push(newPayment);
    }

    this.saveStoreData(data);

    if (newPayment) {
      this.recordOrderPaymentToCashRegister(
        orderData.tenant_id,
        orderId,
        orderNumber,
        newPayment.amount,
        newPayment.payment_method,
        orderData.opened_by,
        orderData.opened_by_name || performedByName || 'Atendente'
      );
    }

    // Persist to Supabase Database with offline resilience
    this.enqueueOrExecuteMutation({
      table: 'service_orders',
      action: 'INSERT',
      payload: {
        id: newOrder.id,
        tenant_id: newOrder.tenant_id,
        order_number: newOrder.order_number,
        order_sequence: newOrder.order_sequence,
        order_year: newOrder.order_year,
        customer_id: newOrder.customer_id,
        opened_by: newOrder.opened_by,
        opened_at: newOrder.opened_at,
        expected_at: newOrder.expected_at || null,
        status: 'ABERTA',
        financial_status: newOrder.financial_status,
        subtotal_amount: newOrder.subtotal_amount,
        discount_amount: newOrder.discount_amount,
        surcharge_amount: newOrder.surcharge_amount,
        total_amount: newOrder.total_amount,
        paid_amount: newOrder.paid_amount,
        tracking_token: newOrder.tracking_token,
        notes: newOrder.notes || null,
        internal_notes: newOrder.internal_notes || null
      },
      tenant_id: newOrder.tenant_id
    });

    // Persist items & services
    for (const item of orderItems) {
      const validStateId = isValidUUID(item.current_state_id) && !item.current_state_id?.startsWith('a4000000') ? item.current_state_id : null;
      this.enqueueOrExecuteMutation({
        table: 'service_order_items',
        action: 'INSERT',
        payload: {
          id: item.id,
          tenant_id: item.tenant_id,
          service_order_id: item.service_order_id,
          model_id: item.model_id,
          variant_id: isValidUUID(item.variant_id) ? item.variant_id : null,
          item_index: item.item_index,
          internal_identifier: item.internal_identifier,
          reported_issue: item.reported_issue || null,
          reception_notes: item.reception_notes || null,
          accessories: item.accessories || null,
          checklist: item.checklist || [],
          custom_field_values: item.custom_field_values || {},
          current_state_id: validStateId,
          status: item.status,
          assigned_technician_id: isValidUUID(item.assigned_technician_id) ? item.assigned_technician_id : null,
          assigned_technician_name: item.assigned_technician_name || null,
          subtotal_amount: item.subtotal_amount,
          discount_amount: item.discount_amount,
          total_amount: item.total_amount,
          received_at: item.received_at
        },
        tenant_id: item.tenant_id
      });

      for (const srv of (item.services || [])) {
        this.enqueueOrExecuteMutation({
          table: 'service_order_item_services',
          action: 'INSERT',
          payload: {
            id: srv.id,
            tenant_id: srv.tenant_id,
            service_order_item_id: srv.service_order_item_id,
            service_id: srv.service_id,
            service_name: srv.service_name || null,
            technician_id: isValidUUID(srv.technician_id) ? srv.technician_id : null,
            quantity: srv.quantity,
            unit_price: srv.unit_price,
            discount_amount: srv.discount_amount,
            surcharge_amount: srv.surcharge_amount,
            total_amount: srv.total_amount,
            is_courtesy: Boolean(srv.is_courtesy),
            status: srv.status,
            field_data: srv.field_data || {}
          },
          tenant_id: srv.tenant_id
        });
      }
    }

    if (newPayment) {
      this.enqueueOrExecuteMutation({
        table: 'payments',
        action: 'INSERT',
        payload: {
          id: newPayment.id,
          tenant_id: newPayment.tenant_id,
          service_order_id: newPayment.service_order_id,
          amount: newPayment.amount,
          payment_method: newPayment.payment_method,
          received_by: newPayment.received_by,
          paid_at: newPayment.paid_at,
          notes: newPayment.notes
        },
        tenant_id: newPayment.tenant_id
      });
    }

    this.logAudit({
      tenant_id: orderData.tenant_id,
      user_name: performedByName || 'Atendente',
      action: 'CRIACAO_ORDEM_SERVICO',
      resource: 'service_orders',
      resource_id: orderId,
      details: `Abertura de OS nº ${orderNumber} para ${customerObj?.name || 'Cliente'} com ${orderItems.length} item(ns)`
    });

    return newOrder;
  }

  private static recalculateOrderTotals(order: ServiceOrder, nowIso: string): void {
    for (const it of order.items || []) {
      it.subtotal_amount = (it.services || [])
        .filter((s: ServiceOrderItemService) => s.status !== 'CANCELADO')
        .reduce((sum: number, s: ServiceOrderItemService) => sum + (Number(s.total_amount) || 0), 0);
      it.total_amount = Math.max(0, it.subtotal_amount - (Number(it.discount_amount) || 0));
    }

    order.subtotal_amount = (order.items || []).reduce((sum, it) => sum + (Number(it.total_amount) || 0), 0);
    order.total_amount = Math.max(
      0,
      order.subtotal_amount - (Number(order.discount_amount) || 0) + (Number(order.surcharge_amount) || 0)
    );
    order.remaining_amount = Math.max(0, order.total_amount - (Number(order.paid_amount) || 0));
    order.financial_status =
      order.total_amount === 0
        ? 'ISENTO'
        : (order.paid_amount || 0) >= order.total_amount
          ? 'PAGO'
          : (order.paid_amount || 0) > 0
            ? 'PAGO_PARCIAL'
            : 'PENDENTE';
    order.updated_at = nowIso;
  }

  static adjustOrderItemServices(params: {
    orderId: string;
    itemId: string;
    action: 'REPLACE' | 'ADD' | 'REMOVE' | 'TOGGLE_COURTESY';
    targetItemServiceId?: string;
    newServiceId?: string;
    customUnitPrice?: number;
    isCourtesy?: boolean;
    applyWaiveVerification?: boolean;
    reason?: string;
    performedByName?: string;
    technicianId?: string;
  }): { order: ServiceOrder; overpaymentAmount: number } {
    const data = this.getStoreData();
    const orderIdx = (data.serviceOrders || []).findIndex((o: ServiceOrder) => o.id === params.orderId);
    if (orderIdx === -1) throw new Error('Ordem de Serviço não encontrada.');

    const order: ServiceOrder = data.serviceOrders[orderIdx];
    const targetItem = (order.items || []).find((it: ServiceOrderItem) => it.id === params.itemId);
    if (!targetItem) throw new Error('Item da Ordem de Serviço não encontrado.');

    if (!Array.isArray(targetItem.services)) targetItem.services = [];

    const settings = this.getSettings(order.tenant_id);
    const mode = settings.service_change_mode || 'REPLACE';
    const defaultWaive = settings.waive_verification_if_refilled ?? true;
    const actorName = params.performedByName || 'Técnico';
    const nowIso = new Date().toISOString();
    const pendingMutations: Array<Omit<OfflineMutation, 'id' | 'created_at' | 'retry_count'>> = [];

    const catalogServices = this.getServices(order.tenant_id);
    const cleanReason = params.reason?.trim() || undefined;
    let auditDetail = '';

    const applyReplaceOnService = (oldSrv: ServiceOrderItemService, newSrvDef: Service, reasonNote?: string) => {
      const oldName = oldSrv.service_name || 'Serviço';
      const unitPrice =
        params.customUnitPrice !== undefined
          ? Math.max(0, Number(params.customUnitPrice) || 0)
          : this.getServicePriceForModel(newSrvDef.id, targetItem.model_id);
      const courtesyFlag = Boolean(params.isCourtesy);
      const qty = Number(oldSrv.quantity) || 1;
      const gross = unitPrice * qty;

      if (mode === 'KEEP_CANCELLED') {
        const grossOld = (Number(oldSrv.unit_price) || 0) * qty;
        oldSrv.status = 'CANCELADO';
        oldSrv.discount_amount = grossOld;
        oldSrv.total_amount = 0;
        oldSrv.field_data = {
          ...(oldSrv.field_data || {}),
          cancelled_reason: reasonNote || 'Substituído na bancada',
          replaced_by: newSrvDef.name,
          changed_by: actorName,
          changed_at: nowIso
        };
        oldSrv.updated_at = nowIso;

        pendingMutations.push({
          table: 'service_order_item_services',
          action: 'UPDATE',
          payload: {
            status: 'CANCELADO',
            discount_amount: oldSrv.discount_amount,
            total_amount: 0,
            field_data: oldSrv.field_data,
            updated_at: nowIso
          },
          matchField: 'id',
          matchValue: oldSrv.id,
          tenant_id: order.tenant_id
        });

        const newSrv: ServiceOrderItemService = {
          id: generateUUID(),
          tenant_id: order.tenant_id,
          service_order_item_id: targetItem.id,
          service_id: newSrvDef.id,
          service_name: newSrvDef.name,
          technician_id: params.technicianId || targetItem.assigned_technician_id,
          quantity: 1,
          unit_price: unitPrice,
          discount_amount: courtesyFlag ? unitPrice : 0,
          surcharge_amount: 0,
          total_amount: courtesyFlag ? 0 : unitPrice,
          is_courtesy: courtesyFlag,
          status: 'PENDENTE',
          field_data: {
            is_courtesy: courtesyFlag,
            replaced_from: oldName,
            ...(reasonNote ? { change_reason: reasonNote } : {}),
            changed_by: actorName,
            changed_at: nowIso
          },
          created_at: nowIso,
          updated_at: nowIso
        };
        targetItem.services!.push(newSrv);
        pendingMutations.push({
          table: 'service_order_item_services',
          action: 'INSERT',
          payload: newSrv,
          tenant_id: order.tenant_id
        });
      } else {
        oldSrv.service_id = newSrvDef.id;
        oldSrv.service_name = newSrvDef.name;
        if (params.technicianId) oldSrv.technician_id = params.technicianId;
        oldSrv.unit_price = unitPrice;
        oldSrv.discount_amount = courtesyFlag ? gross : 0;
        oldSrv.surcharge_amount = 0;
        oldSrv.total_amount = courtesyFlag ? 0 : gross;
        oldSrv.is_courtesy = courtesyFlag;
        if (oldSrv.status === 'CANCELADO') oldSrv.status = 'PENDENTE';
        oldSrv.field_data = {
          ...(oldSrv.field_data || {}),
          is_courtesy: courtesyFlag,
          replaced_from: oldName,
          ...(reasonNote ? { change_reason: reasonNote } : {}),
          changed_by: actorName,
          changed_at: nowIso
        };
        oldSrv.updated_at = nowIso;

        pendingMutations.push({
          table: 'service_order_item_services',
          action: 'UPDATE',
          payload: {
            service_id: oldSrv.service_id,
            service_name: oldSrv.service_name,
            technician_id: oldSrv.technician_id || null,
            unit_price: oldSrv.unit_price,
            discount_amount: oldSrv.discount_amount,
            surcharge_amount: oldSrv.surcharge_amount,
            total_amount: oldSrv.total_amount,
            is_courtesy: oldSrv.is_courtesy,
            status: oldSrv.status,
            field_data: oldSrv.field_data,
            updated_at: nowIso
          },
          matchField: 'id',
          matchValue: oldSrv.id,
          tenant_id: order.tenant_id
        });
      }

      auditDetail = `Substituído serviço "${oldName}" por "${newSrvDef.name}" (R$ ${(courtesyFlag ? 0 : unitPrice).toFixed(2)}${courtesyFlag ? ' - Cortesia' : ''})${reasonNote ? ` — Motivo: ${reasonNote}` : ''}`;
    };

    if (params.action === 'REPLACE') {
      const oldSrv = targetItem.services.find(s => s.id === params.targetItemServiceId);
      if (!oldSrv) throw new Error('Serviço original não encontrado no item.');
      const newSrvDef = catalogServices.find(s => s.id === params.newServiceId);
      if (!newSrvDef) throw new Error('Novo serviço selecionado não encontrado.');
      applyReplaceOnService(oldSrv, newSrvDef, cleanReason);
    } else if (params.action === 'ADD') {
      const newSrvDef = catalogServices.find(s => s.id === params.newServiceId);
      if (!newSrvDef) throw new Error('Serviço selecionado não encontrado.');

      const shouldWaive = params.applyWaiveVerification ?? defaultWaive;
      const isRefill = /recarga|refill/i.test(`${newSrvDef.name} ${newSrvDef.code || ''}`);
      const activeVerification = shouldWaive && isRefill
        ? targetItem.services.find(
            s => s.status !== 'CANCELADO' && /verific|diagnost|teste/i.test(s.service_name || '')
          )
        : undefined;

      if (activeVerification) {
        applyReplaceOnService(
          activeVerification,
          newSrvDef,
          cleanReason || 'Verificação isentada/substituída pela Recarga'
        );
      } else {
        const unitPrice =
          params.customUnitPrice !== undefined
            ? Math.max(0, Number(params.customUnitPrice) || 0)
            : this.getServicePriceForModel(newSrvDef.id, targetItem.model_id);
        const courtesyFlag = Boolean(params.isCourtesy);
        const newSrv: ServiceOrderItemService = {
          id: generateUUID(),
          tenant_id: order.tenant_id,
          service_order_item_id: targetItem.id,
          service_id: newSrvDef.id,
          service_name: newSrvDef.name,
          technician_id: params.technicianId || targetItem.assigned_technician_id,
          quantity: 1,
          unit_price: unitPrice,
          discount_amount: courtesyFlag ? unitPrice : 0,
          surcharge_amount: 0,
          total_amount: courtesyFlag ? 0 : unitPrice,
          is_courtesy: courtesyFlag,
          status: 'PENDENTE',
          field_data: {
            is_courtesy: courtesyFlag,
            ...(cleanReason ? { change_reason: cleanReason } : {}),
            changed_by: actorName,
            changed_at: nowIso
          },
          created_at: nowIso,
          updated_at: nowIso
        };
        targetItem.services.push(newSrv);
        pendingMutations.push({
          table: 'service_order_item_services',
          action: 'INSERT',
          payload: newSrv,
          tenant_id: order.tenant_id
        });
        auditDetail = `Adicionado serviço "${newSrvDef.name}" (R$ ${(courtesyFlag ? 0 : unitPrice).toFixed(2)}${courtesyFlag ? ' - Cortesia' : ''})${cleanReason ? ` — Motivo: ${cleanReason}` : ''}`;
      }
    } else if (params.action === 'REMOVE') {
      const targetSrv = targetItem.services.find(s => s.id === params.targetItemServiceId);
      if (!targetSrv || targetSrv.status === 'CANCELADO') {
        throw new Error('Serviço não encontrado ou já cancelado.');
      }
      const activeCount = targetItem.services.filter(s => s.status !== 'CANCELADO').length;
      if (activeCount <= 1) {
        throw new Error('O item precisa manter pelo menos 1 serviço ativo. Use "Trocar" ou "Cortesia".');
      }
      const removedName = targetSrv.service_name || 'Serviço';

      if (mode === 'KEEP_CANCELLED') {
        const grossOld = (Number(targetSrv.unit_price) || 0) * (Number(targetSrv.quantity) || 1);
        targetSrv.status = 'CANCELADO';
        targetSrv.discount_amount = grossOld;
        targetSrv.total_amount = 0;
        targetSrv.field_data = {
          ...(targetSrv.field_data || {}),
          cancelled_reason: cleanReason || 'Removido na bancada',
          changed_by: actorName,
          changed_at: nowIso
        };
        targetSrv.updated_at = nowIso;
        pendingMutations.push({
          table: 'service_order_item_services',
          action: 'UPDATE',
          payload: {
            status: 'CANCELADO',
            discount_amount: targetSrv.discount_amount,
            total_amount: 0,
            field_data: targetSrv.field_data,
            updated_at: nowIso
          },
          matchField: 'id',
          matchValue: targetSrv.id,
          tenant_id: order.tenant_id
        });
      } else {
        targetItem.services = targetItem.services.filter(s => s.id !== targetSrv.id);
        pendingMutations.push({
          table: 'service_order_item_services',
          action: 'DELETE',
          payload: null,
          matchField: 'id',
          matchValue: targetSrv.id,
          tenant_id: order.tenant_id
        });
      }
      auditDetail = `Removido serviço "${removedName}"${cleanReason ? ` — Motivo: ${cleanReason}` : ''}`;
    } else if (params.action === 'TOGGLE_COURTESY') {
      const targetSrv = targetItem.services.find(s => s.id === params.targetItemServiceId);
      if (!targetSrv) throw new Error('Serviço não encontrado no item.');
      const nextCourtesy = params.isCourtesy !== undefined ? Boolean(params.isCourtesy) : !Boolean(targetSrv.is_courtesy);
      const qty = Number(targetSrv.quantity) || 1;
      const gross = (Number(targetSrv.unit_price) || 0) * qty;
      targetSrv.is_courtesy = nextCourtesy;
      targetSrv.discount_amount = nextCourtesy ? gross : 0;
      targetSrv.total_amount = nextCourtesy ? 0 : gross;
      targetSrv.field_data = {
        ...(targetSrv.field_data || {}),
        is_courtesy: nextCourtesy,
        ...(cleanReason ? { change_reason: cleanReason } : {}),
        changed_by: actorName,
        changed_at: nowIso
      };
      targetSrv.updated_at = nowIso;
      pendingMutations.push({
        table: 'service_order_item_services',
        action: 'UPDATE',
        payload: {
          is_courtesy: nextCourtesy,
          discount_amount: targetSrv.discount_amount,
          total_amount: targetSrv.total_amount,
          field_data: targetSrv.field_data,
          updated_at: nowIso
        },
        matchField: 'id',
        matchValue: targetSrv.id,
        tenant_id: order.tenant_id
      });
      auditDetail = `${nextCourtesy ? 'Aplicada' : 'Removida'} cortesia no serviço "${targetSrv.service_name || 'Serviço'}"`;
    }

    targetItem.updated_at = nowIso;
    this.recalculateOrderTotals(order, nowIso);
    this.saveStoreData(data);

    for (const mut of pendingMutations) {
      this.enqueueOrExecuteMutation(mut);
    }

    this.enqueueOrExecuteMutation({
      table: 'service_order_items',
      action: 'UPDATE',
      payload: {
        subtotal_amount: targetItem.subtotal_amount,
        total_amount: targetItem.total_amount,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: targetItem.id,
      tenant_id: order.tenant_id
    });

    this.enqueueOrExecuteMutation({
      table: 'service_orders',
      action: 'UPDATE',
      payload: {
        subtotal_amount: order.subtotal_amount,
        total_amount: order.total_amount,
        remaining_amount: order.remaining_amount,
        financial_status: order.financial_status,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: order.id,
      tenant_id: order.tenant_id
    });

    this.logAudit({
      tenant_id: order.tenant_id,
      user_name: actorName,
      action: 'AJUSTE_SERVICO_ITEM',
      resource: 'service_order_items',
      resource_id: targetItem.id,
      details: `OS #${order.order_number} (${targetItem.model?.name || targetItem.internal_identifier || 'Item'}): ${auditDetail}. Novo total da OS: R$ ${order.total_amount.toFixed(2)}`
    });

    const overpaymentAmount = Math.max(0, (Number(order.paid_amount) || 0) - order.total_amount);
    return { order, overpaymentAmount };
  }

  static registerOrderOverpaymentRefund(
    orderId: string,
    amount: number,
    paymentMethod: PaymentMethod,
    performedByName?: string,
    performedByUserId?: string
  ): ServiceOrder {
    const data = this.getStoreData();
    const orderIdx = (data.serviceOrders || []).findIndex((o: ServiceOrder) => o.id === orderId);
    if (orderIdx === -1) throw new Error('Ordem de Serviço não encontrada.');

    const order: ServiceOrder = data.serviceOrders[orderIdx];
    const overpayment = Math.max(0, (Number(order.paid_amount) || 0) - order.total_amount);
    const refundAmt = Math.min(Number(amount) || 0, overpayment);
    if (refundAmt <= 0) {
      throw new Error('Não há valor excedente a devolver para esta Ordem de Serviço.');
    }

    const actorId = performedByUserId || order.opened_by;
    const actorName = performedByName || 'Atendente';
    const nowIso = new Date().toISOString();

    // Registra sangria vinculada à OS no caixa conforme política da empresa (nunca no Modo Somente Operacional)
    const { mode, policy, defaultFloat, externalPaymentMode } = this.getCashRegisterConfig(order.tenant_id);
    if (!externalPaymentMode && policy !== 'OPTIONAL' && policy !== 'DISABLED') {
      let active = (data.cashRegisters || []).find((r: CashRegisterSession) =>
        r.tenant_id === order.tenant_id &&
        r.status === 'ABERTO' &&
        (mode === 'SHARED' || r.opened_by === actorId)
      );
      if (!active && policy === 'REQUIRE_OPEN') {
        throw new Error('Política da empresa exige Caixa Aberto para registrar devolução de pagamento.');
      }
      if (!active && policy === 'AUTO_OPEN') {
        const opened = this.openCashRegister(
          order.tenant_id,
          defaultFloat,
          actorId,
          actorName,
          `Abertura automática ao registrar devolução da OS #${order.order_number}`
        );
        const fresh = this.getStoreData();
        active = (fresh.cashRegisters || []).find((r: CashRegisterSession) => r.id === opened.id);
        if (active) {
          data.cashRegisters = fresh.cashRegisters;
        }
      }
      if (active) {
        const movement: CashRegisterMovement = {
          id: generateUUID(),
          tenant_id: order.tenant_id,
          register_id: active.id,
          type: 'SANGRIA',
          amount: refundAmt,
          payment_method: paymentMethod || 'DINHEIRO',
          order_id: order.id,
          order_number: order.order_number,
          description: `Devolução de diferença da OS #${order.order_number} (ajuste de serviço - ${paymentMethod || 'DINHEIRO'})`,
          performed_by: actorId,
          performed_by_name: actorName,
          created_at: nowIso
        };
        active.movements.push(movement);
        this.enqueueOrExecuteMutation({
          table: 'cash_register_movements',
          action: 'INSERT',
          payload: movement,
          tenant_id: order.tenant_id
        });
      }
    }

    order.paid_amount = Math.max(0, (Number(order.paid_amount) || 0) - refundAmt);
    this.recalculateOrderTotals(order, nowIso);
    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'service_orders',
      action: 'UPDATE',
      payload: {
        paid_amount: order.paid_amount,
        remaining_amount: order.remaining_amount,
        financial_status: order.financial_status,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: order.id,
      tenant_id: order.tenant_id
    });

    this.logAudit({
      tenant_id: order.tenant_id,
      user_name: actorName,
      action: 'DEVOLUCAO_DIFERENCA_OS',
      resource: 'service_orders',
      resource_id: order.id,
      details: `Devolução de R$ ${refundAmt.toFixed(2)} (${paymentMethod || 'DINHEIRO'}) ao cliente na OS nº ${order.order_number} após ajuste de serviço`
    });

    return order;
  }

  static toggleOrderItemServiceCourtesy(
    orderId: string,
    itemServiceId: string,
    isCourtesy: boolean,
    performedByName?: string
  ): ServiceOrder {
    const data = this.getStoreData();
    const orderIdx = (data.serviceOrders || []).findIndex((o: ServiceOrder) => o.id === orderId);
    if (orderIdx === -1) throw new Error('Ordem de Serviço não encontrada.');

    const order: ServiceOrder = data.serviceOrders[orderIdx];
    let targetItem: ServiceOrderItem | null = null;
    let targetService: ServiceOrderItemService | null = null;

    for (const item of order.items || []) {
      const srv = (item.services || []).find((s: ServiceOrderItemService) => s.id === itemServiceId);
      if (srv) {
        targetItem = item;
        targetService = srv;
        break;
      }
    }

    if (!targetItem || !targetService) {
      throw new Error('Serviço do item não encontrado na Ordem de Serviço.');
    }

    const qty = Number(targetService.quantity) || 1;
    const gross = (Number(targetService.unit_price) || 0) * qty;
    const nowIso = new Date().toISOString();

    targetService.is_courtesy = isCourtesy;
    targetService.discount_amount = isCourtesy ? gross : 0;
    targetService.total_amount = isCourtesy ? 0 : gross;
    targetService.field_data = {
      ...(targetService.field_data || {}),
      is_courtesy: isCourtesy
    };
    targetService.updated_at = nowIso;

    targetItem.updated_at = nowIso;
    this.recalculateOrderTotals(order, nowIso);

    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'service_order_item_services',
      action: 'UPDATE',
      payload: {
        is_courtesy: isCourtesy,
        discount_amount: targetService.discount_amount,
        total_amount: targetService.total_amount,
        field_data: targetService.field_data,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: targetService.id,
      tenant_id: order.tenant_id
    });

    this.enqueueOrExecuteMutation({
      table: 'service_order_items',
      action: 'UPDATE',
      payload: {
        subtotal_amount: targetItem.subtotal_amount,
        total_amount: targetItem.total_amount,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: targetItem.id,
      tenant_id: order.tenant_id
    });

    this.enqueueOrExecuteMutation({
      table: 'service_orders',
      action: 'UPDATE',
      payload: {
        subtotal_amount: order.subtotal_amount,
        total_amount: order.total_amount,
        remaining_amount: order.remaining_amount,
        financial_status: order.financial_status,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: order.id,
      tenant_id: order.tenant_id
    });

    this.logAudit({
      tenant_id: order.tenant_id,
      user_name: performedByName || 'Atendente',
      action: 'CORTESIA_SERVICO',
      resource: 'service_order_item_services',
      resource_id: targetService.id,
      details: `${isCourtesy ? 'Aplicada' : 'Removida'} cortesia no serviço "${targetService.service_name || 'Serviço'}" da OS nº ${order.order_number} (Novo total da OS: R$ ${order.total_amount.toFixed(2)})`
    });

    return order;
  }

  static updateOrderItemServicePrice(
    orderId: string,
    itemServiceId: string,
    newUnitPrice: number,
    performedByName?: string
  ): ServiceOrder {
    const data = this.getStoreData();
    const orderIdx = (data.serviceOrders || []).findIndex((o: ServiceOrder) => o.id === orderId);
    if (orderIdx === -1) throw new Error('Ordem de Serviço não encontrada.');

    const order: ServiceOrder = data.serviceOrders[orderIdx];
    if (order.status === 'ENTREGUE' || order.status === 'CANCELADA') {
      throw new Error('Não é possível ajustar o valor de um serviço em OS já entregue ou cancelada.');
    }

    let targetItem: ServiceOrderItem | null = null;
    let targetService: ServiceOrderItemService | null = null;
    for (const item of order.items || []) {
      const srv = (item.services || []).find((s: ServiceOrderItemService) => s.id === itemServiceId);
      if (srv) {
        targetItem = item;
        targetService = srv;
        break;
      }
    }

    if (!targetItem || !targetService) {
      throw new Error('Serviço do item não encontrado na Ordem de Serviço.');
    }
    if (targetService.status === 'CANCELADO') {
      throw new Error('Não é possível alterar o valor de um serviço cancelado.');
    }

    const parsed = Number(newUnitPrice);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new Error('Informe um valor válido igual ou maior que zero.');
    }

    const safePrice = Number(parsed.toFixed(2));
    const oldUnitPrice = Number(targetService.unit_price) || 0;
    const qty = Math.max(1, Number(targetService.quantity) || 1);
    const gross = Number((safePrice * qty).toFixed(2));
    const nowIso = new Date().toISOString();
    const actorName = performedByName || 'Atendente';
    const isWaived = Boolean(targetService.is_courtesy || targetService.field_data?.verdict_waived);

    targetService.unit_price = safePrice;
    if (isWaived) {
      targetService.discount_amount = gross;
      targetService.total_amount = 0;
    } else {
      const existingDiscount = Math.min(Number(targetService.discount_amount) || 0, gross);
      targetService.discount_amount = existingDiscount;
      targetService.total_amount = Math.max(
        0,
        Number((gross - existingDiscount + (Number(targetService.surcharge_amount) || 0)).toFixed(2))
      );
    }
    targetService.field_data = {
      ...(targetService.field_data || {}),
      custom_price_adjusted: true,
      custom_price_updated_at: nowIso,
      custom_price_updated_by: actorName
    };
    targetService.updated_at = nowIso;
    targetItem.updated_at = nowIso;

    this.recalculateOrderTotals(order, nowIso);
    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'service_order_item_services',
      action: 'UPDATE',
      payload: {
        unit_price: targetService.unit_price,
        discount_amount: targetService.discount_amount,
        total_amount: targetService.total_amount,
        field_data: targetService.field_data,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: targetService.id,
      tenant_id: order.tenant_id
    });

    this.enqueueOrExecuteMutation({
      table: 'service_order_items',
      action: 'UPDATE',
      payload: {
        subtotal_amount: targetItem.subtotal_amount,
        total_amount: targetItem.total_amount,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: targetItem.id,
      tenant_id: order.tenant_id
    });

    this.enqueueOrExecuteMutation({
      table: 'service_orders',
      action: 'UPDATE',
      payload: {
        subtotal_amount: order.subtotal_amount,
        total_amount: order.total_amount,
        remaining_amount: order.remaining_amount,
        financial_status: order.financial_status,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: order.id,
      tenant_id: order.tenant_id
    });

    this.logAudit({
      tenant_id: order.tenant_id,
      user_name: actorName,
      action: 'AJUSTE_VALOR_SERVICO',
      resource: 'service_order_item_services',
      resource_id: targetService.id,
      details: `Valor do serviço "${targetService.service_name || 'Serviço'}" na OS nº ${order.order_number} ajustado de R$ ${oldUnitPrice.toFixed(2)} para R$ ${safePrice.toFixed(2)} (Novo total da OS: R$ ${order.total_amount.toFixed(2)})`
    });

    return order;
  }

  static async submitCustomerQualityDecisionAsync(
    token: string,
    itemId: string,
    decision: 'APPROVED' | 'REJECTED',
    customerFeedback?: string
  ): Promise<ServiceOrder | null> {
    const cleanToken = (token || '').trim();
    const TRACKING_TOKEN_RE = /^[0-9a-f]{32}$/i;
    if (!TRACKING_TOKEN_RE.test(cleanToken)) return null;

    let isNetworkFallback = false;
    try {
      const { data: rpcData, error: rpcError } = await supabase.rpc('submit_public_quality_decision', {
        p_token: cleanToken.toLowerCase(),
        p_item_id: itemId,
        p_decision: decision,
        p_feedback: customerFeedback?.trim() || null
      });

      if (!rpcError && rpcData?.order) {
        const assembled = this.mapPublicTrackingRpcResult(rpcData);
        if (!assembled) return null;

        const data = this.getStoreData();
        const existingIdx = (data.serviceOrders || []).findIndex((o: ServiceOrder) => o.id === assembled.id);
        if (existingIdx !== -1) {
          const existing = data.serviceOrders[existingIdx];
          const updatedItem = (assembled.items || []).find((it: ServiceOrderItem) => it.id === itemId);
          if (updatedItem && Array.isArray(existing.items)) {
            const localItemIdx = existing.items.findIndex((it: ServiceOrderItem) => it.id === itemId);
            if (localItemIdx !== -1) {
              const localReview = updatedItem.custom_field_values?.quality_review || updatedItem.quality_review;
              existing.items[localItemIdx] = {
                ...existing.items[localItemIdx],
                quality_review: localReview,
                custom_field_values: {
                  ...(existing.items[localItemIdx].custom_field_values || {}),
                  quality_review: localReview
                }
              };
              this.saveStoreData(data, false);
            }
          }
        }
        return assembled;
      }

      if (rpcError) {
        if (rpcError.code) {
          throw new Error(rpcError.message || 'Não foi possível registrar sua resposta.');
        }
        isNetworkFallback = true;
      }
    } catch (err: any) {
      if (!isNetworkFallback && err instanceof Error && !/fetch|network/i.test(err.message)) {
        throw err;
      }
      isNetworkFallback = true;
    }

    if (!isNetworkFallback) return null;

    // Fallback offline-only para testes unitários locais ou ausência de conectividade
    const localOrder = this.getServiceOrderByTrackingToken(cleanToken);
    if (!localOrder) return null;
    if (localOrder.status === 'ENTREGUE' || localOrder.status === 'CANCELADA') {
      throw new Error('Esta ordem de serviço já foi encerrada e não aceita alterações.');
    }

    const data = this.getStoreData();
    const orderIdx = (data.serviceOrders || []).findIndex((o: ServiceOrder) => o.id === localOrder.id);
    if (orderIdx === -1) return null;

    const storedOrder: ServiceOrder = data.serviceOrders[orderIdx];
    const itemIdx = (storedOrder.items || []).findIndex((it: ServiceOrderItem) => it.id === itemId);
    if (itemIdx === -1) return null;

    const item = storedOrder.items![itemIdx];
    const existingReview: ItemQualityReview | undefined = item.custom_field_values?.quality_review || item.quality_review;
    if (!existingReview?.request_approval) {
      throw new Error('Aprovação de qualidade não solicitada para este item.');
    }

    const nowIso = new Date().toISOString();
    const updatedReview: ItemQualityReview = {
      ...existingReview,
      decision,
      customer_feedback: customerFeedback?.trim() || undefined,
      decided_at: nowIso,
      updated_at: nowIso
    };

    const updatedCustomFields = {
      ...(item.custom_field_values || {}),
      quality_review: updatedReview
    };

    const actionTag = decision === 'APPROVED'
      ? 'CLIENTE ACEITOU A QUALIDADE PELO SITE'
      : 'CLIENTE NÃO ACEITOU A QUALIDADE PELO SITE';
    const feedbackPart = customerFeedback?.trim() ? ` - Obs: ${customerFeedback.trim()}` : '';
    const decisionLine = `[${actionTag}${feedbackPart} em ${new Date(nowIso).toLocaleString('pt-BR')}]`;
    const prevNotes = (item.technical_notes || '')
      .split('\n')
      .filter(line => !line.startsWith('[CLIENTE ACEITOU A QUALIDADE') && !line.startsWith('[CLIENTE NÃO ACEITOU A QUALIDADE'))
      .join('\n')
      .trim();
    const updatedTechNotes = prevNotes ? `${prevNotes}\n${decisionLine}` : decisionLine;

    item.custom_field_values = updatedCustomFields;
    item.quality_review = updatedReview;
    item.technical_notes = updatedTechNotes;
    item.updated_at = nowIso;
    storedOrder.updated_at = nowIso;

    this.saveStoreData(data);

    this.logAudit({
      tenant_id: storedOrder.tenant_id,
      user_name: 'Cliente (Portal Público)',
      action: decision === 'APPROVED' ? 'ACEITE_QUALIDADE_CLIENTE' : 'RECUSA_QUALIDADE_CLIENTE',
      resource: 'service_order_items',
      resource_id: itemId,
      details: `${decision === 'APPROVED' ? 'Cliente aceitou' : 'Cliente recusou'} a qualidade da foto técnica na OS nº ${storedOrder.order_number} (Item: ${item.internal_identifier})${customerFeedback?.trim() ? ` - "${customerFeedback.trim()}"` : ''}`
    });

    return storedOrder;
  }

  static updateOrderItemStatus(
    itemId: string,
    updates: {
      status?: string;
      current_state_id?: string;
      result_code?: string;
      result_description?: string;
      technical_notes?: string;
      assigned_technician_id?: string;
      assigned_technician_name?: string;
      custom_field_values?: Record<string, any>;
      checklist?: Array<{ item: string; checked: boolean }>;
      services_field_data?: Record<string, any>;
    },
    performedByName?: string
  ): ServiceOrderItem {
    const data = this.getStoreData();
    let targetItem: ServiceOrderItem | null = null;
    let parentOrder: ServiceOrder | null = null;

    let techName = updates.assigned_technician_name;
    if (updates.assigned_technician_id && !techName) {
      const techProfile = (data.profiles || []).find((p: Profile) => p.id === updates.assigned_technician_id);
      techName = techProfile?.full_name;
    }

    const nowIso = new Date().toISOString();
    const actorName = performedByName || techName || 'Técnico';
    const serviceMutations: Array<Omit<OfflineMutation, 'id' | 'created_at' | 'retry_count'>> = [];
    let waivedAmount = 0;
    let restoredAmount = 0;
    let verdictWaiveLabel = '';

    for (const order of (data.serviceOrders || [])) {
      const itIdx = (order.items || []).findIndex((it: ServiceOrderItem) => it.id === itemId);
      if (itIdx !== -1) {
        parentOrder = order;
        const currentItem = order.items[itIdx];
        const mergedCustomFields = { ...currentItem.custom_field_values, ...(updates.custom_field_values || {}) };
        const updatedItem: ServiceOrderItem = {
          ...currentItem,
          ...updates,
          assigned_technician_name:
            updates.assigned_technician_id === ''
              ? undefined
              : techName !== undefined
                ? techName
                : currentItem.assigned_technician_name,
          custom_field_values: mergedCustomFields,
          quality_review: mergedCustomFields?.quality_review || currentItem.quality_review,
          updated_at: nowIso
        };

        // Aplicar ou restaurar isenção de cobrança conforme configuração do Parecer Técnico escolhido
        if (updates.result_code !== undefined) {
          const itemCategory = (data.categories || []).find(
            (c: ItemCategory) => c.id === updatedItem.category_id || c.id === updatedItem.model?.category_id
          );
          const shouldWaive = shouldWaiveChargeForVerdict(itemCategory?.technical_verdicts, updates.result_code);

          if (Array.isArray(updatedItem.services) && updatedItem.services.length > 0) {
            if (shouldWaive) {
              verdictWaiveLabel = updates.result_code;
              for (const srv of updatedItem.services) {
                if (srv.status === 'CANCELADO') continue;
                const alreadyCourtesy = Boolean(srv.is_courtesy || srv.field_data?.is_courtesy);
                if (!alreadyCourtesy) {
                  const gross = (Number(srv.unit_price) || 0) * (Number(srv.quantity) || 1);
                  srv.is_courtesy = true;
                  srv.discount_amount = gross;
                  srv.total_amount = 0;
                  srv.updated_at = nowIso;
                  srv.field_data = {
                    ...(srv.field_data || {}),
                    is_courtesy: true,
                    waived_by_verdict: updates.result_code,
                    waived_by_verdict_at: nowIso,
                    waived_by_verdict_user: actorName
                  };
                  waivedAmount += gross;
                  serviceMutations.push({
                    table: 'service_order_item_services',
                    action: 'UPDATE',
                    payload: {
                      is_courtesy: true,
                      discount_amount: srv.discount_amount,
                      total_amount: 0,
                      field_data: srv.field_data,
                      updated_at: nowIso
                    },
                    matchField: 'id',
                    matchValue: srv.id,
                    tenant_id: updatedItem.tenant_id
                  });
                } else if (srv.field_data?.waived_by_verdict) {
                  srv.field_data = {
                    ...srv.field_data,
                    waived_by_verdict: updates.result_code
                  };
                  srv.updated_at = nowIso;
                  serviceMutations.push({
                    table: 'service_order_item_services',
                    action: 'UPDATE',
                    payload: {
                      field_data: srv.field_data,
                      updated_at: nowIso
                    },
                    matchField: 'id',
                    matchValue: srv.id,
                    tenant_id: updatedItem.tenant_id
                  });
                }
              }
            } else {
              for (const srv of updatedItem.services) {
                if (srv.status === 'CANCELADO') continue;
                if (srv.field_data?.waived_by_verdict) {
                  const gross = (Number(srv.unit_price) || 0) * (Number(srv.quantity) || 1);
                  srv.is_courtesy = false;
                  srv.discount_amount = 0;
                  srv.total_amount = gross;
                  srv.updated_at = nowIso;
                  srv.field_data = {
                    ...(srv.field_data || {}),
                    is_courtesy: false,
                    waived_by_verdict: null
                  };
                  restoredAmount += gross;
                  serviceMutations.push({
                    table: 'service_order_item_services',
                    action: 'UPDATE',
                    payload: {
                      is_courtesy: false,
                      discount_amount: 0,
                      total_amount: gross,
                      field_data: srv.field_data,
                      updated_at: nowIso
                    },
                    matchField: 'id',
                    matchValue: srv.id,
                    tenant_id: updatedItem.tenant_id
                  });
                }
              }
            }
          }
        }

        order.items[itIdx] = updatedItem;
        targetItem = updatedItem;

        if (waivedAmount > 0 || restoredAmount > 0) {
          this.recalculateOrderTotals(order, nowIso);
        }

        // Sincroniza técnico responsável da OS quando os itens têm técnico atribuído ou removido
        if (updates.assigned_technician_id !== undefined) {
          const firstAssignedItem = order.items.find((it: ServiceOrderItem) => Boolean(it.assigned_technician_id));
          order.assigned_technician_id = firstAssignedItem?.assigned_technician_id || undefined;
          order.assigned_technician_name = firstAssignedItem
            ? firstAssignedItem.assigned_technician_name ||
              (firstAssignedItem.assigned_technician_id
                ? (data.profiles || []).find((p: Profile) => p.id === firstAssignedItem.assigned_technician_id)?.full_name
                : undefined)
            : undefined;
        }

        break;
      }
    }

    if (!targetItem || !parentOrder) throw new Error('Item da Ordem de Serviço não encontrado.');

    // Check parent order overall status using tenant workflow stage configuration
    const effectiveStates = this.resolveEffectiveTenantStates(data, parentOrder.tenant_id);
    let completedAtDbUpdate: string | null | undefined = undefined;
    if (updates.status) {
      const nextIsCompleted = this.isItemStatusCompleted(parentOrder.tenant_id, updates.status, effectiveStates);
      const nextIsCancelled = this.isItemStatusCancelled(parentOrder.tenant_id, updates.status, effectiveStates);
      if (nextIsCompleted) {
        if (!targetItem.completed_at) {
          targetItem.completed_at = nowIso;
          completedAtDbUpdate = nowIso;
        }
      } else if (!nextIsCancelled) {
        if (targetItem.completed_at) {
          targetItem.completed_at = undefined;
          completedAtDbUpdate = null;
        }
      }
    }
    parentOrder.status = this.computeOrderOperationalStatus(parentOrder, effectiveStates);

    this.saveStoreData(data);

    for (const mut of serviceMutations) {
      this.enqueueOrExecuteMutation(mut);
    }

    // Persist to Supabase Database
    const dbItemUpdates: any = {
      updated_at: targetItem.updated_at
    };
    if (updates.status) dbItemUpdates.status = updates.status;
    if (completedAtDbUpdate !== undefined) dbItemUpdates.completed_at = completedAtDbUpdate;
    if (updates.current_state_id && isValidUUID(updates.current_state_id)) dbItemUpdates.current_state_id = updates.current_state_id;
    if (updates.result_code !== undefined) {
      dbItemUpdates.result_code = updates.result_code || null;
      if (updates.result_code && isValidUUID(updates.result_code)) {
        dbItemUpdates.result_id = updates.result_code;
      }
    }
    if (updates.result_description !== undefined) {
      dbItemUpdates.result_description = updates.result_description || null;
    }
    if (updates.technical_notes !== undefined) dbItemUpdates.technical_notes = updates.technical_notes || null;
    if (updates.assigned_technician_id !== undefined) {
      if (updates.assigned_technician_id && isValidUUID(updates.assigned_technician_id)) {
        dbItemUpdates.assigned_technician_id = updates.assigned_technician_id;
        dbItemUpdates.assigned_technician_name = techName || targetItem.assigned_technician_name || null;
      } else if (updates.assigned_technician_id === '') {
        dbItemUpdates.assigned_technician_id = null;
        dbItemUpdates.assigned_technician_name = null;
      }
    }
    if (updates.custom_field_values) dbItemUpdates.custom_field_values = targetItem.custom_field_values;
    if (updates.checklist) dbItemUpdates.checklist = updates.checklist;
    if (waivedAmount > 0 || restoredAmount > 0) {
      dbItemUpdates.subtotal_amount = targetItem.subtotal_amount;
      dbItemUpdates.total_amount = targetItem.total_amount;
    }

    this.enqueueOrExecuteMutation({
      table: 'service_order_items',
      action: 'UPDATE',
      payload: dbItemUpdates,
      matchField: 'id',
      matchValue: itemId,
      tenant_id: targetItem.tenant_id
    });

    this.enqueueOrExecuteMutation({
      table: 'service_orders',
      action: 'UPDATE',
      payload: {
        status: parentOrder.status,
        ...(updates.assigned_technician_id !== undefined
          ? {
              assigned_technician_id: isValidUUID(parentOrder.assigned_technician_id)
                ? parentOrder.assigned_technician_id
                : null,
              assigned_technician_name: parentOrder.assigned_technician_name || null
            }
          : {}),
        ...(waivedAmount > 0 || restoredAmount > 0
          ? {
              subtotal_amount: parentOrder.subtotal_amount,
              total_amount: parentOrder.total_amount,
              remaining_amount: parentOrder.remaining_amount,
              financial_status: parentOrder.financial_status
            }
          : {}),
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: parentOrder.id,
      tenant_id: targetItem.tenant_id
    });

    this.enqueueOrExecuteMutation({
      table: 'order_status_history',
      action: 'INSERT',
      payload: {
        tenant_id: targetItem.tenant_id,
        service_order_id: parentOrder.id,
        item_id: targetItem.id,
        previous_status: updates.status ? targetItem.status : null,
        new_status: updates.status || targetItem.status,
        changed_by: updates.assigned_technician_id || parentOrder.opened_by,
        notes: updates.technical_notes || null
      },
      tenant_id: targetItem.tenant_id
    });

    // Audit Log for Technical Update
    const modelName = targetItem.model?.name || targetItem.model?.description || 'Item';
    const diffs: string[] = [];
    if (updates.status) diffs.push(`Etapa: "${updates.status}"`);
    if (updates.result_code) diffs.push(`Parecer: "${updates.result_code}"`);
    if (waivedAmount > 0) {
      diffs.push(`Valor zerado automaticamente pelo parecer "${verdictWaiveLabel}": R$ ${waivedAmount.toFixed(2)} → R$ 0,00`);
    } else if (restoredAmount > 0) {
      diffs.push(`Cobrança restaurada ao alterar parecer: R$ 0,00 → R$ ${restoredAmount.toFixed(2)}`);
    }
    if (updates.result_description) diffs.push(`Detalhe: "${updates.result_description}"`);
    if (updates.custom_field_values?.input_weight_grams !== undefined || updates.custom_field_values?.output_weight_grams !== undefined) {
      const inW = updates.custom_field_values?.input_weight_grams;
      const outW = updates.custom_field_values?.output_weight_grams;
      diffs.push(`Pesagem: Entrada ${inW !== undefined ? inW + 'g' : '--'} / Saída ${outW !== undefined ? outW + 'g' : '--'}`);
    }
    if (updates.checklist) {
      const checked = updates.checklist.filter(c => c.checked).length;
      diffs.push(`Checklist: ${checked}/${updates.checklist.length} itens checados`);
    }
    if (updates.technical_notes) diffs.push(`Obs: "${updates.technical_notes}"`);

    this.logAudit({
      tenant_id: targetItem.tenant_id,
      user_name: performedByName || techName || 'Técnico',
      action: 'DIAGNOSTICO_TECNICO',
      resource: 'service_order_items',
      resource_id: targetItem.id,
      details: `OS #${parentOrder.order_number} - ${modelName} (${targetItem.internal_identifier}): ${diffs.join('; ')}`
    });

    return targetItem;
  }

  static assignOrderItemTechnician(
    itemId: string,
    technicianId: string,
    technicianName?: string,
    performedByName?: string
  ): ServiceOrderItem {
    const data = this.getStoreData();
    const techUser = (data.profiles || []).find((p: Profile) => p.id === technicianId);
    const finalTechName = technicianName || techUser?.full_name || 'Técnico';

    const updated = this.updateOrderItemStatus(
      itemId,
      {
        assigned_technician_id: technicianId,
        assigned_technician_name: finalTechName
      },
      performedByName || finalTechName
    );

    this.logAudit({
      tenant_id: updated.tenant_id,
      user_name: performedByName || finalTechName,
      action: 'ATRIBUICAO_TECNICO',
      resource: 'service_order_items',
      resource_id: itemId,
      details: `Item atribuído ao técnico ${finalTechName}`
    });

    return updated;
  }

  static deliverServiceOrder(
    orderId: string,
    deliveryData: {
      receiver_name: string;
      receiver_document?: string;
      receiver_relation?: string;
      notes?: string;
      payments?: Array<{ payment_method: PaymentMethod; amount: number }>;
      apply_discount?: number;
      apply_surcharge?: number;
      surcharge_label?: string;
      is_zero_value?: boolean;
      external_payment_confirmed?: boolean;
      nfce_number?: string;
    },
    performedByName?: string,
    performedById?: string
  ): ServiceOrder {
    const data = this.getStoreData();
    const orderIdx = (data.serviceOrders || []).findIndex((o: ServiceOrder) => o.id === orderId);
    if (orderIdx === -1) throw new Error('Ordem de Serviço não encontrada.');

    const order = data.serviceOrders[orderIdx];
    const operatorId = performedById || order.opened_by;
    const operatorName = performedByName || 'Atendente';
    const deliveredAt = new Date().toISOString();
    const cleanNfce = deliveryData.nfce_number?.trim() || undefined;
    const tenantSettings = this.getSettings(order.tenant_id);

    const addedSurcharge = Math.max(0, Number(deliveryData.apply_surcharge) || 0);
    const remainingBeforeCheckout = Math.max(
      0,
      (Number(order.total_amount) || 0) + addedSurcharge - (Number(order.paid_amount) || 0)
    );

    if (
      deliveryData.external_payment_confirmed &&
      !deliveryData.is_zero_value &&
      tenantSettings.require_nfce_on_external_delivery &&
      Number(order.total_amount || 0) > 0 &&
      !cleanNfce
    ) {
      throw new Error('Informe o número da NFC-e para concluir a baixa desta OS.');
    }

    const positivePayments = (!deliveryData.is_zero_value && Array.isArray(deliveryData.payments))
      ? deliveryData.payments.filter(p => Number(p.amount) > 0)
      : [];

    if (
      deliveryData.external_payment_confirmed &&
      !deliveryData.is_zero_value &&
      tenantSettings.external_payment_method_mode === 'REQUIRED' &&
      remainingBeforeCheckout > 0 &&
      positivePayments.length === 0
    ) {
      throw new Error('Informe a forma de pagamento para concluir a baixa desta OS.');
    }

    if (positivePayments.length > 0 && !deliveryData.external_payment_confirmed) {
      this.assertCashRegisterAllowsPayment(order.tenant_id, operatorId);
    }

    const paymentNote = deliveryData.external_payment_confirmed
      ? 'Forma de pagamento anotada na baixa externa (outro PDV)'
      : 'Pagamento recebido na entrega / checkout';

    // Register Payments
    let totalPaidInCheckout = 0;
    const checkoutPayments: Payment[] = [];
    if (positivePayments.length > 0) {
      if (!Array.isArray(data.payments)) data.payments = [];
      for (const p of positivePayments) {
        totalPaidInCheckout += p.amount;
        const payObj: Payment = {
          id: generateUUID(),
          tenant_id: order.tenant_id,
          service_order_id: orderId,
          amount: p.amount,
          payment_method: p.payment_method,
          received_by: operatorId,
          received_by_name: operatorName,
          paid_at: deliveredAt,
          notes: paymentNote,
          created_at: deliveredAt
        };
        data.payments.push(payObj);
        checkoutPayments.push(payObj);
      }
    }

    if (addedSurcharge > 0) {
      order.surcharge_amount = (Number(order.surcharge_amount) || 0) + addedSurcharge;
    }

    // Se for baixa com valor zerado (cortesia / isenção total)
    if (deliveryData.is_zero_value) {
      order.discount_amount = (Number(order.subtotal_amount) || 0) + (Number(order.surcharge_amount) || 0);
      order.total_amount = 0;
      order.paid_amount = 0;
      order.remaining_amount = 0;
      order.financial_status = 'PAGO';
    } else {
      // Apply Discount and/or Surcharge on Delivery if provided
      const addedDiscount = deliveryData.apply_discount && deliveryData.apply_discount > 0
        ? deliveryData.apply_discount
        : 0;
      if (addedDiscount > 0) {
        order.discount_amount = (Number(order.discount_amount) || 0) + addedDiscount;
      }
      if (addedDiscount > 0 || addedSurcharge > 0) {
        order.total_amount = Math.max(
          0,
          (Number(order.subtotal_amount) || 0) - (Number(order.discount_amount) || 0) + (Number(order.surcharge_amount) || 0)
        );
      }

      if (deliveryData.external_payment_confirmed) {
        order.paid_amount = Math.max(Number(order.paid_amount) || 0, Number(order.total_amount) || 0);
        order.remaining_amount = 0;
        order.financial_status = 'PAGO';
      } else {
        const totalPaidAllTime = (order.paid_amount || 0) + totalPaidInCheckout;
        order.paid_amount = totalPaidAllTime;
        order.remaining_amount = Math.max(0, order.total_amount - totalPaidAllTime);
        order.financial_status = order.paid_amount >= order.total_amount ? 'PAGO' : order.paid_amount > 0 ? 'PAGO_PARCIAL' : 'PENDENTE';
      }
    }

    order.status = 'ENTREGUE';
    order.delivered_at = deliveredAt;
    order.closed_at = deliveredAt;

    const surchargeNote = addedSurcharge > 0
      ? `[${deliveryData.surcharge_label?.trim() ? `Acréscimo (${deliveryData.surcharge_label.trim()})` : 'Valor Extra'}: +R$ ${addedSurcharge.toFixed(2).replace('.', ',')}]`
      : '';
    const effectiveDeliveryNotes = [surchargeNote, deliveryData.notes?.trim()].filter(Boolean).join(' | ') || undefined;

    // Register Delivery Object
    order.delivery_info = {
      delivered_at: deliveredAt,
      delivered_by: operatorId,
      delivered_by_name: operatorName,
      receiver_name: deliveryData.receiver_name,
      receiver_document: deliveryData.receiver_document,
      receiver_relation: deliveryData.receiver_relation || 'Próprio Cliente',
      nfce_number: cleanNfce,
      notes: effectiveDeliveryNotes
    };

    // Mark all items as ENTREGUE preserving existing technical completed_at
    const itemIdsMissingCompletedAt = Array.isArray(order.items)
      ? order.items.filter((it: ServiceOrderItem) => !it.completed_at).map((it: ServiceOrderItem) => it.id)
      : [];
    if (Array.isArray(order.items)) {
      order.items.forEach((it: ServiceOrderItem) => {
        it.status = 'ENTREGUE';
        it.completed_at = it.completed_at || deliveredAt;
      });
    }

    this.saveStoreData(data);

    // Registra movimentações no caixa após persistir a baixa no store para evitar overwrite em localStorage
    if (!deliveryData.external_payment_confirmed) {
      for (const pay of checkoutPayments) {
        this.recordOrderPaymentToCashRegister(
          order.tenant_id,
          order.id,
          order.order_number,
          pay.amount,
          pay.payment_method,
          operatorId,
          operatorName
        );
      }
    }

    // Persist delivery to Supabase Database
    this.enqueueOrExecuteMutation({
      table: 'service_orders',
      action: 'UPDATE',
      payload: {
        status: 'ENTREGUE',
        delivered_at: deliveredAt,
        closed_at: deliveredAt,
        discount_amount: order.discount_amount,
        surcharge_amount: order.surcharge_amount || 0,
        total_amount: order.total_amount,
        paid_amount: order.paid_amount,
        remaining_amount: order.remaining_amount,
        financial_status: order.financial_status,
        delivery_info: order.delivery_info,
        updated_at: deliveredAt
      },
      matchField: 'id',
      matchValue: orderId,
      tenant_id: order.tenant_id
    });

    this.enqueueOrExecuteMutation({
      table: 'service_order_items',
      action: 'UPDATE',
      payload: {
        status: 'ENTREGUE',
        updated_at: deliveredAt
      },
      matchField: 'service_order_id',
      matchValue: orderId,
      tenant_id: order.tenant_id
    });

    for (const missingItemId of itemIdsMissingCompletedAt) {
      this.enqueueOrExecuteMutation({
        table: 'service_order_items',
        action: 'UPDATE',
        payload: {
          completed_at: deliveredAt,
          updated_at: deliveredAt
        },
        matchField: 'id',
        matchValue: missingItemId,
        tenant_id: order.tenant_id
      });
    }

    for (const pay of checkoutPayments) {
      this.enqueueOrExecuteMutation({
        table: 'payments',
        action: 'INSERT',
        payload: {
          id: pay.id,
          tenant_id: pay.tenant_id,
          service_order_id: pay.service_order_id,
          amount: pay.amount,
          payment_method: pay.payment_method,
          received_by: pay.received_by,
          paid_at: pay.paid_at,
          notes: pay.notes || paymentNote
        },
        tenant_id: pay.tenant_id
      });
    }

    const paymentAuditSummary = deliveryData.external_payment_confirmed
      ? checkoutPayments.length > 0
        ? `Recebimento Outro PDV (${checkoutPayments.map(p => `${p.payment_method}: R$ ${p.amount.toFixed(2)}`).join(', ')})`
        : `Recebimento Outro PDV: R$ ${Number(order.total_amount || 0).toFixed(2)}`
      : `Valor recebido: R$ ${totalPaidInCheckout.toFixed(2)}`;

    this.logAudit({
      tenant_id: order.tenant_id,
      user_name: performedByName || 'Atendente',
      action: 'ENTREGA_ORDEM_SERVICO',
      resource: 'service_orders',
      resource_id: orderId,
      details: `Entregue OS nº ${order.order_number} para ${deliveryData.receiver_name}. ${paymentAuditSummary}${cleanNfce ? ` | NFC-e #${cleanNfce}` : ''}`
    });

    return order;
  }

  static reopenServiceOrder(
    orderId: string,
    reason: string,
    performedByName?: string,
    options?: {
      reversePayments?: boolean;
      performedById?: string;
    }
  ): ServiceOrder {
    const data = this.getStoreData();
    const orderIdx = (data.serviceOrders || []).findIndex((o: ServiceOrder) => o.id === orderId);
    if (orderIdx === -1) throw new Error('Ordem de Serviço não encontrada.');

    const nowIso = new Date().toISOString();
    const shouldReversePayments = options?.reversePayments ?? true;
    const order = data.serviceOrders[orderIdx];
    const previousPaidAmount = Number(order.paid_amount) || 0;
    const orderPayments = (data.payments || []).filter((p: Payment) => p.service_order_id === orderId);
    const hadFinancialSettlement =
      previousPaidAmount > 0 ||
      orderPayments.length > 0 ||
      order.financial_status === 'PAGO' ||
      order.financial_status === 'PAGO_PARCIAL';

    order.status = 'EM_ANDAMENTO';
    order.delivered_at = undefined;
    order.closed_at = undefined;
    order.delivery_info = undefined;

    const reversedCashMovements: CashRegisterMovement[] = [];

    if (shouldReversePayments) {
      const totalAmount = Math.max(0, Number(order.total_amount) || 0);
      order.paid_amount = 0;
      order.remaining_amount = totalAmount;
      order.financial_status = totalAmount <= 0 ? 'PAGO' : 'PENDENTE';
      order.payments = [];
      data.payments = (data.payments || []).filter((p: Payment) => p.service_order_id !== orderId);

      // Se houve recebimento em dinheiro em caixa atualmente aberto, lança sangria compensatória
      for (const reg of data.cashRegisters || []) {
        if (reg.tenant_id !== order.tenant_id || reg.status !== 'ABERTO') continue;
        const cashReceived = (reg.movements || [])
          .filter(
            (m: CashRegisterMovement) =>
              m.order_id === orderId &&
              m.type === 'VENDA_ORDEM' &&
              m.payment_method === 'DINHEIRO'
          )
          .reduce((acc: number, m: CashRegisterMovement) => acc + (Number(m.amount) || 0), 0);

        if (cashReceived > 0) {
          const reversalMovement: CashRegisterMovement = {
            id: generateUUID(),
            tenant_id: order.tenant_id,
            register_id: reg.id,
            type: 'SANGRIA',
            amount: cashReceived,
            payment_method: 'DINHEIRO',
            order_id: orderId,
            order_number: order.order_number,
            description: `Estorno em dinheiro — Reabertura OS #${order.order_number}`,
            performed_by: options?.performedById || order.opened_by || 'system',
            performed_by_name: performedByName || 'Administrador',
            created_at: nowIso
          };
          if (!Array.isArray(reg.movements)) reg.movements = [];
          reg.movements.push(reversalMovement);
          reversedCashMovements.push(reversalMovement);
        }
      }
    }

    if (Array.isArray(order.items)) {
      order.items.forEach((it: ServiceOrderItem) => {
        if (it.status === 'ENTREGUE') {
          it.status = 'RECEBIDO';
          it.completed_at = undefined;
        }
      });
    }

    this.saveStoreData(data);

    const orderUpdatePayload: Record<string, any> = {
      status: 'EM_ANDAMENTO',
      delivered_at: null,
      closed_at: null,
      delivery_info: null,
      updated_at: nowIso
    };
    if (shouldReversePayments) {
      orderUpdatePayload.paid_amount = order.paid_amount;
      orderUpdatePayload.remaining_amount = order.remaining_amount;
      orderUpdatePayload.financial_status = order.financial_status;
    }

    this.enqueueOrExecuteMutation({
      table: 'service_orders',
      action: 'UPDATE',
      payload: orderUpdatePayload,
      matchField: 'id',
      matchValue: orderId,
      tenant_id: order.tenant_id
    });

    this.enqueueOrExecuteMutation({
      table: 'service_order_items',
      action: 'UPDATE',
      payload: {
        status: 'RECEBIDO',
        completed_at: null,
        updated_at: nowIso
      },
      matchField: 'service_order_id',
      matchValue: orderId,
      tenant_id: order.tenant_id
    });

    if (shouldReversePayments && (orderPayments.length > 0 || previousPaidAmount > 0)) {
      this.enqueueOrExecuteMutation({
        table: 'payments',
        action: 'DELETE',
        payload: null,
        matchField: 'service_order_id',
        matchValue: orderId,
        tenant_id: order.tenant_id
      });
    }

    for (const revMov of reversedCashMovements) {
      this.enqueueOrExecuteMutation({
        table: 'cash_register_movements',
        action: 'INSERT',
        payload: revMov,
        tenant_id: order.tenant_id
      });
    }

    const financialAuditNote =
      shouldReversePayments && hadFinancialSettlement
        ? ` | Estorno financeiro: R$ ${previousPaidAmount.toFixed(2).replace('.', ',')} revertido para ${order.financial_status}`
        : !shouldReversePayments && previousPaidAmount > 0
          ? ` | Pagamento anterior de R$ ${previousPaidAmount.toFixed(2).replace('.', ',')} mantido`
          : '';

    this.logAudit({
      tenant_id: order.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'REABERTURA_ORDEM_SERVICO',
      resource: 'service_orders',
      resource_id: orderId,
      details: `Reaberta OS nº ${order.order_number}. Motivo: ${reason}${financialAuditNote}`
    });

    return order;
  }

  private static deletedOrderMemory = new Map<string, number>();

  private static getDeletedOrderIds(): Set<string> {
    const now = Date.now();
    const ttlMs = 24 * 60 * 60 * 1000;
    const result = new Set<string>();
    for (const [id, ts] of this.deletedOrderMemory.entries()) {
      if (now - ts <= ttlMs) {
        result.add(id);
      } else {
        this.deletedOrderMemory.delete(id);
      }
    }
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem('agilos_deleted_orders_v1');
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, number>;
          const kept: Record<string, number> = {};
          let changed = false;
          for (const [id, ts] of Object.entries(parsed)) {
            if (typeof ts === 'number' && now - ts <= ttlMs) {
              kept[id] = ts;
              result.add(id);
            } else {
              changed = true;
            }
          }
          if (changed) {
            localStorage.setItem('agilos_deleted_orders_v1', JSON.stringify(kept));
          }
        }
      } catch {}
    }
    return result;
  }

  private static recordDeletedOrderId(orderId: string): void {
    if (!orderId) return;
    const now = Date.now();
    const ttlMs = 24 * 60 * 60 * 1000;
    this.deletedOrderMemory.set(orderId, now);
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem('agilos_deleted_orders_v1');
        const parsed: Record<string, number> = raw ? JSON.parse(raw) : {};
        const next: Record<string, number> = {};
        for (const [id, ts] of Object.entries(parsed)) {
          if (typeof ts === 'number' && now - ts <= ttlMs) {
            next[id] = ts;
          }
        }
        next[orderId] = now;
        localStorage.setItem('agilos_deleted_orders_v1', JSON.stringify(next));
      } catch {}
    }
  }

  static updateServiceOrderDetails(
    orderId: string,
    updates: {
      customer_id?: string;
      assigned_technician_id?: string;
      assigned_technician_name?: string;
      notes?: string;
      internal_notes?: string;
    },
    performedByName?: string
  ): ServiceOrder {
    const data = this.getStoreData();
    const orderIdx = (data.serviceOrders || []).findIndex((o: ServiceOrder) => o.id === orderId);
    if (orderIdx === -1) throw new Error('Ordem de Serviço não encontrada.');

    const old = data.serviceOrders[orderIdx] as ServiceOrder;
    if (old.status === 'ENTREGUE' || old.status === 'CANCELADA') {
      throw new Error('Não é possível editar uma Ordem de Serviço já entregue ou cancelada.');
    }

    const nowIso = new Date().toISOString();
    const diffs: string[] = [];

    let nextCustomerId = old.customer_id;
    let nextCustomerObj = old.customer;
    if (updates.customer_id && updates.customer_id !== old.customer_id) {
      const matchedCustomer = (data.customers || []).find((c: Customer) => c.id === updates.customer_id);
      if (!matchedCustomer) throw new Error('Cliente selecionado não encontrado.');
      nextCustomerId = matchedCustomer.id;
      nextCustomerObj = matchedCustomer;
      diffs.push(`Cliente de "${old.customer?.name || 'N/A'}" para "${matchedCustomer.name}"`);
    }

    const itemWithTech = (old.items || []).find(it => Boolean(it.assigned_technician_id));
    const effectiveOldTechId = old.assigned_technician_id || itemWithTech?.assigned_technician_id || undefined;
    const effectiveOldTechName =
      old.assigned_technician_name ||
      itemWithTech?.assigned_technician_name ||
      (effectiveOldTechId
        ? (data.profiles || []).find((p: Profile) => p.id === effectiveOldTechId)?.full_name
        : undefined);

    let nextTechId = effectiveOldTechId;
    let nextTechName = effectiveOldTechName;
    let techChanged = false;
    if (updates.assigned_technician_id !== undefined) {
      const normalizedTechId = updates.assigned_technician_id || undefined;
      let normalizedTechName = updates.assigned_technician_name || undefined;
      if (normalizedTechId && !normalizedTechName) {
        const techProfile = (data.profiles || []).find((p: Profile) => p.id === normalizedTechId);
        normalizedTechName = techProfile?.full_name;
      }
      if (!normalizedTechId) {
        normalizedTechName = undefined;
      }
      if (normalizedTechId !== effectiveOldTechId) {
        techChanged = true;
        diffs.push(`Técnico de "${effectiveOldTechName || 'Sem técnico'}" para "${normalizedTechName || 'Sem técnico'}"`);
      }
      nextTechId = normalizedTechId;
      nextTechName = normalizedTechName;
    }

    const nextNotes =
      updates.notes !== undefined ? normalizeSingleSpaceText(updates.notes) || undefined : old.notes;
    if (updates.notes !== undefined && (nextNotes || '') !== (old.notes || '')) {
      diffs.push('Observação da comanda atualizada');
    }

    const nextInternalNotes =
      updates.internal_notes !== undefined
        ? normalizeSingleSpaceText(updates.internal_notes) || undefined
        : old.internal_notes;
    if (updates.internal_notes !== undefined && (nextInternalNotes || '') !== (old.internal_notes || '')) {
      diffs.push('Nota interna atualizada');
    }

    const wfStates: WorkflowState[] = data.workflowStates || [];
    const updatedItemTechIds: string[] = [];
    const updatedItems = (old.items || []).map(it => {
      const isClosedOrCancelled =
        this.isItemStatusCancelled(old.tenant_id, it.status, wfStates) ||
        (it.status || '').trim().toUpperCase() === 'ENTREGUE';
      const shouldSyncItemTech = techChanged && !isClosedOrCancelled;
      if (shouldSyncItemTech) {
        updatedItemTechIds.push(it.id);
      }
      return {
        ...it,
        ...(nextCustomerObj ? { customer_name: nextCustomerObj.name, customer: nextCustomerObj } : {}),
        ...(shouldSyncItemTech
          ? {
              assigned_technician_id: nextTechId,
              assigned_technician_name: nextTechName
            }
          : {}),
        order_notes: nextNotes,
        updated_at: nowIso
      };
    });

    const updatedOrder: ServiceOrder = {
      ...old,
      customer_id: nextCustomerId,
      customer: nextCustomerObj,
      assigned_technician_id: nextTechId,
      assigned_technician_name: nextTechName,
      notes: nextNotes,
      internal_notes: nextInternalNotes,
      items: updatedItems,
      updated_at: nowIso
    };

    data.serviceOrders[orderIdx] = updatedOrder;
    this.saveStoreData(data);

    const orderUpdatePayload: Record<string, any> = {
      customer_id: updatedOrder.customer_id,
      notes: updatedOrder.notes || null,
      internal_notes: updatedOrder.internal_notes || null,
      updated_at: nowIso
    };
    if (updates.assigned_technician_id !== undefined || techChanged) {
      orderUpdatePayload.assigned_technician_id = isValidUUID(updatedOrder.assigned_technician_id)
        ? updatedOrder.assigned_technician_id
        : null;
      orderUpdatePayload.assigned_technician_name = updatedOrder.assigned_technician_name || null;
    }

    this.enqueueOrExecuteMutation({
      table: 'service_orders',
      action: 'UPDATE',
      payload: orderUpdatePayload,
      matchField: 'id',
      matchValue: orderId,
      tenant_id: old.tenant_id
    });

    for (const itemIdToSync of updatedItemTechIds) {
      this.enqueueOrExecuteMutation({
        table: 'service_order_items',
        action: 'UPDATE',
        payload: {
          assigned_technician_id: isValidUUID(nextTechId) ? nextTechId : null,
          assigned_technician_name: nextTechName || null,
          updated_at: nowIso
        },
        matchField: 'id',
        matchValue: itemIdToSync,
        tenant_id: old.tenant_id
      });
    }

    this.logAudit({
      tenant_id: old.tenant_id,
      user_name: performedByName || 'Atendente',
      action: 'EDICAO_ORDEM_SERVICO',
      resource: 'service_orders',
      resource_id: orderId,
      details:
        diffs.length > 0
          ? `Editada OS #${old.order_number}: ${diffs.join('; ')}`
          : `Atualizada OS #${old.order_number}`
    });

    return updatedOrder;
  }

  static updateDeliveredServiceOrder(
    orderId: string,
    updates: {
      payment_updates?: Array<{ payment_id: string; payment_method: PaymentMethod }>;
      retroactive_payment_method?: PaymentMethod;
      nfce_number?: string;
      receiver_name?: string;
      receiver_document?: string;
      receiver_relation?: string;
      delivery_notes?: string;
      notes?: string;
      internal_notes?: string;
      reason: string;
    },
    performedByName?: string,
    performedById?: string
  ): {
    order: ServiceOrder;
    openCashMovementsUpdated: number;
    hasClosedCashRegisterPayment: boolean;
  } {
    const cleanReason = normalizeSingleSpaceText(updates.reason || '');
    if (cleanReason.length < 5) {
      throw new Error('Informe o motivo da correção (mínimo 5 caracteres).');
    }

    const data = this.getStoreData();
    const orderIdx = (data.serviceOrders || []).findIndex((o: ServiceOrder) => o.id === orderId);
    if (orderIdx === -1) throw new Error('Ordem de Serviço não encontrada.');

    const old = data.serviceOrders[orderIdx] as ServiceOrder;
    if (old.status !== 'ENTREGUE') {
      throw new Error('Esta correção só pode ser aplicada em Ordens de Serviço já entregues/baixadas.');
    }

    const nowIso = new Date().toISOString();
    const diffs: string[] = [];
    const paymentMutations: Array<{ id: string; payload: Record<string, any> }> = [];
    const insertedPayments: Payment[] = [];
    const cashMovementMutations: Array<{ id: string; payload: Record<string, any> }> = [];
    const matchedCashMovementIds = new Set<string>();
    let openCashMovementsUpdated = 0;
    let hasClosedCashRegisterPayment = false;

    const orderPayments = (data.payments || []).filter((p: Payment) => p.service_order_id === orderId);

    // 1. Correção de formas de pagamento existentes (sem alterar valor)
    if (Array.isArray(updates.payment_updates) && updates.payment_updates.length > 0) {
      for (const itemUpd of updates.payment_updates) {
        const payObj = (data.payments || []).find(
          (p: Payment) => p.id === itemUpd.payment_id && p.service_order_id === orderId
        );
        if (!payObj || payObj.payment_method === itemUpd.payment_method) continue;

        const oldMethod = payObj.payment_method;
        const newMethod = itemUpd.payment_method;
        payObj.payment_method = newMethod;
        paymentMutations.push({
          id: payObj.id,
          payload: { payment_method: newMethod }
        });
        diffs.push(
          `Pagamento (${formatCurrency(Number(payObj.amount) || 0)}): ${getPaymentMethodLabel(oldMethod)} → ${getPaymentMethodLabel(newMethod)}`
        );

        // Sincroniza movimento no caixa apenas se o caixa correspondente ainda estiver ABERTO
        for (const reg of data.cashRegisters || []) {
          if (reg.tenant_id !== old.tenant_id || !Array.isArray(reg.movements)) continue;
          const matchingMov = reg.movements.find(
            (m: CashRegisterMovement) =>
              !matchedCashMovementIds.has(m.id) &&
              m.order_id === orderId &&
              m.type === 'VENDA_ORDEM' &&
              m.payment_method === oldMethod &&
              Math.abs((Number(m.amount) || 0) - (Number(payObj.amount) || 0)) < 0.01
          );
          if (!matchingMov) continue;

          matchedCashMovementIds.add(matchingMov.id);
          if (reg.status === 'ABERTO') {
            matchingMov.payment_method = newMethod;
            matchingMov.description = `Recebimento da OS #${old.order_number} (${newMethod})`;
            openCashMovementsUpdated += 1;
            cashMovementMutations.push({
              id: matchingMov.id,
              payload: {
                payment_method: newMethod,
                description: matchingMov.description
              }
            });
          } else {
            hasClosedCashRegisterPayment = true;
          }
          break;
        }
      }
    }

    // 2. Anotação retroativa quando OS foi baixada sem registros na tabela payments (ex: Outro PDV)
    if (
      updates.retroactive_payment_method &&
      orderPayments.length === 0 &&
      (Number(old.paid_amount) || 0) > 0
    ) {
      const paidVal = Number(old.paid_amount) || 0;
      const newPayment: Payment = {
        id: generateUUID(),
        tenant_id: old.tenant_id,
        service_order_id: orderId,
        amount: paidVal,
        payment_method: updates.retroactive_payment_method,
        received_by: performedById || old.delivery_info?.delivered_by || old.opened_by,
        received_by_name: performedByName || old.delivery_info?.delivered_by_name || 'Administrador',
        paid_at: old.delivered_at || old.closed_at || nowIso,
        notes: 'Forma de pagamento anotada posteriormente (ajuste pós-baixa)',
        created_at: nowIso
      };
      if (!Array.isArray(data.payments)) data.payments = [];
      data.payments.push(newPayment);
      insertedPayments.push(newPayment);
      diffs.push(
        `Forma de pagamento anotada: ${getPaymentMethodLabel(updates.retroactive_payment_method)} (${formatCurrency(paidVal)})`
      );
    }

    // 3. Dados da entrega / retirada & NFC-e (preservando delivered_at, delivered_by e valores originais)
    const oldDelivery: Delivery = old.delivery_info || {
      delivered_at: old.delivered_at || old.closed_at || nowIso,
      delivered_by: old.opened_by,
      delivered_by_name: old.opened_by_name || 'Atendente',
      receiver_name: old.customer?.name || 'Cliente'
    };

    const nextReceiverName =
      updates.receiver_name !== undefined
        ? normalizeSingleSpaceText(updates.receiver_name) || oldDelivery.receiver_name
        : oldDelivery.receiver_name;
    if (updates.receiver_name !== undefined && nextReceiverName !== (oldDelivery.receiver_name || '')) {
      diffs.push(`Recebedor: "${oldDelivery.receiver_name || '--'}" → "${nextReceiverName}"`);
    }

    const nextReceiverDoc =
      updates.receiver_document !== undefined
        ? updates.receiver_document.trim() || undefined
        : oldDelivery.receiver_document;
    if (updates.receiver_document !== undefined && (nextReceiverDoc || '') !== (oldDelivery.receiver_document || '')) {
      diffs.push(`Doc. recebedor: "${oldDelivery.receiver_document || '--'}" → "${nextReceiverDoc || '--'}"`);
    }

    const nextReceiverRelation =
      updates.receiver_relation !== undefined
        ? normalizeSingleSpaceText(updates.receiver_relation) || undefined
        : oldDelivery.receiver_relation;
    if (updates.receiver_relation !== undefined && (nextReceiverRelation || '') !== (oldDelivery.receiver_relation || '')) {
      diffs.push(`Vínculo: "${oldDelivery.receiver_relation || '--'}" → "${nextReceiverRelation || '--'}"`);
    }

    const nextNfce =
      updates.nfce_number !== undefined
        ? updates.nfce_number.replace(/\s+/g, ' ').trim() || undefined
        : oldDelivery.nfce_number;
    if (updates.nfce_number !== undefined && (nextNfce || '') !== (oldDelivery.nfce_number || '')) {
      diffs.push(`NF/NFC-e: "${oldDelivery.nfce_number || '--'}" → "${nextNfce || '--'}"`);
    }

    const nextDeliveryNotes =
      updates.delivery_notes !== undefined
        ? normalizeSingleSpaceText(updates.delivery_notes) || undefined
        : oldDelivery.notes;
    if (updates.delivery_notes !== undefined && (nextDeliveryNotes || '') !== (oldDelivery.notes || '')) {
      diffs.push('Observação da entrega atualizada');
    }

    const nextDeliveryInfo: Delivery = {
      ...oldDelivery,
      receiver_name: nextReceiverName,
      receiver_document: nextReceiverDoc,
      receiver_relation: nextReceiverRelation,
      nfce_number: nextNfce,
      notes: nextDeliveryNotes
    };

    // 4. Observações gerais da OS
    const nextNotes =
      updates.notes !== undefined ? normalizeSingleSpaceText(updates.notes) || undefined : old.notes;
    if (updates.notes !== undefined && (nextNotes || '') !== (old.notes || '')) {
      diffs.push('Observação da comanda atualizada');
    }

    const nextInternalNotes =
      updates.internal_notes !== undefined
        ? normalizeSingleSpaceText(updates.internal_notes) || undefined
        : old.internal_notes;
    if (updates.internal_notes !== undefined && (nextInternalNotes || '') !== (old.internal_notes || '')) {
      diffs.push('Nota interna atualizada');
    }

    if (diffs.length === 0) {
      throw new Error('Nenhuma alteração foi detectada para salvar.');
    }

    const updatedOrderPayments = (data.payments || []).filter(
      (p: Payment) => p.service_order_id === orderId
    );
    const updatedOrder: ServiceOrder = {
      ...old,
      delivery_info: nextDeliveryInfo,
      notes: nextNotes,
      internal_notes: nextInternalNotes,
      payments: updatedOrderPayments.length > 0 ? updatedOrderPayments : old.payments,
      items: (old.items || []).map(it => ({
        ...it,
        order_notes: nextNotes
      })),
      updated_at: nowIso
    };

    data.serviceOrders[orderIdx] = updatedOrder;
    this.saveStoreData(data);

    // Enfileira apenas campos permitidos (nunca valores ou datas de encerramento)
    this.enqueueOrExecuteMutation({
      table: 'service_orders',
      action: 'UPDATE',
      payload: {
        delivery_info: nextDeliveryInfo,
        notes: nextNotes || null,
        internal_notes: nextInternalNotes || null,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: orderId,
      tenant_id: old.tenant_id
    });

    for (const pm of paymentMutations) {
      this.enqueueOrExecuteMutation({
        table: 'payments',
        action: 'UPDATE',
        payload: pm.payload,
        matchField: 'id',
        matchValue: pm.id,
        tenant_id: old.tenant_id
      });
    }

    for (const newPay of insertedPayments) {
      this.enqueueOrExecuteMutation({
        table: 'payments',
        action: 'INSERT',
        payload: {
          id: newPay.id,
          tenant_id: newPay.tenant_id,
          service_order_id: newPay.service_order_id,
          amount: newPay.amount,
          payment_method: newPay.payment_method,
          received_by: newPay.received_by,
          paid_at: newPay.paid_at,
          notes: newPay.notes
        },
        tenant_id: newPay.tenant_id
      });
    }

    for (const cm of cashMovementMutations) {
      this.enqueueOrExecuteMutation({
        table: 'cash_register_movements',
        action: 'UPDATE',
        payload: cm.payload,
        matchField: 'id',
        matchValue: cm.id,
        tenant_id: old.tenant_id
      });
    }

    const cashNote =
      openCashMovementsUpdated > 0
        ? ' (caixa aberto sincronizado)'
        : hasClosedCashRegisterPayment
          ? ' (caixa histórico fechado preservado)'
          : '';

    this.logAudit({
      tenant_id: old.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'AJUSTE_OS_BAIXADA',
      resource: 'service_orders',
      resource_id: orderId,
      details: `Ajuste pós-baixa OS #${old.order_number}: ${diffs.join('; ')}${cashNote}. Motivo: ${cleanReason}`
    });

    return {
      order: updatedOrder,
      openCashMovementsUpdated,
      hasClosedCashRegisterPayment
    };
  }

  static changeServiceOrderItemModel(
    orderId: string,
    itemId: string,
    params: {
      newModelId: string;
      reason?: string;
      recalculatePrices?: boolean;
      performedByName?: string;
    }
  ): {
    order: ServiceOrder;
    item: ServiceOrderItem;
    changeRecord: ItemModelChangeRecord;
    overpaymentAmount: number;
  } {
    const data = this.getStoreData();
    const orderIdx = (data.serviceOrders || []).findIndex((o: ServiceOrder) => o.id === orderId);
    if (orderIdx === -1) throw new Error('Ordem de Serviço não encontrada.');

    const order: ServiceOrder = data.serviceOrders[orderIdx];
    if (order.status === 'ENTREGUE' || order.status === 'CANCELADA') {
      throw new Error('Não é possível trocar o modelo de um item em uma OS já entregue ou cancelada.');
    }

    const targetItem = (order.items || []).find((it: ServiceOrderItem) => it.id === itemId);
    if (!targetItem) throw new Error('Item não encontrado na Ordem de Serviço.');

    const allModels: ItemModel[] = data.models || INITIAL_MODELS;
    const newModel =
      allModels.find((m: ItemModel) => m.id === params.newModelId && m.tenant_id === order.tenant_id) ||
      allModels.find((m: ItemModel) => m.id === params.newModelId);
    if (!newModel) throw new Error('Novo modelo selecionado não encontrado no catálogo.');

    if (newModel.id === targetItem.model_id) {
      throw new Error('Selecione um modelo diferente do atual.');
    }

    const oldModel =
      targetItem.model || allModels.find((m: ItemModel) => m.id === targetItem.model_id);
    const oldModelId = oldModel?.id || targetItem.model_id;
    const oldModelName = oldModel?.name || 'Modelo anterior';
    const newModelName = newModel.name;

    const oldItemTotal = Number(targetItem.total_amount) || 0;
    const oldOrderTotal = Number(order.total_amount) || 0;
    const nowIso = new Date().toISOString();
    const actorName = params.performedByName || 'Técnico';
    const cleanReason = normalizeSingleSpaceText(params.reason || '') || undefined;
    const shouldRecalc = params.recalculatePrices !== false;

    targetItem.model_id = newModel.id;
    targetItem.category_id = newModel.category_id;
    targetItem.model = newModel;

    const catalogServices: Service[] = data.services || INITIAL_SERVICES;
    const pendingServiceMutations: any[] = [];

    if (shouldRecalc && Array.isArray(targetItem.services)) {
      for (const srv of targetItem.services) {
        if (srv.status === 'CANCELADO') continue;
        const catalogDef = catalogServices.find((s: Service) => s.id === srv.service_id);
        if (catalogDef?.allow_custom_price) continue;

        const nextUnitPrice = this.getServicePriceForModel(srv.service_id, newModel.id);
        if (!Number.isFinite(nextUnitPrice)) continue;

        const qty = Math.max(1, Number(srv.quantity) || 1);
        const gross = Number((nextUnitPrice * qty).toFixed(2));
        const isWaived = Boolean(srv.is_courtesy || srv.field_data?.verdict_waived);

        srv.unit_price = nextUnitPrice;
        if (isWaived) {
          srv.discount_amount = gross;
          srv.total_amount = 0;
        } else {
          const existingDiscount = Math.min(Number(srv.discount_amount) || 0, gross);
          srv.discount_amount = existingDiscount;
          srv.total_amount = Math.max(
            0,
            Number((gross - existingDiscount + (Number(srv.surcharge_amount) || 0)).toFixed(2))
          );
        }
        srv.field_data = {
          ...(srv.field_data || {}),
          model_price_updated_at: nowIso,
          model_price_updated_by: actorName
        };
        srv.updated_at = nowIso;

        pendingServiceMutations.push({
          table: 'service_order_item_services',
          action: 'UPDATE',
          payload: {
            unit_price: srv.unit_price,
            discount_amount: srv.discount_amount,
            total_amount: srv.total_amount,
            field_data: srv.field_data,
            updated_at: nowIso
          },
          matchField: 'id',
          matchValue: srv.id,
          tenant_id: order.tenant_id
        });
      }
    }

    this.recalculateOrderTotals(order, nowIso);

    const changeRecord: ItemModelChangeRecord = {
      id: generateUUID(),
      changed_at: nowIso,
      changed_by: actorName,
      from_model_id: oldModelId,
      from_model_name: oldModelName,
      to_model_id: newModel.id,
      to_model_name: newModelName,
      reason: cleanReason,
      recalculated_prices: shouldRecalc,
      old_item_total: oldItemTotal,
      new_item_total: Number(targetItem.total_amount) || 0,
      old_order_total: oldOrderTotal,
      new_order_total: Number(order.total_amount) || 0
    };

    const existingHistory = Array.isArray(targetItem.custom_field_values?.model_change_history)
      ? targetItem.custom_field_values!.model_change_history
      : [];

    targetItem.custom_field_values = {
      ...(targetItem.custom_field_values || {}),
      model_change_history: [...existingHistory, changeRecord]
    };
    targetItem.updated_at = nowIso;

    this.saveStoreData(data);

    for (const mut of pendingServiceMutations) {
      this.enqueueOrExecuteMutation(mut);
    }

    // NOTE: service_order_items in Supabase does NOT have a category_id column
    this.enqueueOrExecuteMutation({
      table: 'service_order_items',
      action: 'UPDATE',
      payload: {
        model_id: targetItem.model_id,
        custom_field_values: targetItem.custom_field_values,
        subtotal_amount: targetItem.subtotal_amount,
        total_amount: targetItem.total_amount,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: targetItem.id,
      tenant_id: order.tenant_id
    });

    this.enqueueOrExecuteMutation({
      table: 'service_orders',
      action: 'UPDATE',
      payload: {
        subtotal_amount: order.subtotal_amount,
        total_amount: order.total_amount,
        remaining_amount: order.remaining_amount,
        financial_status: order.financial_status,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: order.id,
      tenant_id: order.tenant_id
    });

    const serialSuffix = targetItem.internal_identifier ? ` (#${targetItem.internal_identifier})` : '';
    const reasonSuffix = cleanReason ? ` — Motivo: ${cleanReason}` : '';
    const totalSuffix =
      Math.abs(oldOrderTotal - order.total_amount) >= 0.005
        ? ` | Total OS: R$ ${oldOrderTotal.toFixed(2)} → R$ ${order.total_amount.toFixed(2)}`
        : '';

    this.logAudit({
      tenant_id: order.tenant_id,
      user_name: actorName,
      action: 'TROCA_MODELO_ITEM',
      resource: 'service_order_items',
      resource_id: targetItem.id,
      details: `OS #${order.order_number}${serialSuffix}: modelo alterado de "${oldModelName}" para "${newModelName}"${reasonSuffix}${totalSuffix}`
    });

    const overpaymentAmount = Math.max(0, (Number(order.paid_amount) || 0) - order.total_amount);
    return { order, item: targetItem, changeRecord, overpaymentAmount };
  }

  static deleteServiceOrder(orderId: string, performedByName?: string, reason?: string): boolean {
    const data = this.getStoreData();
    const order = (data.serviceOrders || []).find((o: ServiceOrder) => o.id === orderId);
    this.recordDeletedOrderId(orderId);
    data.serviceOrders = (data.serviceOrders || []).filter((o: ServiceOrder) => o.id !== orderId);
    data.payments = (data.payments || []).filter((p: Payment) => p.service_order_id !== orderId);
    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'service_orders',
      action: 'DELETE',
      payload: null,
      matchField: 'id',
      matchValue: orderId,
      tenant_id: order?.tenant_id
    });

    const cleanReason = reason?.trim();
    this.logAudit({
      tenant_id: order?.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'EXCLUSAO_ORDEM_SERVICO',
      resource: 'service_orders',
      resource_id: orderId,
      details: cleanReason
        ? `Excluída permanentemente OS nº ${order?.order_number || orderId} — Motivo: ${cleanReason}`
        : `Excluída permanentemente OS nº ${order?.order_number || orderId}`
    });
    return true;
  }

  static addOrderPickupReminder(
    tenantId: string,
    orderId: string,
    entry: Omit<PickupReminderEntry, 'id' | 'sent_at'> & { id?: string; sent_at?: string }
  ): PickupReminderEntry | null {
    const data = this.getStoreData();
    const orders: ServiceOrder[] = data.serviceOrders || [];
    const idx = orders.findIndex(o => o.id === orderId && o.tenant_id === tenantId);
    if (idx === -1) return null;

    const order = orders[idx];
    const existingReminders = Array.isArray(order.pickup_reminders) ? order.pickup_reminders : [];
    const created: PickupReminderEntry = {
      id: entry.id || generateUUID(),
      sent_at: entry.sent_at || new Date().toISOString(),
      channel: entry.channel,
      reminder_number: entry.reminder_number,
      sent_by: entry.sent_by,
      status: entry.status,
      message_preview: entry.message_preview,
      note: entry.note,
      meta_message_id: entry.meta_message_id ?? null,
      snooze_until: entry.snooze_until ?? null
    };

    const updatedReminders = [created, ...existingReminders];
    const nowIso = new Date().toISOString();
    orders[idx] = {
      ...order,
      pickup_reminders: updatedReminders,
      updated_at: nowIso
    };
    data.serviceOrders = orders;
    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'service_orders',
      action: 'UPDATE',
      payload: {
        pickup_reminders: updatedReminders,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: orderId,
      tenant_id: tenantId
    });

    const isNote = created.channel === 'NOTE';
    this.logAudit({
      tenant_id: tenantId,
      user_name: created.sent_by || 'Operador',
      action: isNote ? 'NOTA_RETIRADA_PENDENTE' : 'AVISO_RETIRADA_PENDENTE',
      resource: 'service_orders',
      resource_id: orderId,
      details: isNote
        ? `Anotação de retirada pendente na OS #${order.order_number}: ${created.note || '-'}`
        : `Aviso de retirada #${created.reminder_number || 1} enviado via ${created.channel} na OS #${order.order_number}`
    });

    return created;
  }

  // --------------------------------------------------------------------------
  // SETTINGS, AUDIT & PLATFORM STATS
  // --------------------------------------------------------------------------
  private static readTenantSettingsFromData(data: any, tenantId: string): CompanySettings | null {
    const mapped = data?.settingsByTenant?.[tenantId];
    if (mapped && typeof mapped === 'object') {
      return mapped as CompanySettings;
    }
    if (data?.settings && data.settings.tenant_id === tenantId) {
      return data.settings as CompanySettings;
    }
    return null;
  }

  static getSettings(tenantId: string): CompanySettings {
    const data = this.getStoreData();
    const s =
      this.readTenantSettingsFromData(data, tenantId) || {
        ...MOCK_COMPANY_SETTINGS,
        tenant_id: tenantId
      };
    return {
      ...s,
      tenant_id: s.tenant_id || tenantId,
      cash_register_mode: s.cash_register_mode || 'SHARED',
      cash_register_policy: s.cash_register_policy || 'AUTO_OPEN',
      default_cash_register_float: s.default_cash_register_float ?? 0,
      external_payment_mode: s.external_payment_mode ?? false,
      require_nfce_on_external_delivery: s.require_nfce_on_external_delivery ?? false,
      external_payment_method_mode:
        s.external_payment_method_mode === 'OPTIONAL' || s.external_payment_method_mode === 'REQUIRED'
          ? s.external_payment_method_mode
          : 'NONE',
      service_change_mode: s.service_change_mode || 'REPLACE',
      waive_verification_if_refilled: s.waive_verification_if_refilled ?? true,
      sync_operation_mode: s.sync_operation_mode || 'CLOUD_ONLY',
      lan_hub_url: s.lan_hub_url || '',
      lan_hub_token: s.lan_hub_token || '',
      lan_hub_port: s.lan_hub_port ?? 4321,
      lan_hub_auto_fallback: s.lan_hub_auto_fallback ?? true,
      default_screen_filters: s.default_screen_filters ? normalizeScreenFilterDefaults(s.default_screen_filters) : undefined,
      whatsapp_message_templates: s.whatsapp_message_templates ?? undefined,
      pickup_reminder_config: normalizePickupReminderConfig(s.pickup_reminder_config)
    };
  }

  static updateSettings(tenantId: string, updates: Partial<CompanySettings>, performedByName?: string): CompanySettings {
    const data = this.getStoreData();
    const old =
      this.readTenantSettingsFromData(data, tenantId) || {
        ...MOCK_COMPANY_SETTINGS,
        tenant_id: tenantId
      };
    const updated: CompanySettings = { ...old, ...updates, tenant_id: tenantId };

    // Keep legacy top-level flags in sync with per-copy configs when legacy keys are updated directly
    const legacyPatch: Partial<ReceiptCopyConfig> = {};
    if (updates.show_prices_on_receipt !== undefined && !updates.receipt_copy_1_config) {
      legacyPatch.show_prices = updates.show_prices_on_receipt;
    }
    if (updates.show_qr_code_on_receipt !== undefined && !updates.receipt_copy_1_config) {
      legacyPatch.show_qr_code = updates.show_qr_code_on_receipt;
    }
    if (updates.show_checklist_on_receipt !== undefined && !updates.receipt_copy_1_config) {
      legacyPatch.show_checklist = updates.show_checklist_on_receipt;
    }
    if (updates.show_accessories_on_receipt !== undefined && !updates.receipt_copy_1_config) {
      legacyPatch.show_accessories = updates.show_accessories_on_receipt;
    }
    if (updates.show_reported_issue_on_receipt !== undefined && !updates.receipt_copy_1_config) {
      legacyPatch.show_reported_issue = updates.show_reported_issue_on_receipt;
    }
    if (updates.show_technician_on_receipt !== undefined && !updates.receipt_copy_1_config) {
      legacyPatch.show_technician = updates.show_technician_on_receipt;
    }
    if (updates.show_customer_signature_line !== undefined && !updates.receipt_copy_1_config) {
      legacyPatch.show_customer_signature = updates.show_customer_signature_line;
    }
    if (updates.show_attendant_signature_line !== undefined && !updates.receipt_copy_1_config) {
      legacyPatch.show_attendant_signature = updates.show_attendant_signature_line;
    }
    if (updates.show_company_cnpj !== undefined && !updates.receipt_copy_1_config) {
      legacyPatch.show_company_cnpj = updates.show_company_cnpj;
    }
    if (updates.show_company_contact !== undefined && !updates.receipt_copy_1_config) {
      legacyPatch.show_company_contact = updates.show_company_contact;
    }
    if (updates.show_company_address !== undefined && !updates.receipt_copy_1_config) {
      legacyPatch.show_company_address = updates.show_company_address;
    }

    if (Object.keys(legacyPatch).length > 0) {
      if (updated.receipt_copy_1_config) {
        updated.receipt_copy_1_config = { ...updated.receipt_copy_1_config, ...legacyPatch };
      }
      if (updated.receipt_copy_2_config && !updates.receipt_copy_2_config) {
        updated.receipt_copy_2_config = { ...updated.receipt_copy_2_config, ...legacyPatch };
      }
    }

    data.settings = updated;
    data.settingsByTenant = {
      ...(data.settingsByTenant || {}),
      [tenantId]: updated
    };
    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'company_settings',
      action: 'UPSERT',
      payload: {
        tenant_id: tenantId,
        sku_mode: updated.sku_mode,
        sku_prefix: updated.sku_prefix,
        sku_digits: updated.sku_digits,
        sku_start_number: updated.sku_start_number,
        sku_current_number: updated.sku_current_number,
        thermal_paper_width_mm: updated.thermal_paper_width_mm,
        require_customer_document: updated.require_customer_document,
        require_item_serial: updated.require_item_serial ?? updated.require_cartridge_serial,
        require_cartridge_serial: updated.require_cartridge_serial ?? updated.require_item_serial,
        require_technician_on_entry: updated.require_technician_on_entry,
        auto_print_on_entry: updated.auto_print_on_entry,
        auto_print_on_delivery: updated.auto_print_on_delivery,
        print_dispatch_mode: updated.print_dispatch_mode || 'BROWSER',
        direct_print_on_button_click: updated.direct_print_on_button_click ?? false,
        allow_per_terminal_printer: updated.allow_per_terminal_printer ?? true,
        default_printer_mode: updated.default_printer_mode || 'ESC_POS_NETWORK',
        default_printer_name: updated.default_printer_name ?? null,
        default_printer_host: updated.default_printer_host ?? null,
        default_printer_port: updated.default_printer_port ?? 9100,
        printer_auto_cut: updated.printer_auto_cut ?? true,
        print_entry_copies: updated.print_entry_copies,
        print_delivery_copies: updated.print_delivery_copies,
        printer_paper_width: updated.printer_paper_width,
        printer_font_size: updated.printer_font_size,
        printer_density: updated.printer_density,
        show_prices_on_receipt: updated.show_prices_on_receipt,
        show_qr_code_on_receipt: updated.show_qr_code_on_receipt,
        show_checklist_on_receipt: updated.show_checklist_on_receipt,
        show_accessories_on_receipt: updated.show_accessories_on_receipt,
        show_reported_issue_on_receipt: updated.show_reported_issue_on_receipt,
        show_technician_on_receipt: updated.show_technician_on_receipt,
        show_customer_signature_line: updated.show_customer_signature_line,
        show_attendant_signature_line: updated.show_attendant_signature_line,
        show_company_cnpj: updated.show_company_cnpj,
        show_company_contact: updated.show_company_contact,
        show_company_address: updated.show_company_address,
        receipt_header: updated.receipt_header,
        receipt_footer: updated.receipt_footer,
        receipt_delivery_footer: updated.receipt_delivery_footer,
        receipt_header_note: updated.receipt_header_note,
        receipt_footer_note: updated.receipt_footer_note,
        receipt_copy_1_config: updated.receipt_copy_1_config ?? null,
        receipt_copy_2_config: updated.receipt_copy_2_config ?? null,
        receipt_style_config: updated.receipt_style_config ?? null,
        active_templates: updated.active_templates,
        technician_group_ids: updated.technician_group_ids,
        item_description_display_mode: updated.item_description_display_mode,
        default_inactivity_timeout_minutes: updated.default_inactivity_timeout_minutes,
        cash_register_mode: updated.cash_register_mode || 'SHARED',
        cash_register_policy: updated.cash_register_policy || 'AUTO_OPEN',
        default_cash_register_float: updated.default_cash_register_float ?? 0,
        external_payment_mode: updated.external_payment_mode ?? false,
        require_nfce_on_external_delivery: updated.require_nfce_on_external_delivery ?? false,
        external_payment_method_mode: updated.external_payment_method_mode || 'NONE',
        service_change_mode: updated.service_change_mode || 'REPLACE',
        waive_verification_if_refilled: updated.waive_verification_if_refilled ?? true,
        sync_operation_mode: updated.sync_operation_mode || 'CLOUD_ONLY',
        lan_hub_url: updated.lan_hub_url ?? null,
        lan_hub_token: updated.lan_hub_token ?? null,
        lan_hub_port: updated.lan_hub_port ?? 4321,
        lan_hub_auto_fallback: updated.lan_hub_auto_fallback ?? true,
        default_screen_filters: updated.default_screen_filters ? normalizeScreenFilterDefaults(updated.default_screen_filters) : null,
        whatsapp_message_templates: updated.whatsapp_message_templates ?? null,
        pickup_reminder_config: updated.pickup_reminder_config ? normalizePickupReminderConfig(updated.pickup_reminder_config) : null,
        updated_at: new Date().toISOString()
      },
      onConflict: 'tenant_id',
      tenant_id: tenantId
    });

    const diffs: string[] = [];
    if (updates.default_inactivity_timeout_minutes !== undefined && updates.default_inactivity_timeout_minutes !== old.default_inactivity_timeout_minutes) {
      diffs.push(`Timeout de inatividade geral da empresa de ${old.default_inactivity_timeout_minutes ?? 0}min para ${updates.default_inactivity_timeout_minutes}min`);
    }
    if (updates.thermal_paper_width_mm !== undefined && updates.thermal_paper_width_mm !== old.thermal_paper_width_mm) {
      diffs.push(`Largura da bobina de ${old.thermal_paper_width_mm}mm para ${updates.thermal_paper_width_mm}mm`);
    }
    if (updates.require_customer_document !== undefined && updates.require_customer_document !== old.require_customer_document) {
      diffs.push(`Exigir CPF/CNPJ: ${updates.require_customer_document ? 'Sim' : 'Não'}`);
    }
    if (updates.require_item_serial !== undefined && updates.require_item_serial !== old.require_item_serial) {
      diffs.push(`Exigir Nº de Série: ${updates.require_item_serial ? 'Sim' : 'Não'}`);
    }
    if (updates.require_technician_on_entry !== undefined && updates.require_technician_on_entry !== old.require_technician_on_entry) {
      diffs.push(`Exigir Técnico na Entrada: ${updates.require_technician_on_entry ? 'Sim' : 'Não'}`);
    }
    if (updates.active_templates) {
      diffs.push(`Segmentos de atuação: [${updates.active_templates.join(', ')}]`);
    }
    if (updates.technician_group_ids) {
      diffs.push(`Grupos de técnicos permitidos atualizados (${updates.technician_group_ids.length} grupos)`);
    }
    if (updates.item_description_display_mode !== undefined && updates.item_description_display_mode !== old.item_description_display_mode) {
      diffs.push(`Exibição de descrição: ${updates.item_description_display_mode}`);
    }
    if (updates.receipt_header_note !== undefined && updates.receipt_header_note !== old.receipt_header_note) {
      diffs.push(`Mensagem de cabeçalho do recibo atualizada`);
    }
    if (updates.receipt_footer_note !== undefined && updates.receipt_footer_note !== old.receipt_footer_note) {
      diffs.push(`Mensagem de rodapé do recibo atualizada`);
    }
    if (updates.whatsapp_message_templates !== undefined) {
      diffs.push(`Mensagens padrão do WhatsApp personalizadas`);
    }
    if (updates.pickup_reminder_config !== undefined) {
      const cfg = normalizePickupReminderConfig(updates.pickup_reminder_config);
      diffs.push(
        `Régua de retiradas pendentes: ${cfg.enabled ? 'Ativada' : 'Desativada'} (${cfg.first_alert_days}d / recorrência ${cfg.recurrence_days}d / crítico +${cfg.critical_days}d / ${cfg.dispatch_mode})`
      );
    }
    if (updates.print_entry_copies !== undefined && updates.print_entry_copies !== old.print_entry_copies) {
      diffs.push(`Vias de impressão na entrada: ${updates.print_entry_copies} via(s)`);
    }
    if (updates.print_delivery_copies !== undefined && updates.print_delivery_copies !== old.print_delivery_copies) {
      diffs.push(`Vias de impressão na entrega: ${updates.print_delivery_copies === 0 ? 'Desativado' : `${updates.print_delivery_copies} via(s)`}`);
    }
    if (updates.auto_print_on_entry !== undefined && updates.auto_print_on_entry !== old.auto_print_on_entry) {
      diffs.push(`Disparo automático na entrada: ${updates.auto_print_on_entry ? 'Ativado' : 'Desativado'}`);
    }
    if (updates.auto_print_on_delivery !== undefined && updates.auto_print_on_delivery !== old.auto_print_on_delivery) {
      diffs.push(`Disparo automático na entrega: ${updates.auto_print_on_delivery ? 'Ativado' : 'Desativado'}`);
    }
    if (updates.print_dispatch_mode !== undefined && updates.print_dispatch_mode !== old.print_dispatch_mode) {
      diffs.push(`Destino de impressão: ${updates.print_dispatch_mode === 'HUB_DIRECT' ? 'Direta via AgilOS-Hub (Sem Ctrl+P)' : 'Navegador (Ctrl+P)'}`);
    }
    if (updates.allow_per_terminal_printer !== undefined && updates.allow_per_terminal_printer !== old.allow_per_terminal_printer) {
      diffs.push(`Escopo de impressora: ${updates.allow_per_terminal_printer ? 'Permite sobrescrita por PC' : 'Única para toda a empresa'}`);
    }
    if (updates.direct_print_on_button_click !== undefined && updates.direct_print_on_button_click !== old.direct_print_on_button_click) {
      diffs.push(`Impressão direta ao clicar em Imprimir: ${updates.direct_print_on_button_click ? 'Sim' : 'Não'}`);
    }
    if (updates.default_printer_mode !== undefined && updates.default_printer_mode !== old.default_printer_mode) {
      diffs.push(`Tipo da impressora padrão: ${updates.default_printer_mode}`);
    }
    if (updates.default_printer_name !== undefined && updates.default_printer_name !== old.default_printer_name) {
      diffs.push(`Impressora padrão (Windows): ${updates.default_printer_name || '(Nenhuma)'}`);
    }
    if (updates.default_printer_host !== undefined && updates.default_printer_host !== old.default_printer_host) {
      diffs.push(`IP da impressora de rede padrão: ${updates.default_printer_host || '(Nenhum)'}`);
    }
    if (updates.printer_font_size !== undefined && updates.printer_font_size !== old.printer_font_size) {
      diffs.push(`Tamanho da fonte de impressão: ${updates.printer_font_size}`);
    }
    if (updates.receipt_copy_1_config !== undefined || updates.receipt_copy_2_config !== undefined) {
      diffs.push(`Configuração individual das vias (1ª e 2ª via) atualizada`);
    }
    if (updates.receipt_style_config !== undefined) {
      diffs.push(`Tipografia e margens do cupom (${updates.receipt_style_config.font_family}, ${updates.receipt_style_config.font_size_px}px) atualizadas`);
    }
    if (updates.cash_register_mode !== undefined && updates.cash_register_mode !== old.cash_register_mode) {
      diffs.push(`Modo de caixa: ${updates.cash_register_mode === 'PER_OPERATOR' ? 'Individual por Operador' : 'Único Compartilhado'}`);
    }
    if (updates.cash_register_policy !== undefined && updates.cash_register_policy !== old.cash_register_policy) {
      diffs.push(`Política de recebimento no caixa: ${updates.cash_register_policy}`);
    }
    if (updates.default_cash_register_float !== undefined && updates.default_cash_register_float !== old.default_cash_register_float) {
      diffs.push(`Fundo de troco padrão: R$ ${Number(updates.default_cash_register_float).toFixed(2)}`);
    }
    if (updates.external_payment_mode !== undefined && updates.external_payment_mode !== old.external_payment_mode) {
      diffs.push(`Modo Somente Operacional (recebimento em outro sistema): ${updates.external_payment_mode ? 'Ativado' : 'Desativado'}`);
    }
    if (updates.require_nfce_on_external_delivery !== undefined && Boolean(updates.require_nfce_on_external_delivery) !== Boolean(old.require_nfce_on_external_delivery)) {
      diffs.push(`Obrigatoriedade de Nº NFC-e na baixa externa: ${updates.require_nfce_on_external_delivery ? 'Obrigatória' : 'Opcional'}`);
    }
    if (
      updates.external_payment_method_mode !== undefined &&
      (updates.external_payment_method_mode || 'NONE') !== (old.external_payment_method_mode || 'NONE')
    ) {
      const modeLabel =
        updates.external_payment_method_mode === 'REQUIRED'
          ? 'Obrigatória'
          : updates.external_payment_method_mode === 'OPTIONAL'
            ? 'Opcional'
            : 'Não solicitar';
      diffs.push(`Forma de pagamento na baixa externa (relatórios): ${modeLabel}`);
    }
    if (updates.service_change_mode !== undefined && updates.service_change_mode !== old.service_change_mode) {
      diffs.push(`Modo de troca de serviços na OS: ${updates.service_change_mode === 'KEEP_CANCELLED' ? 'Manter anterior Cancelado' : 'Substituir diretamente'}`);
    }
    if (updates.waive_verification_if_refilled !== undefined && updates.waive_verification_if_refilled !== old.waive_verification_if_refilled) {
      diffs.push(`Isentar verificação ao adicionar recarga: ${updates.waive_verification_if_refilled ? 'Sim' : 'Não'}`);
    }
    if (updates.default_screen_filters !== undefined) {
      diffs.push('Filtros padrão das telas (Data e Status) atualizados');
    }
    if (updates.sync_operation_mode !== undefined && updates.sync_operation_mode !== old.sync_operation_mode) {
      diffs.push(`Modo de sincronização: ${updates.sync_operation_mode === 'HYBRID_LAN_HUB' ? 'Nível 2 (Híbrido Hub LAN + Nuvem)' : 'Nível 1 (Nuvem + Offline Local)'}`);
      if (typeof window !== 'undefined') {
        this.syncLanHubConnection(tenantId);
      }
    } else if (
      updates.lan_hub_url !== undefined ||
      updates.lan_hub_token !== undefined
    ) {
      diffs.push('Configurações do Hub Local LAN atualizadas');
      if (typeof window !== 'undefined') {
        this.syncLanHubConnection(tenantId);
      }
    }

    this.logAudit({
      tenant_id: tenantId,
      user_name: performedByName || 'Administrador',
      action: 'ALTERACAO_CONFIGURACOES',
      resource: 'settings',
      resource_id: tenantId,
      details: diffs.length > 0
        ? `Alteradas configurações do sistema: ${diffs.join('; ')}`
        : `Atualizadas configurações da empresa`
    });

    return updated;
  }

  private static getLocalUserFilterStorageKey(tenantId: string, userId: string): string {
    return `agilos_user_screen_filters_v1:${tenantId}:${userId}`;
  }

  static getUserScreenFilterPreferences(tenantId: string, userId?: string): ScreenFilterDefaults {
    if (!userId) return {};
    const data = this.getStoreData();
    const profile = (data.profiles || []).find((p: Profile) => p.id === userId && (!p.tenant_id || p.tenant_id === tenantId));
    if (profile?.screen_filter_preferences) {
      return normalizeScreenFilterDefaults(profile.screen_filter_preferences);
    }
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(this.getLocalUserFilterStorageKey(tenantId, userId));
        if (raw) {
          return normalizeScreenFilterDefaults(JSON.parse(raw));
        }
      } catch {
        // ignore storage errors
      }
    }
    return {};
  }

  static getEffectiveScreenFilters(tenantId: string, userId?: string): ResolvedScreenFilters {
    const companyDefaults = this.getSettings(tenantId).default_screen_filters;
    const userDefaults = this.getUserScreenFilterPreferences(tenantId, userId);
    return mergeScreenFilterDefaults(companyDefaults, userDefaults);
  }

  static saveUserScreenFilterPreference<K extends ScreenFilterKey>(
    tenantId: string,
    userId: string,
    screen: K,
    values: NonNullable<ScreenFilterDefaults[K]>
  ): ScreenFilterDefaults {
    const existing = this.getUserScreenFilterPreferences(tenantId, userId);
    const nextPrefs = normalizeScreenFilterDefaults({
      ...existing,
      [screen]: values
    });

    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(this.getLocalUserFilterStorageKey(tenantId, userId), JSON.stringify(nextPrefs));
      } catch {
        // ignore storage errors
      }
    }

    const data = this.getStoreData();
    const idx = (data.profiles || []).findIndex((p: Profile) => p.id === userId);
    if (idx !== -1) {
      data.profiles[idx] = {
        ...data.profiles[idx],
        screen_filter_preferences: nextPrefs
      };
      this.saveStoreData(data);
      this.enqueueOrExecuteMutation({
        table: 'profiles',
        action: 'UPDATE',
        payload: { screen_filter_preferences: nextPrefs },
        matchField: 'id',
        matchValue: userId,
        tenant_id: tenantId
      });
    }

    return nextPrefs;
  }

  static clearUserScreenFilterPreference(
    tenantId: string,
    userId: string,
    screen: ScreenFilterKey
  ): ScreenFilterDefaults {
    const existing = { ...this.getUserScreenFilterPreferences(tenantId, userId) };
    delete existing[screen];
    const nextPrefs = normalizeScreenFilterDefaults(existing);
    const hasAny = Object.keys(nextPrefs).length > 0;

    if (typeof localStorage !== 'undefined') {
      try {
        if (hasAny) {
          localStorage.setItem(this.getLocalUserFilterStorageKey(tenantId, userId), JSON.stringify(nextPrefs));
        } else {
          localStorage.removeItem(this.getLocalUserFilterStorageKey(tenantId, userId));
        }
      } catch {
        // ignore storage errors
      }
    }

    const data = this.getStoreData();
    const idx = (data.profiles || []).findIndex((p: Profile) => p.id === userId);
    if (idx !== -1) {
      data.profiles[idx] = {
        ...data.profiles[idx],
        screen_filter_preferences: hasAny ? nextPrefs : null
      };
      this.saveStoreData(data);
      this.enqueueOrExecuteMutation({
        table: 'profiles',
        action: 'UPDATE',
        payload: { screen_filter_preferences: hasAny ? nextPrefs : null },
        matchField: 'id',
        matchValue: userId,
        tenant_id: tenantId
      });
    }

    return nextPrefs;
  }

  private static getLocalUserA11yStorageKey(tenantId: string, userId: string): string {
    return `agilos_user_a11y_v1:${tenantId}:${userId}`;
  }

  static getUserAccessibilityPreferences(tenantId: string, userId?: string): UserAccessibilityPreferences {
    if (!userId) return normalizeAccessibilityPrefs(null);
    const data = this.getStoreData();
    const profile = (data.profiles || []).find((p: Profile) => p.id === userId && (!p.tenant_id || p.tenant_id === tenantId));
    if (profile?.accessibility_preferences) {
      return normalizeAccessibilityPrefs(profile.accessibility_preferences);
    }
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(this.getLocalUserA11yStorageKey(tenantId, userId));
        if (raw) {
          return normalizeAccessibilityPrefs(JSON.parse(raw));
        }
      } catch {
        // ignore storage errors
      }
    }
    return normalizeAccessibilityPrefs(null);
  }

  static saveUserAccessibilityPreferences(
    tenantId: string,
    userId: string,
    prefs: Partial<UserAccessibilityPreferences>
  ): UserAccessibilityPreferences {
    const current = this.getUserAccessibilityPreferences(tenantId, userId);
    const nextPrefs = normalizeAccessibilityPrefs({ ...current, ...prefs });

    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(this.getLocalUserA11yStorageKey(tenantId, userId), JSON.stringify(nextPrefs));
      } catch {
        // ignore storage errors
      }
    }

    const data = this.getStoreData();
    const idx = (data.profiles || []).findIndex((p: Profile) => p.id === userId);
    if (idx !== -1) {
      data.profiles[idx] = {
        ...data.profiles[idx],
        accessibility_preferences: nextPrefs
      };
      this.saveStoreData(data);
      this.enqueueOrExecuteMutation({
        table: 'profiles',
        action: 'UPDATE',
        payload: { accessibility_preferences: nextPrefs },
        matchField: 'id',
        matchValue: userId,
        tenant_id: tenantId
      });
    }

    applyAccessibilityToDocument(nextPrefs);
    return nextPrefs;
  }

  private static getLocalUserUiStorageKey(tenantId: string, userId: string): string {
    return `agilos_user_ui_v1:${tenantId}:${userId}`;
  }

  static getUserUiPreferences(tenantId: string, userId?: string): UserUiPreferences {
    if (!userId) return normalizeUserUiPreferences(null);
    const data = this.getStoreData();
    const profile = (data.profiles || []).find((p: Profile) => p.id === userId && (!p.tenant_id || p.tenant_id === tenantId));
    if (profile?.ui_preferences) {
      return normalizeUserUiPreferences(profile.ui_preferences);
    }
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(this.getLocalUserUiStorageKey(tenantId, userId));
        if (raw) {
          return normalizeUserUiPreferences(JSON.parse(raw));
        }
      } catch {
        // ignore storage errors
      }
    }
    return normalizeUserUiPreferences(null);
  }

  static saveUserUiPreferences(
    tenantId: string,
    userId: string,
    patch: {
      sidebarMode?: SidebarMode;
      shortcuts?: Partial<Record<ShortcutActionId, string>>;
      tableColumns?: { entradas?: TableColumnConfig; dashboard?: TableColumnConfig };
      dashboardWidgets?: Partial<DashboardWidgetsConfig>;
      kanbanCardLayout?: KanbanCardLayoutConfig | null;
    }
  ): UserUiPreferences {
    const current = this.getUserUiPreferences(tenantId, userId);
    const mergedDashboardWidgets =
      patch.dashboardWidgets !== undefined
        ? {
            hidden: patch.dashboardWidgets.hidden ?? current.dashboardWidgets?.hidden ?? [],
            monthlyRevenueGoal:
              patch.dashboardWidgets.monthlyRevenueGoal !== undefined
                ? patch.dashboardWidgets.monthlyRevenueGoal
                : current.dashboardWidgets?.monthlyRevenueGoal
          }
        : current.dashboardWidgets;
    const mergedKanbanCardLayout =
      patch.kanbanCardLayout === null
        ? undefined
        : patch.kanbanCardLayout !== undefined
          ? patch.kanbanCardLayout
          : current.kanbanCardLayout;
    const mergedRaw = {
      sidebarMode: patch.sidebarMode ?? current.sidebarMode,
      shortcuts: {
        ...current.shortcuts,
        ...(patch.shortcuts || {})
      },
      tableColumns: {
        ...current.tableColumns,
        ...(patch.tableColumns || {})
      },
      ...(mergedDashboardWidgets ? { dashboardWidgets: mergedDashboardWidgets } : {}),
      ...(mergedKanbanCardLayout ? { kanbanCardLayout: mergedKanbanCardLayout } : {})
    };
    const nextPrefs = normalizeUserUiPreferences(mergedRaw);

    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(this.getLocalUserUiStorageKey(tenantId, userId), JSON.stringify(nextPrefs));
      } catch {
        // ignore storage errors
      }
    }

    const data = this.getStoreData();
    const idx = (data.profiles || []).findIndex((p: Profile) => p.id === userId);
    if (idx !== -1) {
      data.profiles[idx] = {
        ...data.profiles[idx],
        ui_preferences: nextPrefs
      };
      this.saveStoreData(data);
      this.enqueueOrExecuteMutation({
        table: 'profiles',
        action: 'UPDATE',
        payload: { ui_preferences: nextPrefs },
        matchField: 'id',
        matchValue: userId,
        tenant_id: tenantId
      });
    } else if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('supreme_store_updated', { detail: data }));
    }

    return nextPrefs;
  }

  static logAudit(log: Omit<AuditLog, 'id' | 'created_at'>): AuditLog {
    const data = this.getStoreData();
    if (!Array.isArray(data.auditLogs)) data.auditLogs = [];
    const newLog: AuditLog = { ...log, id: generateUUID(), created_at: new Date().toISOString() };
    data.auditLogs.unshift(newLog);
    if (data.auditLogs.length > 500) data.auditLogs = data.auditLogs.slice(0, 500);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'audit_logs', action: 'INSERT', payload: newLog, tenant_id: newLog.tenant_id });
    return newLog;
  }

  static getAuditLogs(tenantId?: string): AuditLog[] {
    const data = this.getStoreData();
    const logs: AuditLog[] = data.auditLogs || INITIAL_AUDIT_LOGS;
    return logs.filter(l => !tenantId || !l.tenant_id || l.tenant_id === tenantId);
  }

  static async fetchServiceOrderTimelineAsync(orderId: string): Promise<AuditLog[]> {
    const cleanId = (orderId || '').trim();
    if (!cleanId) return [];
    try {
      const { data, error } = await supabase.rpc('get_service_order_timeline', {
        p_order_id: cleanId
      });
      if (error || !Array.isArray(data)) {
        return [];
      }
      return data.map((row: any) => ({
        id: String(row.id || ''),
        tenant_id: row.tenant_id || undefined,
        user_name: row.user_name || undefined,
        action: String(row.action || ''),
        resource: String(row.resource || ''),
        resource_id: row.resource_id || undefined,
        details: String(row.details || ''),
        created_at: String(row.created_at || new Date().toISOString())
      }));
    } catch {
      return [];
    }
  }

  // ==========================================================================
  // CASH REGISTER & CASH FLOW (Frente de Caixa / PDV)
  // ==========================================================================
  static getPayments(tenantId: string): Payment[] {
    const data = this.getStoreData();
    return (data.payments || []).filter((p: Payment) => p.tenant_id === tenantId);
  }

  static getPaymentsByOrder(orderId: string): Payment[] {
    const data = this.getStoreData();
    const list = (data.payments || []).filter((p: Payment) => p.service_order_id === orderId);
    if (list.length > 0) return list;
    const order = (data.serviceOrders || []).find((o: ServiceOrder) => o.id === orderId);
    return Array.isArray(order?.payments) ? order.payments : [];
  }

  static hasClosedCashRegisterMovementForOrder(tenantId: string, orderId: string): boolean {
    const data = this.getStoreData();
    return (data.cashRegisters || []).some(
      (reg: CashRegisterSession) =>
        reg.tenant_id === tenantId &&
        reg.status === 'FECHADO' &&
        Array.isArray(reg.movements) &&
        reg.movements.some(
          (m: CashRegisterMovement) => m.order_id === orderId && m.type === 'VENDA_ORDEM'
        )
    );
  }

  private static getCashRegisterConfig(tenantId: string): {
    mode: 'SHARED' | 'PER_OPERATOR';
    policy: 'AUTO_OPEN' | 'REQUIRE_OPEN' | 'OPTIONAL' | 'DISABLED';
    defaultFloat: number;
    externalPaymentMode: boolean;
  } {
    const settings = this.getSettings(tenantId);
    return {
      mode: settings.cash_register_mode || 'SHARED',
      policy: settings.cash_register_policy || 'AUTO_OPEN',
      defaultFloat: Number(settings.default_cash_register_float || 0),
      externalPaymentMode: Boolean(settings.external_payment_mode)
    };
  }

  static assertCashRegisterAllowsPayment(tenantId: string, userId?: string): void {
    const { policy, mode, externalPaymentMode } = this.getCashRegisterConfig(tenantId);
    if (policy !== 'REQUIRE_OPEN' || externalPaymentMode) return;
    const active = this.getActiveCashRegister(tenantId, userId);
    if (!active) {
      throw new Error(
        mode === 'PER_OPERATOR'
          ? 'Política da empresa exige que você abra o seu caixa antes de receber pagamentos. Acesse Financeiro / Caixa para abrir.'
          : 'Política da empresa exige Caixa Aberto antes de receber pagamentos. Acesse Financeiro / Caixa para abrir.'
      );
    }
  }

  static getActiveCashRegisters(tenantId: string): CashRegisterSession[] {
    const data = this.getStoreData();
    const registers: CashRegisterSession[] = data.cashRegisters || [];
    return registers.filter(r => r.tenant_id === tenantId && r.status === 'ABERTO');
  }

  static getActiveCashRegister(tenantId: string, userId?: string): CashRegisterSession | null {
    const activeRegisters = this.getActiveCashRegisters(tenantId);
    if (activeRegisters.length === 0) return null;
    const { mode } = this.getCashRegisterConfig(tenantId);
    if (mode === 'PER_OPERATOR' && userId) {
      return activeRegisters.find(r => r.opened_by === userId) || null;
    }
    return activeRegisters[0] || null;
  }

  static getCashRegisterHistory(tenantId: string): CashRegisterSession[] {
    const data = this.getStoreData();
    const registers: CashRegisterSession[] = data.cashRegisters || [];
    return registers
      .filter(r => r.tenant_id === tenantId)
      .sort((a, b) => new Date(b.opened_at).getTime() - new Date(a.opened_at).getTime());
  }

  static openCashRegister(
    tenantId: string,
    initialAmount: number,
    userId: string,
    userName: string,
    notes?: string
  ): CashRegisterSession {
    const data = this.getStoreData();
    if (!Array.isArray(data.cashRegisters)) data.cashRegisters = [];
    const { mode } = this.getCashRegisterConfig(tenantId);

    const existingOpen = data.cashRegisters.find((r: CashRegisterSession) =>
      r.tenant_id === tenantId &&
      r.status === 'ABERTO' &&
      (mode === 'SHARED' || r.opened_by === userId)
    );
    if (existingOpen) {
      throw new Error(
        mode === 'PER_OPERATOR'
          ? `Você já possui um caixa aberto desde ${new Date(existingOpen.opened_at).toLocaleTimeString()}. Feche-o antes de abrir outro.`
          : `Já existe um caixa aberto para esta empresa desde ${new Date(existingOpen.opened_at).toLocaleTimeString()}. Feche o caixa anterior antes de abrir um novo.`
      );
    }

    const newId = generateUUID();
    const movementId = generateUUID();
    const now = new Date().toISOString();

    const openingMovement: CashRegisterMovement = {
      id: movementId,
      tenant_id: tenantId,
      register_id: newId,
      type: 'ABERTURA',
      amount: initialAmount,
      payment_method: 'DINHEIRO',
      description: notes || 'Fundo de troco inicial de abertura de caixa',
      performed_by: userId,
      performed_by_name: userName,
      created_at: now
    };

    const newSession: CashRegisterSession = {
      id: newId,
      tenant_id: tenantId,
      opened_by: userId,
      opened_by_name: userName,
      opened_at: now,
      initial_amount: initialAmount,
      status: 'ABERTO',
      notes,
      movements: [openingMovement]
    };

    data.cashRegisters.push(newSession);
    this.saveStoreData(data);

    const { movements: _movs, ...dbSession } = newSession as any;
    this.enqueueOrExecuteMutation({ table: 'cash_registers', action: 'INSERT', payload: dbSession, tenant_id: tenantId });
    this.enqueueOrExecuteMutation({ table: 'cash_register_movements', action: 'INSERT', payload: openingMovement, tenant_id: tenantId });

    this.logAudit({
      tenant_id: tenantId,
      user_name: userName,
      action: 'CAIXA_ABERTURA',
      resource: 'cash_registers',
      resource_id: newId,
      details: `Abertura de caixa com fundo inicial de R$ ${initialAmount.toFixed(2)} por ${userName} (Modo: ${mode === 'PER_OPERATOR' ? 'Por Operador' : 'Compartilhado'})`
    });

    return newSession;
  }

  static addCashRegisterMovement(
    tenantId: string,
    type: 'SANGRIA' | 'SUPRIMENTO' | 'VENDA_AVULSA',
    amount: number,
    description: string,
    userId: string,
    userName: string,
    paymentMethod: PaymentMethod = 'DINHEIRO',
    registerId?: string
  ): CashRegisterMovement {
    const data = this.getStoreData();
    const { mode } = this.getCashRegisterConfig(tenantId);
    const active = (data.cashRegisters || []).find((r: CashRegisterSession) => {
      if (r.tenant_id !== tenantId || r.status !== 'ABERTO') return false;
      if (registerId) return r.id === registerId;
      if (mode === 'PER_OPERATOR' && userId) return r.opened_by === userId;
      return true;
    });
    if (!active) {
      throw new Error(
        mode === 'PER_OPERATOR'
          ? 'Você não possui um caixa aberto no momento. Abra o seu caixa antes de lançar movimentações.'
          : 'Não há nenhum caixa aberto no momento. Abra o caixa antes de lançar movimentações.'
      );
    }

    if (amount <= 0) {
      throw new Error('O valor da movimentação deve ser maior que zero.');
    }

    const effectiveMethod: PaymentMethod = type === 'VENDA_AVULSA' ? (paymentMethod || 'DINHEIRO') : 'DINHEIRO';

    const movement: CashRegisterMovement = {
      id: generateUUID(),
      tenant_id: tenantId,
      register_id: active.id,
      type,
      amount,
      payment_method: effectiveMethod,
      description,
      performed_by: userId,
      performed_by_name: userName,
      created_at: new Date().toISOString()
    };

    active.movements.push(movement);
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({ table: 'cash_register_movements', action: 'INSERT', payload: movement, tenant_id: tenantId });

    const actionMap = {
      SANGRIA: 'CAIXA_SANGRIA',
      SUPRIMENTO: 'CAIXA_SUPRIMENTO',
      VENDA_AVULSA: 'CAIXA_VENDA_AVULSA'
    } as const;
    const labelMap = {
      SANGRIA: 'Sangria (Retirada)',
      SUPRIMENTO: 'Suprimento (Entrada)',
      VENDA_AVULSA: `Venda Avulsa (${effectiveMethod})`
    } as const;

    this.logAudit({
      tenant_id: tenantId,
      user_name: userName,
      action: actionMap[type],
      resource: 'cash_registers',
      resource_id: active.id,
      details: `${labelMap[type]} de R$ ${amount.toFixed(2)}: ${description}`
    });

    return movement;
  }

  static recordOrderPaymentToCashRegister(
    tenantId: string,
    orderId: string,
    orderNumber: string,
    amount: number,
    paymentMethod: PaymentMethod,
    userId: string,
    userName: string
  ) {
    try {
      const { mode, policy, defaultFloat, externalPaymentMode } = this.getCashRegisterConfig(tenantId);
      if (policy === 'DISABLED' || externalPaymentMode) return;
      let data = this.getStoreData();
      let active = (data.cashRegisters || []).find((r: CashRegisterSession) =>
        r.tenant_id === tenantId &&
        r.status === 'ABERTO' &&
        (mode === 'SHARED' || r.opened_by === userId)
      );

      if (!active) {
        if (policy === 'OPTIONAL') {
          return;
        }
        if (policy === 'REQUIRE_OPEN') {
          throw new Error('Política da empresa exige Caixa Aberto para registrar recebimentos.');
        }
        // AUTO_OPEN (padrão universal): garante que nenhum recebimento de OS fique fora do Financeiro
        const opened = this.openCashRegister(
          tenantId,
          defaultFloat,
          userId,
          userName,
          mode === 'PER_OPERATOR'
            ? `Abertura automática ao registrar recebimento da OS #${orderNumber}`
            : `Abertura automática ao registrar recebimento da OS #${orderNumber} por ${userName}`
        );
        data = this.getStoreData();
        active = (data.cashRegisters || []).find((r: CashRegisterSession) => r.id === opened.id);
        if (!active) return;
      }

      const movement: CashRegisterMovement = {
        id: generateUUID(),
        tenant_id: tenantId,
        register_id: active.id,
        type: 'VENDA_ORDEM',
        amount,
        payment_method: paymentMethod,
        order_id: orderId,
        order_number: orderNumber,
        description: `Recebimento da OS #${orderNumber} (${paymentMethod})`,
        performed_by: userId,
        performed_by_name: userName,
        created_at: new Date().toISOString()
      };

      active.movements.push(movement);
      this.saveStoreData(data, false);
      this.enqueueOrExecuteMutation({ table: 'cash_register_movements', action: 'INSERT', payload: movement, tenant_id: tenantId });
    } catch (e) {
      if (e instanceof Error && e.message.includes('Caixa Aberto')) {
        throw e;
      }
      console.warn('Could not register cash movement for order payment:', e);
    }
  }

  static closeCashRegister(
    tenantId: string,
    countedCash: number,
    userId: string,
    userName: string,
    notes?: string,
    registerId?: string
  ): CashRegisterSession {
    const data = this.getStoreData();
    const { mode } = this.getCashRegisterConfig(tenantId);
    const active = (data.cashRegisters || []).find((r: CashRegisterSession) => {
      if (r.tenant_id !== tenantId || r.status !== 'ABERTO') return false;
      if (registerId) return r.id === registerId;
      if (mode === 'PER_OPERATOR' && userId) return r.opened_by === userId;
      return true;
    });
    if (!active) {
      throw new Error('Nenhum caixa aberto encontrado para fechamento.');
    }

    let calculatedCash = active.initial_amount || 0;
    for (const mov of active.movements) {
      if (mov.type === 'SUPRIMENTO') {
        calculatedCash += mov.amount;
      } else if (mov.type === 'SANGRIA') {
        calculatedCash -= mov.amount;
      } else if ((mov.type === 'VENDA_ORDEM' || mov.type === 'VENDA_AVULSA') && mov.payment_method === 'DINHEIRO') {
        calculatedCash += mov.amount;
      }
    }

    const difference = countedCash - calculatedCash;

    active.status = 'FECHADO';
    active.closed_at = new Date().toISOString();
    active.closed_by = userId;
    active.closed_by_name = userName;
    active.closing_counted_cash = countedCash;
    active.closing_calculated_cash = calculatedCash;
    active.closing_difference = difference;
    if (notes) active.notes = (active.notes ? `${active.notes}\n` : '') + notes;

    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({
      table: 'cash_registers',
      action: 'UPDATE',
      payload: {
        status: 'FECHADO',
        closed_at: active.closed_at,
        closed_by: active.closed_by,
        closed_by_name: active.closed_by_name,
        closing_counted_cash: active.closing_counted_cash,
        closing_calculated_cash: active.closing_calculated_cash,
        closing_difference: active.closing_difference,
        notes: active.notes
      },
      matchField: 'id',
      matchValue: active.id,
      tenant_id: tenantId
    });

    this.logAudit({
      tenant_id: tenantId,
      user_name: userName,
      action: 'CAIXA_FECHAMENTO',
      resource: 'cash_registers',
      resource_id: active.id,
      details: `Fechamento de caixa por ${userName}. Contado: R$ ${countedCash.toFixed(2)}, Calculado: R$ ${calculatedCash.toFixed(2)}, Diferença: R$ ${difference.toFixed(2)}`
    });

    return active;
  }

  static getTenantStats(tenantId: string) {
    const orders = this.getServiceOrders(tenantId);
    const customers = this.getCustomers(tenantId);
    const limits = this.getEffectiveLimits(tenantId);
    const totalRevenue = orders.reduce((acc, o) => acc + (o.paid_amount || 0), 0);
    const totalItems = orders.reduce((acc, o) => acc + (o.items?.length || 0), 0);

    return {
      totalEntries: orders.length,
      totalOrders: orders.length,
      totalItems,
      totalCustomers: customers.length,
      totalRevenue,
      limits
    };
  }

  static getPlatformOverview() {
    const data = this.getStoreData();
    const companies = this.getCompanies();
    const plans = this.getPlans();
    const subscriptions = this.getSubscriptions();
    const profiles = this.getAllProfiles();
    const allOrders: ServiceOrder[] = data.serviceOrders || [];

    const activeCompanies = companies.filter(c => c.is_active !== false).length;
    const pausedCompanies = companies.filter(c => c.is_active === false).length;

    let totalMRR = 0;
    let trialCompanies = 0;
    let paidCompanies = 0;
    let expiredCompanies = 0;

    const planCountMap = new Map<string, { id: string; name: string; code: string; count: number; mrr: number }>();
    plans.forEach(p => {
      planCountMap.set(p.id, { id: p.id, name: p.name, code: p.code, count: 0, mrr: 0 });
    });

    const segmentMap = new Map<string, { key: string; name: string; count: number }>();
    const nowMs = Date.now();

    companies.forEach(c => {
      const limits = this.getEffectiveLimits(c.id);
      const sub = limits.subscription;
      const isExpired = sub?.status === 'EXPIRED' || (sub?.expires_at ? new Date(sub.expires_at).getTime() < nowMs : false);

      if (c.is_active !== false) {
        if (sub?.status === 'TRIAL') {
          trialCompanies++;
        } else {
          totalMRR += limits.finalMonthlyPrice;
          if (limits.finalMonthlyPrice > 0) paidCompanies++;
        }
        if (isExpired) expiredCompanies++;
      }

      const planEntry = planCountMap.get(limits.plan.id) || {
        id: limits.plan.id,
        name: limits.plan.name,
        code: limits.plan.code,
        count: 0,
        mrr: 0
      };
      planEntry.count += 1;
      if (c.is_active !== false && sub?.status !== 'TRIAL') {
        planEntry.mrr += limits.finalMonthlyPrice;
      }
      planCountMap.set(limits.plan.id, planEntry);

      const segKey = c.business_segment || c.active_template_keys?.[0] || 'RECARGA_CARTUCHOS';
      const segName = (BUSINESS_PRESETS as any)[segKey]?.name || segKey;
      const segEntry = segmentMap.get(segKey) || { key: segKey, name: segName, count: 0 };
      segEntry.count += 1;
      segmentMap.set(segKey, segEntry);
    });

    const tenantProfiles = profiles.filter(p => p.role !== 'SUPER_ADMIN' && p.is_active !== false);
    const adminsCount = tenantProfiles.filter(p => p.role === 'ADMINISTRADOR').length;
    const attendantsCount = tenantProfiles.filter(p => p.role === 'ATENDENTE').length;
    const techsCount = tenantProfiles.filter(p => p.role === 'TECNICO').length;
    const onlineUsersCount = profiles.filter(p => Boolean(p.active_session_token)).length;

    const totalOrdersGlobal = allOrders.length;
    const totalItemsGlobal = allOrders.reduce((acc, o) => acc + (o.items?.length || 0), 0);
    const totalGMVGlobal = allOrders.reduce((acc, o) => acc + (o.paid_amount || 0), 0);

    return {
      totalCompanies: companies.length,
      activeCompanies,
      pausedCompanies,
      trialCompanies,
      paidCompanies,
      expiredCompanies,
      totalMRR,
      totalARR: totalMRR * 12,
      arpu: activeCompanies > 0 ? totalMRR / activeCompanies : 0,
      totalUsers: tenantProfiles.length,
      adminsCount,
      attendantsCount,
      techsCount,
      onlineUsersCount,
      plansCount: plans.filter(p => p.is_active !== false).length,
      subscriptionsCount: subscriptions.length,
      totalOrdersGlobal,
      totalItemsGlobal,
      totalGMVGlobal,
      planDistribution: Array.from(planCountMap.values()),
      segmentDistribution: Array.from(segmentMap.values())
    };
  }


  // --------------------------------------------------------------------------
  // AUTHENTICATION & REALTIME HELPERS
  // --------------------------------------------------------------------------
  static authenticate(email: string, pass: string, deviceInfo?: { device?: string; ip?: string }): Profile {
    const data = this.getStoreData();
    const profiles: Profile[] = data.profiles || MOCK_PROFILES;
    const user = profiles.find(p => p.email.toLowerCase().trim() === email.toLowerCase().trim());
    if (!user) throw new Error('E-mail ou senha incorretos.');
    if (user.is_active === false) throw new Error('Este usuário está desativado.');
    // SECURITY: a profile without a stored password must never authenticate.
    if (!user.password || !verifyPassword(pass, user.password)) {
      throw new Error('E-mail ou senha incorretos.');
    }

    // Auto-upgrade legacy plain-text password to salted SHA-256 hash
    if (user.password && !isPasswordHashed(user.password)) {
      const upgradeHash = hashPassword(pass);
      user.password = upgradeHash;
      if (!this.isRemoteAuthBridgeAvailable()) {
        this.enqueueOrExecuteMutation({
          table: 'profiles',
          action: 'UPDATE',
          payload: { password: upgradeHash },
          matchField: 'id',
          matchValue: user.id,
          tenant_id: user.tenant_id
        });
      }
    }

    const sessionToken = generateUUID();
    const sessionDevice = deviceInfo?.device || 'Navegador Web';
    const sessionIp = deviceInfo?.ip || null;
    const sessionAt = new Date().toISOString();

    user.active_session_token = sessionToken;
    user.active_session_device = sessionDevice;
    user.active_session_ip = sessionIp || undefined;
    user.active_session_at = sessionAt;

    const idx = data.profiles.findIndex((p: Profile) => p.id === user.id);
    if (idx !== -1) {
      data.profiles[idx] = { ...user };
      this.saveStoreData(data);
    }

    if (!this.isRemoteAuthBridgeAvailable()) {
      supabase.from('profiles').update({
        active_session_token: sessionToken,
        active_session_device: sessionDevice,
        active_session_ip: sessionIp,
        active_session_at: sessionAt
      }).eq('id', user.id).then();
    }

    this.logAudit({
      tenant_id: user.tenant_id,
      user_name: user.full_name,
      action: 'LOGIN_SUCESSO',
      resource: 'profiles',
      resource_id: user.id,
      details: `Login realizado com sucesso: ${user.full_name} (${user.role}) em [${sessionDevice}]`
    });
    return user;
  }

  static async authenticateAsync(
    email: string,
    pass: string,
    deviceInfo?: { device?: string; ip?: string },
    forceLogin: boolean = false
  ): Promise<{ user: Profile; requiresConfirmation?: boolean; activeDevice?: string; activeAt?: string }> {
    const normalizedEmail = email.toLowerCase().trim();
    let data = this.getStoreData();
    let profiles: Profile[] = data.profiles || MOCK_PROFILES;
    let user = profiles.find(p => p.email.toLowerCase().trim() === normalizedEmail);

    // Primary secure flow: authenticate via agilos-auth Edge Function to receive real Supabase Auth JWT
    const canUseRemoteAuth =
      typeof window !== 'undefined' &&
      Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
      Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) &&
      (typeof navigator === 'undefined' || navigator.onLine !== false);

    if (canUseRemoteAuth) {
      try {
        const bridgeRes = await loginViaAuthBridge({
          email: normalizedEmail,
          password: pass,
          device: deviceInfo?.device || 'Navegador Web',
          force: forceLogin
        });

        if (bridgeRes.requiresConfirmation) {
          return {
            user:
              user ||
              ({
                id: '',
                tenant_id: '',
                full_name: normalizedEmail,
                email: normalizedEmail,
                role: 'ATENDENTE',
                is_active: true,
                created_at: new Date().toISOString()
              } as Profile),
            requiresConfirmation: true,
            activeDevice: bridgeRes.activeDevice || 'Outro Dispositivo/Navegador',
            activeAt: bridgeRes.activeAt || undefined
          };
        }

        if (bridgeRes.ok && bridgeRes.session?.access_token && bridgeRes.user) {
          await supabase.auth.setSession({
            access_token: bridgeRes.session.access_token,
            refresh_token: bridgeRes.session.refresh_token
          });

          if (!Array.isArray(data.profiles)) data.profiles = [];
          const pIdx = data.profiles.findIndex(
            (p: Profile) => p.id === bridgeRes.user!.id || p.email.toLowerCase().trim() === normalizedEmail
          );
          const mergedUser: Profile = {
            ...(pIdx !== -1 ? data.profiles[pIdx] : {}),
            ...bridgeRes.user
          };
          delete mergedUser.password;

          if (pIdx !== -1) {
            data.profiles[pIdx] = mergedUser;
          } else {
            data.profiles.push(mergedUser);
          }

          if (bridgeRes.company) {
            if (!Array.isArray(data.companies)) data.companies = [];
            const compIdx = data.companies.findIndex((c: Company) => c.id === bridgeRes.company!.id);
            if (compIdx !== -1) {
              data.companies[compIdx] = { ...data.companies[compIdx], ...bridgeRes.company };
            } else {
              data.companies.push(bridgeRes.company);
            }
          }

          if (Array.isArray(bridgeRes.plans) && bridgeRes.plans.length > 0) {
            data.plans = bridgeRes.plans.map((p: any) => this.normalizePlan(p));
          }

          if (bridgeRes.subscription && bridgeRes.user.tenant_id) {
            if (!Array.isArray(data.subscriptions)) data.subscriptions = [];
            const subIdx = data.subscriptions.findIndex(
              (s: Subscription) => s.tenant_id === bridgeRes.user!.tenant_id
            );
            if (subIdx !== -1) {
              data.subscriptions[subIdx] = { ...data.subscriptions[subIdx], ...bridgeRes.subscription };
            } else {
              data.subscriptions.push(bridgeRes.subscription);
            }
          }

          if (bridgeRes.settings && bridgeRes.user.tenant_id) {
            data.settings = bridgeRes.settings;
            data.settingsByTenant = {
              ...(data.settingsByTenant || {}),
              [bridgeRes.user.tenant_id]: bridgeRes.settings
            };
          }

          this.saveStoreData(data, true);
          return { user: mergedUser };
        }
      } catch (err: any) {
        if (err instanceof AuthBridgeHttpError && err.status >= 400 && err.status < 500) {
          throw new Error(err.message || 'E-mail ou senha incorretos.');
        }
        if (process.env.NODE_ENV === 'production') {
          throw new Error('Serviço de autenticação indisponível no momento. Tente novamente.');
        }
        // Only fall through to offline local cache in non-production environments
      }
    }

    // If user is not found locally or has no password locally (e.g., fresh browser in production),
    // fetch profile and company from Supabase before rejecting authentication.
    if (!user || !user.password) {
      try {
        const timeoutPromise = new Promise<{ data: null; error: any }>((resolve) =>
          setTimeout(() => resolve({ data: null, error: new Error('timeout') }), 2500)
        );
        const queryPromise = supabase
          .from('profiles')
          .select(PUBLIC_PROFILE_COLUMNS)
          .ilike('email', normalizedEmail)
          .limit(1)
          .maybeSingle();

        const { data: remoteUser, error: remoteError } = await Promise.race([queryPromise, timeoutPromise]);
        if (!remoteError && remoteUser) {
          const safeRemoteUser = sanitizeRemoteProfile(remoteUser as Profile);
          if (!Array.isArray(data.profiles)) data.profiles = [];
          const existingIdx = data.profiles.findIndex((p: Profile) => p.id === safeRemoteUser.id || p.email.toLowerCase().trim() === normalizedEmail);
          if (existingIdx !== -1) {
            data.profiles[existingIdx] = { ...data.profiles[existingIdx], ...safeRemoteUser };
          } else {
            data.profiles.push(safeRemoteUser);
          }

          if (remoteUser.tenant_id) {
            const [{ data: remoteCompany }, { data: remotePlans }, { data: remoteSub }, { data: remoteSettings }] = await Promise.all([
              supabase.from('companies').select('*').eq('id', remoteUser.tenant_id).maybeSingle(),
              supabase.from('plans').select('*').order('monthly_price', { ascending: true }),
              supabase.from('subscriptions').select('*').eq('tenant_id', remoteUser.tenant_id).maybeSingle(),
              supabase.from('company_settings').select('*').eq('tenant_id', remoteUser.tenant_id).maybeSingle()
            ]);

            if (remoteCompany) {
              if (!Array.isArray(data.companies)) data.companies = [];
              const compIdx = data.companies.findIndex((c: Company) => c.id === remoteCompany.id);
              if (compIdx !== -1) {
                data.companies[compIdx] = { ...data.companies[compIdx], ...remoteCompany };
              } else {
                data.companies.push(remoteCompany as Company);
              }
            }

            if (Array.isArray(remotePlans) && remotePlans.length > 0) {
              data.plans = remotePlans.map((p: any) => this.normalizePlan(p));
            }

            if (remoteSub) {
              if (!Array.isArray(data.subscriptions)) data.subscriptions = [];
              const subIdx = data.subscriptions.findIndex((s: Subscription) => s.tenant_id === remoteUser.tenant_id);
              if (subIdx !== -1) {
                data.subscriptions[subIdx] = { ...data.subscriptions[subIdx], ...remoteSub };
              } else {
                data.subscriptions.push(remoteSub as Subscription);
              }
            }

            if (remoteSettings) {
              data.settings = remoteSettings as CompanySettings;
              data.settingsByTenant = {
                ...(data.settingsByTenant || {}),
                [remoteUser.tenant_id]: remoteSettings as CompanySettings
              };
            }
          }

          this.saveStoreData(data, true);
          profiles = data.profiles;
          user = profiles.find(p => p.email.toLowerCase().trim() === normalizedEmail);
        }
      } catch {
        // Offline or network error fallback
      }
    }

    if (!user) throw new Error('E-mail ou senha incorretos.');
    if (user.is_active === false) throw new Error('Este usuário está desativado.');
    if (!user.password || !verifyPassword(pass, user.password)) {
      throw new Error('E-mail ou senha incorretos.');
    }

    // Check remote session on Supabase if not forcing login
    if (!forceLogin) {
      const remote = await this.fetchRemoteProfileSession(user.id);
      const hasActiveSession = Boolean(remote?.active_session_token || user.active_session_token);
      if (hasActiveSession) {
        return {
          user,
          requiresConfirmation: true,
          activeDevice: remote?.active_session_device || user.active_session_device || 'Outro Dispositivo/Navegador',
          activeAt: remote?.active_session_at || user.active_session_at
        };
      }
    }

    const authenticatedUser = this.authenticate(email, pass, deviceInfo);
    try {
      const timeoutPromise = new Promise((resolve) => setTimeout(resolve, 1200));
      const updatePromise = supabase.from('profiles').update({
        active_session_token: authenticatedUser.active_session_token,
        active_session_device: authenticatedUser.active_session_device,
        active_session_ip: authenticatedUser.active_session_ip,
        active_session_at: authenticatedUser.active_session_at
      }).eq('id', authenticatedUser.id);
      await Promise.race([updatePromise, timeoutPromise]);
    } catch (e) {
      console.warn('Failed to sync session token immediately to Supabase:', e);
    }
    return { user: authenticatedUser };
  }

  static async fetchRemoteProfileSession(userId: string): Promise<{ active_session_token?: string | null; is_active?: boolean; inactivity_timeout_minutes?: number; active_session_device?: string; active_session_at?: string } | null> {
    try {
      const timeoutPromise = new Promise<{ data: null; error: any }>((resolve) =>
        setTimeout(() => resolve({ data: null, error: new Error('timeout') }), 1200)
      );

      let data: any = null;
      let error: any = null;

      if (typeof (supabase as any).rpc === 'function') {
        const rpcRes = await Promise.race([
          supabase.rpc('get_my_session_state'),
          timeoutPromise
        ]);
        if (!rpcRes.error && rpcRes.data) {
          data = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
        }
      }

      if (!data) {
        const queryPromise = supabase
          .from('profiles')
          .select('is_active, inactivity_timeout_minutes, active_session_device, active_session_at')
          .eq('id', userId)
          .maybeSingle();
        const fallbackRes = await Promise.race([queryPromise, timeoutPromise]);
        data = fallbackRes.data;
        error = fallbackRes.error;
      }

      if (!error && data) {
        const local = this.getStoreData();
        const idx = (local.profiles || []).findIndex((p: Profile) => p.id === userId);
        if (idx !== -1) {
          let modified = false;
          if (data.active_session_token !== undefined && local.profiles[idx].active_session_token !== (data.active_session_token || undefined)) {
            local.profiles[idx].active_session_token = data.active_session_token || undefined;
            modified = true;
          }
          if (data.is_active !== undefined && local.profiles[idx].is_active !== data.is_active) {
            local.profiles[idx].is_active = data.is_active;
            modified = true;
          }
          if (data.inactivity_timeout_minutes !== undefined && local.profiles[idx].inactivity_timeout_minutes !== data.inactivity_timeout_minutes) {
            local.profiles[idx].inactivity_timeout_minutes = data.inactivity_timeout_minutes;
            modified = true;
          }
          if (modified) {
            this.saveStoreData(local, true);
          }
        }
        return data as any;
      }
    } catch (e) {
      // offline fallback
    }
    return null;
  }

  private static realtimeChannel: any = null;
  private static realtimeDebounceTimer: any = null;
  private static lastSyncedAt = 0;
  private static lastRealtimeTenantId: string | null = null;

  static getLastSyncedAt(): number {
    return this.lastSyncedAt;
  }

  static getLastRealtimeTenantId(): string | null {
    return this.lastRealtimeTenantId;
  }

  static resolveActiveTenantId(): string | null {
    if (typeof window === 'undefined') {
      return this.lastRealtimeTenantId || null;
    }

    try {
      const impersonated = window.sessionStorage?.getItem('supreme_impersonated_tenant_v1');
      if (impersonated && impersonated.trim()) {
        return impersonated.trim();
      }
    } catch {}

    if (this.lastRealtimeTenantId && this.lastRealtimeTenantId.trim()) {
      return this.lastRealtimeTenantId.trim();
    }

    try {
      const rawAuth = window.localStorage?.getItem('supreme_auth_user_v1');
      if (rawAuth) {
        const parsed = JSON.parse(rawAuth);
        if (parsed && parsed.role !== 'SUPER_ADMIN' && typeof parsed.tenant_id === 'string' && parsed.tenant_id.trim()) {
          return parsed.tenant_id.trim();
        }
      }
    } catch {}

    return null;
  }

  private static scheduleRealtimeSync(tenantId: string) {
    if (typeof window === 'undefined') return;
    if (this.realtimeDebounceTimer) {
      clearTimeout(this.realtimeDebounceTimer);
    }
    this.realtimeDebounceTimer = setTimeout(() => {
      this.realtimeDebounceTimer = null;
      this.syncFromSupabase(tenantId);
    }, 400);
  }

  private static upsertById<T extends { id: string }>(list: T[], item: T): T[] {
    const idx = list.findIndex(x => x.id === item.id);
    if (idx === -1) return [item, ...list];
    const copy = list.slice();
    copy[idx] = { ...copy[idx], ...item };
    return copy;
  }

  static applyLanMutationEvent(tenantId: string, event: LanMutationEvent) {
    try {
      const { mutation, entitySnapshot } = event || {};
      if (!mutation) return;
      if (mutation.tenant_id && mutation.tenant_id !== tenantId) return;
      if (mutation.payload?.tenant_id && mutation.payload.tenant_id !== tenantId) return;
      const data = this.getStoreData();
      let changed = false;

      if (entitySnapshot?.serviceOrder && entitySnapshot.serviceOrder.tenant_id === tenantId) {
        data.serviceOrders = this.upsertById(data.serviceOrders || [], entitySnapshot.serviceOrder);
        changed = true;
      } else if (mutation.table === 'service_orders' && mutation.action === 'DELETE' && mutation.matchValue) {
        const target = (data.serviceOrders || []).find((o: ServiceOrder) => o.id === mutation.matchValue);
        if (!target || target.tenant_id === tenantId) {
          this.recordDeletedOrderId(mutation.matchValue);
          const beforeOrders = (data.serviceOrders || []).length;
          const beforePayments = (data.payments || []).length;
          data.serviceOrders = (data.serviceOrders || []).filter(
            (o: ServiceOrder) => !(o.id === mutation.matchValue && o.tenant_id === tenantId)
          );
          data.payments = (data.payments || []).filter(
            (p: Payment) => !(p.service_order_id === mutation.matchValue && p.tenant_id === tenantId)
          );
          if (data.serviceOrders.length !== beforeOrders || data.payments.length !== beforePayments) {
            changed = true;
          }
        }
      } else if (mutation.table === 'service_orders' && mutation.action === 'UPDATE' && mutation.matchValue) {
        const idx = (data.serviceOrders || []).findIndex(
          (o: ServiceOrder) => o.id === mutation.matchValue && o.tenant_id === tenantId
        );
        if (idx !== -1) {
          data.serviceOrders[idx] = { ...data.serviceOrders[idx], ...(mutation.payload || {}) };
          changed = true;
        }
      } else if (mutation.table === 'service_order_items' && mutation.action === 'UPDATE' && mutation.matchValue) {
        for (const order of (data.serviceOrders || [])) {
          if (order.tenant_id !== tenantId) continue;
          const itemIdx = (order.items || []).findIndex((it: ServiceOrderItem) => it.id === mutation.matchValue);
          if (itemIdx !== -1) {
            order.items[itemIdx] = { ...order.items[itemIdx], ...(mutation.payload || {}) };
            changed = true;
            break;
          }
        }
      }

      if (entitySnapshot?.customer && entitySnapshot.customer.tenant_id === tenantId) {
        data.customers = this.upsertById(data.customers || [], entitySnapshot.customer);
        changed = true;
      }
      if (entitySnapshot?.payment && entitySnapshot.payment.tenant_id === tenantId) {
        data.payments = this.upsertById(data.payments || [], entitySnapshot.payment);
        changed = true;
      }
      if (entitySnapshot?.cashRegister && entitySnapshot.cashRegister.tenant_id === tenantId) {
        data.cashRegisters = this.upsertById(data.cashRegisters || [], entitySnapshot.cashRegister);
        changed = true;
      }

      if (changed) {
        this.saveStoreData(data, true);
      }
    } catch (e) {
      console.warn('Error applying LAN mutation event:', e);
    }
  }

  static applyLanSnapshot(tenantId: string, statePayload: any) {
    try {
      const snap = statePayload?.snapshot;
      if (!snap) return;
      const data = this.getStoreData();
      let changed = false;

      const deletedIds = this.getDeletedOrderIds();
      if (Array.isArray(statePayload?.recentMutations)) {
        for (const ev of statePayload.recentMutations) {
          const mut = ev?.mutation;
          if (mut?.table === 'service_orders' && mut?.action === 'DELETE' && mut?.matchValue) {
            deletedIds.add(mut.matchValue);
            this.recordDeletedOrderId(mut.matchValue);
          }
        }
      }

      if (deletedIds.size > 0) {
        const prevOrdersLen = (data.serviceOrders || []).length;
        const prevPaymentsLen = (data.payments || []).length;
        data.serviceOrders = (data.serviceOrders || []).filter((o: ServiceOrder) => !deletedIds.has(o.id));
        data.payments = (data.payments || []).filter((p: Payment) => !deletedIds.has(p.service_order_id));
        if (data.serviceOrders.length !== prevOrdersLen || data.payments.length !== prevPaymentsLen) {
          changed = true;
        }
      }

      if (Array.isArray(snap.serviceOrders) && snap.serviceOrders.length > 0) {
        let orders: ServiceOrder[] = data.serviceOrders || [];
        for (const remoteOrder of snap.serviceOrders) {
          if (remoteOrder.tenant_id === tenantId && !deletedIds.has(remoteOrder.id)) {
            const existing = orders.find(o => o.id === remoteOrder.id);
            if (!existing || new Date(remoteOrder.updated_at || 0).getTime() >= new Date(existing.updated_at || 0).getTime()) {
              orders = this.upsertById(orders, remoteOrder);
              changed = true;
            }
          }
        }
        data.serviceOrders = orders;
      }

      if (Array.isArray(snap.customers) && snap.customers.length > 0) {
        let customers: Customer[] = data.customers || [];
        for (const c of snap.customers) {
          if (c.tenant_id === tenantId && !customers.some(x => x.id === c.id)) {
            customers = [c, ...customers];
            changed = true;
          }
        }
        data.customers = customers;
      }

      if (Array.isArray(snap.payments) && snap.payments.length > 0) {
        let payments: Payment[] = data.payments || [];
        for (const p of snap.payments) {
          if (p.tenant_id === tenantId && !deletedIds.has(p.service_order_id) && !payments.some(x => x.id === p.id)) {
            payments = [...payments, p];
            changed = true;
          }
        }
        data.payments = payments;
      }

      if (Array.isArray(snap.cashRegisters) && snap.cashRegisters.length > 0) {
        let regs: CashRegisterSession[] = data.cashRegisters || [];
        for (const r of snap.cashRegisters) {
          if (r.tenant_id === tenantId) {
            regs = this.upsertById(regs, r);
            changed = true;
          }
        }
        data.cashRegisters = regs;
      }

      if (changed) {
        this.saveStoreData(data, true);
      }
    } catch (e) {
      console.warn('Error applying LAN snapshot:', e);
    }
  }

  static syncLanHubConnection(tenantId: string) {
    if (typeof window === 'undefined') return;
    const settings = this.getSettings(tenantId);
    if (settings.sync_operation_mode !== 'HYBRID_LAN_HUB') {
      lanHubClient.disconnect();
      this.notifySyncStatus();
      return;
    }

    const effectiveUrl = resolveEffectiveHubUrl(settings.lan_hub_url);
    if (!effectiveUrl) {
      lanHubClient.disconnect();
      this.notifySyncStatus();
      return;
    }

    lanHubClient.connect(
      effectiveUrl,
      settings.lan_hub_token || '',
      tenantId,
      (ev) => this.applyLanMutationEvent(tenantId, ev),
      (snap) => this.applyLanSnapshot(tenantId, snap),
      () => this.notifySyncStatus()
    );
  }

  static async syncFromSupabase(tenantId?: string) {
    try {
      // 0. Flush pending offline mutations FIRST so remote SELECTs reflect this terminal's changes
      // and any order-number collisions are resolved before merging cloud state
      await this.flushOfflineQueue();

      // 1. Fetch Companies
      const { data: companiesData } = await supabase.from('companies').select('*');

      // 2. Fetch Profiles (explicit public columns only — never pull password or session tokens)
      const { data: profilesData } = await supabase
        .from('profiles')
        .select(PUBLIC_PROFILE_COLUMNS);

      // 3. Fetch Plans, Subscriptions & Global Platform Settings
      const { data: plansData } = await supabase
        .from('plans')
        .select('*')
        .order('monthly_price', { ascending: true });
      const { data: subsData } = await supabase.from('subscriptions').select('*');
      const { data: platformSettingsData } = await supabase
        .from('platform_settings')
        .select('*')
        .eq('id', 'global')
        .maybeSingle();

      // 4. Target tenant
      const activeTenant = this.resolveActiveTenantId();
      const targetTenant = tenantId || activeTenant || (companiesData && companiesData[0]?.id) || MOCK_COMPANY_SUPREME.id;

      // Fallback automático: aplica reajustes de preço cujo horário agendado já venceu antes de puxar catálogo
      try {
        await supabase.rpc('apply_due_price_adjustments_for_tenant', { p_tenant_id: targetTenant });
      } catch {}

      // 5. Fetch Settings
      const { data: settingsData } = await supabase
        .from('company_settings')
        .select('*')
        .eq('tenant_id', targetTenant);

      // 5b. Fetch Permission Groups
      const { data: permGroupsData } = await supabase
        .from('permission_groups')
        .select('*')
        .eq('tenant_id', targetTenant);

      // 6. Fetch Customers
      const { data: customersData } = await supabase
        .from('customers')
        .select('*')
        .eq('tenant_id', targetTenant)
        .is('deleted_at', null);

      // 7. Fetch Categories, Brands, Models, Services, Workflow
      const { data: categoriesData } = await supabase
        .from('item_categories')
        .select('*')
        .or(`tenant_id.eq.${targetTenant},is_system.eq.true`);

      const { data: brandsData } = await supabase
        .from('brands')
        .select('*')
        .or(`tenant_id.eq.${targetTenant},is_system.eq.true`);

      const { data: modelsData } = await supabase
        .from('item_models')
        .select('*')
        .eq('tenant_id', targetTenant);

      const { data: servicesData } = await supabase
        .from('services')
        .select('*')
        .eq('tenant_id', targetTenant);

      const { data: scheduledPriceAdjustmentsData } = await supabase
        .from('scheduled_price_adjustments')
        .select('*')
        .eq('tenant_id', targetTenant)
        .order('scheduled_for', { ascending: false });

      const { data: workflowStatesData } = await supabase
        .from('workflow_states')
        .select('*')
        .eq('tenant_id', targetTenant)
        .order('sort_order', { ascending: true });

      // 8. Fetch Service Orders with items, item services, payments
      const { data: ordersData } = await supabase
        .from('service_orders')
        .select('*')
        .eq('tenant_id', targetTenant)
        .order('created_at', { ascending: false });

      const { data: orderItemsData } = await supabase
        .from('service_order_items')
        .select('*')
        .eq('tenant_id', targetTenant);

      const { data: itemServicesData } = await supabase
        .from('service_order_item_services')
        .select('*')
        .eq('tenant_id', targetTenant);

      const { data: paymentsData } = await supabase
        .from('payments')
        .select('*')
        .eq('tenant_id', targetTenant);

      const { data: auditLogsData } = await supabase
        .from('audit_logs')
        .select('*')
        .eq('tenant_id', targetTenant)
        .order('created_at', { ascending: false })
        .limit(100);

      // 9. Fetch Cash Registers & Movements
      const { data: cashRegistersData } = await supabase
        .from('cash_registers')
        .select('*')
        .eq('tenant_id', targetTenant)
        .order('opened_at', { ascending: false });

      const { data: cashMovementsData } = await supabase
        .from('cash_register_movements')
        .select('*')
        .eq('tenant_id', targetTenant)
        .order('created_at', { ascending: true });

      const assembledCashRegisters: CashRegisterSession[] = (cashRegistersData || []).map(reg => ({
        ...reg,
        movements: (cashMovementsData || []).filter(m => m.register_id === reg.id)
      }));

      // Merge items & services into orders
      const profilesById = new Map<string, Profile>((profilesData || []).map((p: Profile) => [p.id, p]));
      const servicesById = new Map<string, Service>((servicesData || []).map((s: Service) => [s.id, s]));

      const assembledOrders: ServiceOrder[] = (ordersData || []).map(o => {
        const items = (orderItemsData || [])
          .filter(it => it.service_order_id === o.id)
          .map(it => {
            const srvs = (itemServicesData || [])
              .filter(s => s.service_order_item_id === it.id)
              .map(s => ({
                ...s,
                service_name: s.service_name || servicesById.get(s.service_id)?.name || 'Serviço',
                is_courtesy: Boolean(s.is_courtesy || s.field_data?.is_courtesy)
              }));
            const modelObj = (modelsData || []).find(m => m.id === it.model_id);
            const resolvedTechName =
              it.assigned_technician_name ||
              (it.assigned_technician_id ? profilesById.get(it.assigned_technician_id)?.full_name : undefined);
            return {
              ...it,
              assigned_technician_name: resolvedTechName,
              order_number: o.order_number,
              quality_review: it.custom_field_values?.quality_review || it.quality_review,
              model: modelObj,
              services: srvs
            };
          });

        const cust = (customersData || []).find(c => c.id === o.customer_id);
        const firstAssignedItem = items.find(it => Boolean(it.assigned_technician_id));
        const resolvedOrderTechId = o.assigned_technician_id || firstAssignedItem?.assigned_technician_id;
        const resolvedOrderTechName =
          o.assigned_technician_name ||
          (resolvedOrderTechId ? profilesById.get(resolvedOrderTechId)?.full_name : undefined) ||
          items.find(it => it.assigned_technician_name)?.assigned_technician_name;
        const resolvedOpenedByName =
          o.opened_by_name || (o.opened_by ? profilesById.get(o.opened_by)?.full_name : undefined);

        return {
          ...o,
          assigned_technician_id: resolvedOrderTechId,
          assigned_technician_name: resolvedOrderTechName,
          opened_by_name: resolvedOpenedByName,
          customer: cust,
          items
        };
      });

      // Update store preserving ONLY genuinely pending local offline/conflict entries cleanly
      const pendingQueue = this.getOfflineQueue();
      const pendingInsertOrderIds = new Set(
        pendingQueue
          .filter(q => q.table === 'service_orders' && (q.action === 'INSERT' || q.action === 'UPSERT'))
          .map(q => q.payload?.id)
          .filter(Boolean)
      );
      const pendingDeleteOrderIds = new Set(
        pendingQueue
          .filter(q => q.table === 'service_orders' && q.action === 'DELETE')
          .map(q => q.matchValue || q.payload?.id)
          .filter(Boolean)
      );
      const pendingOrderIds = new Set(
        pendingQueue
          .filter(q => (q.table === 'service_orders' || q.table === 'service_order_items') && q.action !== 'DELETE')
          .map(q => q.payload?.id || q.matchValue || q.payload?.service_order_id)
          .filter(Boolean)
      );
      const pendingInsertCustomerIds = new Set(
        pendingQueue
          .filter(q => q.table === 'customers' && (q.action === 'INSERT' || q.action === 'UPSERT'))
          .map(q => q.payload?.id)
          .filter(Boolean)
      );
      const pendingCustomerIds = new Set(
        pendingQueue.filter(q => q.table === 'customers').map(q => q.payload?.id || q.matchValue).filter(Boolean)
      );
      const pendingInsertPaymentIds = new Set(
        pendingQueue
          .filter(q => q.table === 'payments' && (q.action === 'INSERT' || q.action === 'UPSERT'))
          .map(q => q.payload?.id)
          .filter(Boolean)
      );
      const pendingModelIds = new Set(
        pendingQueue.filter(q => q.table === 'item_models').map(q => q.payload?.id || q.matchValue).filter(Boolean)
      );
      const pendingAdjustmentIds = new Set(
        pendingQueue
          .filter(q => q.table === 'scheduled_price_adjustments')
          .map(q => q.payload?.id || q.matchValue)
          .filter(Boolean)
      );
      const pendingSettingsTenants = new Set(
        pendingQueue
          .filter(q => q.table === 'company_settings')
          .map(q => q.tenant_id || q.payload?.tenant_id)
          .filter(Boolean)
      );

      const current = this.getStoreData();
      if (companiesData && companiesData.length > 0) current.companies = companiesData;
      if (profilesData && profilesData.length > 0) {
        current.profiles = profilesData.map((p: any) => sanitizeRemoteProfile(p));
      }
      if (plansData && plansData.length > 0) current.plans = plansData.map(p => this.normalizePlan(p));
      if (subsData && subsData.length > 0) current.subscriptions = subsData;
      if (platformSettingsData) current.platformSettings = { ...DEFAULT_PLATFORM_SETTINGS, ...platformSettingsData };
      if (settingsData && settingsData.length > 0 && !pendingSettingsTenants.has(targetTenant)) {
        const syncedSettings = settingsData[0] as CompanySettings;
        current.settingsByTenant = {
          ...(current.settingsByTenant || {}),
          [targetTenant]: syncedSettings
        };
        if (!activeTenant || activeTenant === targetTenant || !current.settings?.tenant_id || current.settings.tenant_id === targetTenant) {
          current.settings = syncedSettings;
        }
      }
      if (permGroupsData && permGroupsData.length > 0) current.permissionGroups = permGroupsData;

      // Merge customers preserving locally created offline ones & pending local updates
      const localCustomerMap = new Map<string, Customer>((current.customers || []).map((c: Customer) => [c.id, c]));
      const remoteCustIds = new Set((customersData || []).map(c => c.id));
      const localOnlyCustomers = (current.customers || []).filter((c: Customer) => !remoteCustIds.has(c.id));
      const mergedRemoteCustomers = (customersData || []).map(c =>
        pendingCustomerIds.has(c.id) && localCustomerMap.has(c.id) ? localCustomerMap.get(c.id)! : c
      );
      current.customers = [...localOnlyCustomers, ...mergedRemoteCustomers];

      if (Array.isArray(categoriesData)) current.categories = categoriesData;
      if (Array.isArray(brandsData)) current.brands = brandsData;
      if (Array.isArray(modelsData)) {
        const localModelMap = new Map<string, ItemModel>((current.models || []).map((m: ItemModel) => [m.id, m]));
        const remoteModelIds = new Set(modelsData.map((m: ItemModel) => m.id));
        const localOnlyModels = (current.models || []).filter(
          (m: ItemModel) => !remoteModelIds.has(m.id) && pendingModelIds.has(m.id)
        );
        const mergedRemoteModels = modelsData.map((m: ItemModel) =>
          pendingModelIds.has(m.id) && localModelMap.has(m.id) ? localModelMap.get(m.id)! : m
        );
        current.models = [...localOnlyModels, ...mergedRemoteModels];
      }
      if (Array.isArray(servicesData)) current.services = servicesData;
      if (Array.isArray(scheduledPriceAdjustmentsData)) {
        const otherTenantAdjustments = (current.scheduledPriceAdjustments || []).filter(
          (b: ScheduledPriceAdjustment) => b.tenant_id && b.tenant_id !== targetTenant
        );
        const localMap = new Map<string, ScheduledPriceAdjustment>(
          (current.scheduledPriceAdjustments || [])
            .filter((b: ScheduledPriceAdjustment) => b.tenant_id === targetTenant)
            .map((b: ScheduledPriceAdjustment) => [b.id, b])
        );
        const remoteIds = new Set(scheduledPriceAdjustmentsData.map((b: ScheduledPriceAdjustment) => b.id));
        const localPendingOnly = (current.scheduledPriceAdjustments || []).filter(
          (b: ScheduledPriceAdjustment) =>
            b.tenant_id === targetTenant && !remoteIds.has(b.id) && pendingAdjustmentIds.has(b.id)
        );
        const mergedRemote = scheduledPriceAdjustmentsData.map((b: ScheduledPriceAdjustment) =>
          pendingAdjustmentIds.has(b.id) && localMap.has(b.id) ? localMap.get(b.id)! : b
        );
        current.scheduledPriceAdjustments = [...otherTenantAdjustments, ...localPendingOnly, ...mergedRemote];
      }
      if (workflowStatesData && workflowStatesData.length > 0) {
        const otherStates = (current.workflowStates || []).filter((s: WorkflowState) => s.tenant_id && s.tenant_id !== targetTenant);
        current.workflowStates = [...otherStates, ...workflowStatesData];
      }

      // Merge orders: purge any local order absent from Supabase unless it is a pending offline INSERT
      const deletedTombstoneIds = this.getDeletedOrderIds();
      const localOrderMap = new Map<string, ServiceOrder>((current.serviceOrders || []).map((o: ServiceOrder) => [o.id, o]));
      const remoteOrderIds = new Set(assembledOrders.map(o => o.id));
      const purgedOrderIds = new Set<string>([
        ...pendingDeleteOrderIds,
        ...deletedTombstoneIds,
        ...(current.serviceOrders || [])
          .filter((o: ServiceOrder) => o.tenant_id === targetTenant && !remoteOrderIds.has(o.id) && !pendingInsertOrderIds.has(o.id))
          .map((o: ServiceOrder) => o.id)
      ]);
      const localOnlyOrders = (current.serviceOrders || []).filter((o: ServiceOrder) => {
        if (o.tenant_id !== targetTenant) return true;
        if (remoteOrderIds.has(o.id) || pendingDeleteOrderIds.has(o.id) || deletedTombstoneIds.has(o.id)) return false;
        return pendingInsertOrderIds.has(o.id);
      });
      const mergedRemoteOrders = assembledOrders
        .filter(o => !pendingDeleteOrderIds.has(o.id))
        .map(o => (pendingOrderIds.has(o.id) && localOrderMap.has(o.id) ? localOrderMap.get(o.id)! : o));
      current.serviceOrders = [...localOnlyOrders, ...mergedRemoteOrders];

      // Merge payments: preserve local pending payments while purging payments linked to deleted/purged orders
      const remotePayIds = new Set((paymentsData || []).map(p => p.id));
      const localOnlyPayments = (current.payments || []).filter((p: Payment) => {
        if (remotePayIds.has(p.id)) return false;
        if (p.service_order_id && purgedOrderIds.has(p.service_order_id)) return false;
        return true;
      });
      current.payments = [
        ...localOnlyPayments,
        ...(paymentsData || []).filter((p: Payment) => !pendingDeleteOrderIds.has(p.service_order_id))
      ];

      current.auditLogs = auditLogsData || [];

      if (assembledCashRegisters.length > 0) {
        const localRegMap = new Map<string, CashRegisterSession>(
          (current.cashRegisters || []).map((r: CashRegisterSession) => [r.id, r])
        );
        const remoteRegIds = new Set(assembledCashRegisters.map(r => r.id));
        const localOnlyRegs = (current.cashRegisters || []).filter((r: CashRegisterSession) => !remoteRegIds.has(r.id));
        const mergedRemoteRegs = assembledCashRegisters.map(remoteReg => {
          const localReg = localRegMap.get(remoteReg.id);
          if (!localReg) return remoteReg;
          const remoteMovIds = new Set((remoteReg.movements || []).map(m => m.id));
          const localOnlyMovs = (localReg.movements || []).filter(m => !remoteMovIds.has(m.id));
          return {
            ...remoteReg,
            movements: [...(remoteReg.movements || []), ...localOnlyMovs]
          };
        });
        current.cashRegisters = [...localOnlyRegs, ...mergedRemoteRegs];
      }

      const reconciledOrders = this.reconcileOrdersForTenant(current, targetTenant);
      this.saveStoreData(current, true);
      for (const ord of reconciledOrders) {
        this.enqueueOrExecuteMutation({
          table: 'service_orders',
          action: 'UPDATE',
          payload: { status: ord.status, updated_at: ord.updated_at },
          matchField: 'id',
          matchValue: ord.id,
          tenant_id: targetTenant
        });
      }
      if (current.settings?.sync_operation_mode === 'HYBRID_LAN_HUB') {
        this.syncLanHubConnection(targetTenant);
        lanHubClient.pushSnapshot({
          serviceOrders: current.serviceOrders.filter((o: ServiceOrder) => o.tenant_id === targetTenant),
          customers: current.customers.filter((c: Customer) => c.tenant_id === targetTenant),
          payments: current.payments.filter((p: Payment) => p.tenant_id === targetTenant),
          cashRegisters: (current.cashRegisters || []).filter((r: CashRegisterSession) => r.tenant_id === targetTenant)
        }).catch(() => {});
      }
      this.lastSyncedAt = Date.now();
      this.notifySyncStatus();
      return current;
    } catch (err) {
      console.error('Error during syncFromSupabase:', err);
    }
  }

  static logLogout(user: Profile) {
    const data = this.getStoreData();
    const idx = (data.profiles || []).findIndex((p: Profile) => p.id === user.id);
    if (idx !== -1) {
      data.profiles[idx].active_session_token = undefined;
      data.profiles[idx].active_session_device = undefined;
      data.profiles[idx].active_session_ip = undefined;
      data.profiles[idx].active_session_at = undefined;
      this.saveStoreData(data);
    }

    supabase.from('profiles').update({
      active_session_token: null,
      active_session_device: null,
      active_session_ip: null,
      active_session_at: null
    }).eq('id', user.id).then();

    this.logAudit({
      tenant_id: user.tenant_id,
      user_name: user.full_name,
      action: 'LOGOUT',
      resource: 'profiles',
      resource_id: user.id,
      details: `Logout de sessão: ${user.full_name}`
    });
  }

  static toggleCompanyStatus(companyId: string, performedByName?: string) {
    const data = this.getStoreData();
    const comp = data.companies.find((c: Company) => c.id === companyId);
    if (!comp) throw new Error('Empresa não encontrada.');
    comp.is_active = comp.is_active === false ? true : false;
    this.saveStoreData(data);
    this.enqueueOrExecuteMutation({
      table: 'companies',
      action: 'UPDATE',
      payload: { is_active: comp.is_active, updated_at: new Date().toISOString() },
      matchField: 'id',
      matchValue: companyId
    });
    this.logAudit({
      tenant_id: companyId,
      user_name: performedByName || 'Super Administrador',
      action: 'STATUS_EMPRESA',
      resource: 'companies',
      resource_id: companyId,
      details: `Status da empresa "${comp.trade_name}" alterado para ${comp.is_active ? 'ATIVA' : 'SUSPENSA'}`
    });
    return comp;
  }

  static getEntryByToken(token: string) {
    return this.getServiceOrderByTrackingToken(token);
  }

  static async getEntryByTokenAsync(token: string, preferRemote: boolean = false) {
    return this.fetchRemoteServiceOrderByTrackingToken(token, preferRemote);
  }

  static initRealtime(tenantId: string) {
    if (typeof window === 'undefined') return;
    this.lastRealtimeTenantId = tenantId;
    if (this.realtimeChannel) {
      supabase.removeChannel(this.realtimeChannel);
      this.realtimeChannel = null;
    }

    try {
      let channel = supabase.channel(`realtime:${tenantId}`);

      const tenantScopedTables = [
        'service_orders',
        'service_order_items',
        'service_order_item_services',
        'customers',
        'payments',
        'cash_registers',
        'cash_register_movements',
        'item_models',
        'services',
        'scheduled_price_adjustments',
        'item_categories',
        'brands',
        'workflow_states',
        'company_settings',
        'permission_groups'
      ];

      for (const table of tenantScopedTables) {
        if (table === 'service_orders') {
          channel = channel.on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'service_orders' },
            (payload: any) => {
              if (payload?.eventType === 'DELETE') {
                const deletedId = payload?.old?.id;
                if (deletedId) {
                  this.recordDeletedOrderId(deletedId);
                  const data = this.getStoreData();
                  const prevLen = (data.serviceOrders || []).length;
                  data.serviceOrders = (data.serviceOrders || []).filter((o: ServiceOrder) => o.id !== deletedId);
                  data.payments = (data.payments || []).filter((p: Payment) => p.service_order_id !== deletedId);
                  if (data.serviceOrders.length !== prevLen) {
                    this.saveStoreData(data, true);
                  }
                }
                this.scheduleRealtimeSync(tenantId);
                return;
              }
              if (payload?.new?.tenant_id && payload.new.tenant_id !== tenantId) return;
              this.scheduleRealtimeSync(tenantId);
            }
          );
          continue;
        }
        channel = channel.on(
          'postgres_changes',
          { event: '*', schema: 'public', table, filter: `tenant_id=eq.${tenantId}` },
          () => {
            this.scheduleRealtimeSync(tenantId);
          }
        );
      }

      channel = channel
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'companies', filter: `id=eq.${tenantId}` },
          () => {
            this.scheduleRealtimeSync(tenantId);
          }
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, (payload: any) => {
          if (payload.new && payload.new.id) {
            const safeNew = sanitizeRemoteProfile(payload.new);
            const data = this.getStoreData();
            const idx = (data.profiles || []).findIndex((p: Profile) => p.id === safeNew.id);
            if (idx !== -1) {
              data.profiles[idx] = { ...data.profiles[idx], ...safeNew };
              this.saveStoreData(data, true);
            }
          }
          this.scheduleRealtimeSync(tenantId);
        });

      this.realtimeChannel = channel.subscribe();

      this.syncLanHubConnection(tenantId);
    } catch (e) {
      console.warn('Realtime subscription not supported in current environment:', e);
    }
  }

  // --------------------------------------------------------------------------
  // BACKWARD-COMPATIBILITY METHOD ALIASES (Clean Transition)
  // --------------------------------------------------------------------------
  static getEntries(tenantId: string) { return this.getServiceOrders(tenantId); }
  static getEntryById(id: string) { return this.getServiceOrderById(id); }
  static getCartridges(tenantId: string): ServiceOrderItem[] {
    const data = this.getStoreData();
    const profileMap = new Map<string, string>(
      (data.profiles || []).map((p: Profile) => [p.id, p.full_name])
    );
    const serviceMap = new Map<string, string>(
      (data.services || []).map((s: Service) => [s.id, s.name])
    );
    const orders = this.getServiceOrders(tenantId);
    const allItems: ServiceOrderItem[] = [];
    orders.forEach(o => {
      (o.items || []).forEach(it => {
        const resolvedTechName =
          it.assigned_technician_name ||
          (it.assigned_technician_id ? profileMap.get(it.assigned_technician_id) : undefined);
        const resolvedServices = (it.services || []).map(srv => ({
          ...srv,
          service_name:
            srv.service_name && srv.service_name !== 'Serviço'
              ? srv.service_name
              : serviceMap.get(srv.service_id) || srv.service_name || 'Serviço'
        }));
        allItems.push({
          ...it,
          assigned_technician_name: resolvedTechName,
          services: resolvedServices,
          order_number: o.order_number,
          order_notes: o.notes,
          order_expected_at: o.expected_at,
          order_opened_at: o.opened_at,
          customer_name: o.customer?.name,
          customer: o.customer
        });
      });
    });
    return allItems;
  }
  static getServicePrices(tenantId: string) { return this.getServices(tenantId); }
  static updateCartridgeStatus(id: string, status: string, result?: string, otherDesc?: string, techNotes?: string, techId?: string, outputWeight?: number, checklist?: any[], performedByName?: string) {
    return this.updateOrderItemStatus(id, {
      status,
      result_code: result,
      result_description: otherDesc,
      technical_notes: techNotes,
      assigned_technician_id: techId,
      custom_field_values: outputWeight !== undefined ? { output_weight_grams: outputWeight } : undefined,
      checklist
    }, performedByName);
  }
  static applyPresetSelection(
    tenantId: string,
    selection: PresetImportSelection,
    performedByName?: string
  ): PresetImportResult {
    const slugify = (val: string) =>
      val
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');

    const result: PresetImportResult = {
      addedCategories: 0,
      skippedCategories: 0,
      addedBrands: 0,
      skippedBrands: 0,
      addedServices: 0,
      skippedServices: 0,
      addedModels: 0,
      skippedModels: 0,
      addedWorkflowStates: 0,
      skippedWorkflowStates: 0
    };

    // 1. Categorias
    const storeRawData = this.getStoreData();
    const rawTenantCats: ItemCategory[] = (storeRawData.categories || INITIAL_CATEGORIES).filter(
      (c: ItemCategory) => !c.tenant_id || c.tenant_id === tenantId
    );
    const existingCats = this.getCategories(tenantId);
    const categoryMapByKey = new Map<string, string>();
    const rawCategoryById = new Map<string, ItemCategory>();
    let firstCategoryId = existingCats[0]?.id || '';
    rawTenantCats.forEach(c => {
      rawCategoryById.set(c.id, c);
      if (c.slug) categoryMapByKey.set(c.slug.toLowerCase(), c.id);
      categoryMapByKey.set(c.name.trim().toLowerCase(), c.id);
    });

    for (const catInput of selection.categories || []) {
      const name = catInput.name?.trim();
      if (!name) continue;
      const slug = catInput.slug?.trim() || slugify(name);
      const foundId = categoryMapByKey.get(slug.toLowerCase()) || categoryMapByKey.get(name.toLowerCase());
      const enrichedDefaults = enrichCategoryWithDefaults({
        id: 'tmp',
        name,
        slug,
        custom_fields: catInput.custom_fields,
        technical_verdicts: catInput.technical_verdicts,
        is_active: true
      });
      if (foundId) {
        result.skippedCategories += 1;
        const rawCat = rawCategoryById.get(foundId);
        if (rawCat) {
          const patch: Partial<ItemCategory> = {};
          if ((!rawCat.custom_fields || rawCat.custom_fields.length === 0) && enrichedDefaults.custom_fields?.length) {
            patch.custom_fields = enrichedDefaults.custom_fields;
          }
          if ((!rawCat.technical_verdicts || rawCat.technical_verdicts.length === 0) && enrichedDefaults.technical_verdicts?.length) {
            patch.technical_verdicts = enrichedDefaults.technical_verdicts;
          }
          if ((!rawCat.checklist_items || rawCat.checklist_items.length === 0) && catInput.checklist_items?.length) {
            patch.checklist_items = catInput.checklist_items;
          }
          if (Object.keys(patch).length > 0) {
            this.updateCategory(foundId, patch, performedByName);
          }
        }
        categoryMapByKey.set(slug.toLowerCase(), foundId);
        categoryMapByKey.set(name.toLowerCase(), foundId);
        if (!firstCategoryId) firstCategoryId = foundId;
      } else {
        const created = this.addCategory(
          {
            tenant_id: tenantId,
            name,
            slug,
            description: catInput.description,
            icon: catInput.icon || 'Layers',
            identifier_label: catInput.identifier_label || 'Nº de Série',
            inspection_type: catInput.inspection_type || 'STANDARD',
            checklist_items: catInput.checklist_items || [],
            technical_verdicts: enrichedDefaults.technical_verdicts || [],
            custom_fields: enrichedDefaults.custom_fields || [],
            is_system: false,
            is_active: true
          },
          performedByName
        );
        result.addedCategories += 1;
        categoryMapByKey.set(slug.toLowerCase(), created.id);
        categoryMapByKey.set(name.toLowerCase(), created.id);
        if (!firstCategoryId) firstCategoryId = created.id;
      }
    }

    // 2. Fabricantes / Marcas
    const existingBrands = this.getBrands(tenantId);
    const brandMapByKey = new Map<string, Brand>();
    existingBrands.forEach(b => {
      if (b.slug) brandMapByKey.set(b.slug.toLowerCase(), b);
      brandMapByKey.set(b.name.trim().toLowerCase(), b);
    });

    for (const brandInput of selection.brands || []) {
      const name = brandInput.name?.trim();
      if (!name) continue;
      const slug = brandInput.slug?.trim() || slugify(name);
      const existing = brandMapByKey.get(slug.toLowerCase()) || brandMapByKey.get(name.toLowerCase());
      if (existing) {
        result.skippedBrands += 1;
        brandMapByKey.set(slug.toLowerCase(), existing);
        brandMapByKey.set(name.toLowerCase(), existing);
      } else {
        const created = this.addBrand(
          {
            tenant_id: tenantId,
            name,
            slug,
            is_system: false,
            is_active: true
          },
          performedByName
        );
        result.addedBrands += 1;
        brandMapByKey.set(slug.toLowerCase(), created);
        brandMapByKey.set(name.toLowerCase(), created);
      }
    }

    // 3. Tabela de Serviços
    const existingServices = this.getServices(tenantId);
    const serviceKeys = new Set<string>();
    existingServices.forEach(s => {
      if (s.code) serviceKeys.add(`code:${s.code.trim().toLowerCase()}`);
      serviceKeys.add(`name:${s.name.trim().toLowerCase()}`);
    });

    for (const srvInput of selection.services || []) {
      const name = srvInput.name?.trim();
      if (!name) continue;
      const code = (srvInput.code || slugify(name).replace(/-/g, '_').toUpperCase()).trim();
      if (serviceKeys.has(`code:${code.toLowerCase()}`) || serviceKeys.has(`name:${name.toLowerCase()}`)) {
        result.skippedServices += 1;
        continue;
      }

      const resolvedCategoryIds = (srvInput.category_slugs || [])
        .map(key => categoryMapByKey.get(key.toLowerCase()))
        .filter((id): id is string => Boolean(id));

      this.addService(
        {
          tenant_id: tenantId,
          name,
          code,
          description: srvInput.description,
          default_price: Number(srvInput.default_price) || 0,
          allow_courtesy: Boolean(srvInput.allow_courtesy),
          allow_custom_price: Boolean(srvInput.allow_custom_price),
          estimated_time_minutes: Number(srvInput.estimated_time_minutes) || 60,
          category_ids: resolvedCategoryIds,
          is_active: true
        },
        performedByName
      );
      serviceKeys.add(`code:${code.toLowerCase()}`);
      serviceKeys.add(`name:${name.toLowerCase()}`);
      result.addedServices += 1;
    }

    // 4. Modelos & Produtos
    const ensureFallbackCategoryId = () => {
      if (firstCategoryId) return firstCategoryId;
      const fallback = this.addCategory(
        {
          tenant_id: tenantId,
          name: 'Equipamento Geral',
          slug: 'equipamento-geral',
          icon: 'Layers',
          identifier_label: 'Nº de Série',
          inspection_type: 'STANDARD',
          is_system: false,
          is_active: true
        },
        performedByName
      );
      firstCategoryId = fallback.id;
      categoryMapByKey.set('equipamento-geral', fallback.id);
      categoryMapByKey.set('equipamento geral', fallback.id);
      return fallback.id;
    };

    const existingModels = this.getModels(tenantId);
    const modelKeys = new Set<string>();
    existingModels.forEach(m => {
      modelKeys.add(`name:${m.name.trim().toLowerCase()}`);
      if (m.internal_code) modelKeys.add(`code:${m.internal_code.trim().toLowerCase()}`);
    });

    for (const modInput of selection.models || []) {
      const name = modInput.name?.trim();
      if (!name) continue;
      const code = modInput.internal_code?.trim();
      if (
        modelKeys.has(`name:${name.toLowerCase()}`) ||
        (code && modelKeys.has(`code:${code.toLowerCase()}`))
      ) {
        result.skippedModels += 1;
        continue;
      }

      const categoryId =
        (modInput.category_slug && categoryMapByKey.get(modInput.category_slug.toLowerCase())) ||
        ensureFallbackCategoryId();
      const brandObj = modInput.brand_name
        ? brandMapByKey.get(modInput.brand_name.trim().toLowerCase()) ||
          brandMapByKey.get(slugify(modInput.brand_name))
        : undefined;

      const modAttrs = {
        ...(modInput.attributes || {}),
        ...(modInput.custom_attributes || {})
      };

      this.addModel(
        {
          tenant_id: tenantId,
          category_id: categoryId,
          brand_id: brandObj?.id,
          brand_name: brandObj?.name || modInput.brand_name?.trim(),
          name,
          internal_code: code,
          description: modInput.description,
          empty_weight_grams: modInput.empty_weight_grams,
          full_weight_grams: modInput.full_weight_grams,
          attributes: modAttrs,
          custom_attributes: modAttrs,
          is_active: true
        },
        performedByName
      );
      modelKeys.add(`name:${name.toLowerCase()}`);
      if (code) modelKeys.add(`code:${code.toLowerCase()}`);
      result.addedModels += 1;
    }

    // 5. Etapas Kanban (Workflow States)
    if (selection.replaceWorkflowStates && (selection.workflowStates || []).length > 0) {
      const currentTenantStates = this.getWorkflowStates(tenantId).filter(s => s.tenant_id === tenantId);
      currentTenantStates.forEach(st => {
        this.deleteWorkflowState(st.id, performedByName);
      });
    }

    const currentStates = this.getWorkflowStates(tenantId);
    const stateKeys = new Set<string>();
    let maxSortOrder = 0;
    currentStates.forEach(s => {
      stateKeys.add(`code:${s.code.trim().toUpperCase()}`);
      stateKeys.add(`name:${s.name.trim().toLowerCase()}`);
      if (s.sort_order > maxSortOrder) maxSortOrder = s.sort_order;
    });

    for (const stInput of selection.workflowStates || []) {
      const name = stInput.name?.trim();
      if (!name) continue;
      const code = (stInput.code || slugify(name).replace(/-/g, '_').toUpperCase()).trim();
      if (stateKeys.has(`code:${code.toUpperCase()}`) || stateKeys.has(`name:${name.toLowerCase()}`)) {
        result.skippedWorkflowStates += 1;
        continue;
      }

      maxSortOrder += 1;
      this.addWorkflowState(
        tenantId,
        {
          tenant_id: tenantId,
          workflow_id: 'a3000000-0000-0000-0000-000000000001',
          code,
          name,
          color: stInput.color || 'slate',
          stage_type: stInput.stage_type || 'EM_ANDAMENTO',
          sort_order: selection.replaceWorkflowStates && stInput.sort_order ? stInput.sort_order : maxSortOrder,
          is_initial: Boolean(stInput.is_initial),
          is_final: Boolean(stInput.is_final)
        },
        performedByName
      );
      stateKeys.add(`code:${code.toUpperCase()}`);
      stateKeys.add(`name:${name.toLowerCase()}`);
      result.addedWorkflowStates += 1;
    }

    // 6. Atualizar flags da empresa e registrar auditoria
    const data = this.getStoreData();
    const now = new Date().toISOString();
    const companyUpdates: Partial<Company> = {
      presets_configured_at: now,
      updated_at: now
    };
    if (selection.segments && selection.segments.length > 0) {
      companyUpdates.active_template_keys = selection.segments;
      companyUpdates.business_segment = selection.segments[0];
    }

    const compIdx = (data.companies || []).findIndex((c: Company) => c.id === tenantId);
    if (compIdx !== -1) {
      data.companies[compIdx] = { ...data.companies[compIdx], ...companyUpdates };
    }
    if (data.company && data.company.id === tenantId) {
      data.company = { ...data.company, ...companyUpdates };
    }
    if (selection.segments && selection.segments.length > 0) {
      if (data.settings && data.settings.tenant_id === tenantId) {
        data.settings.active_templates = selection.segments;
      }
      if (data.settingsByTenant?.[tenantId]) {
        data.settingsByTenant[tenantId].active_templates = selection.segments;
      }
    }
    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'companies',
      action: 'UPDATE',
      payload: {
        presets_configured_at: now,
        ...(selection.segments && selection.segments.length > 0
          ? { active_template_keys: selection.segments, business_segment: selection.segments[0] }
          : {})
      },
      matchField: 'id',
      matchValue: tenantId
    });

    this.logAudit({
      tenant_id: tenantId,
      user_name: performedByName || 'Administrador',
      action: 'IMPORTACAO_PRE_CADASTROS',
      resource: 'companies',
      resource_id: tenantId,
      details: `Pré-cadastros aplicados: +${result.addedCategories} cat., +${result.addedBrands} marcas, +${result.addedServices} serviços, +${result.addedModels} modelos, +${result.addedWorkflowStates} etapas Kanban.`
    });

    return result;
  }

  static dismissPresetOnboarding(tenantId: string, performedByName?: string): Company {
    const now = new Date().toISOString();
    const updated = this.updateCompany(tenantId, { presets_dismissed_at: now }, performedByName);
    this.logAudit({
      tenant_id: tenantId,
      user_name: performedByName || 'Administrador',
      action: 'ADIAMENTO_PRE_CADASTROS',
      resource: 'companies',
      resource_id: tenantId,
      details: `Administrador optou por iniciar loja limpa e configurar pré-cadastros posteriormente.`
    });
    return updated;
  }

  static getSegmentConfig(tenantId: string) {
    const company = this.getCompany(tenantId);
    const primaryKey = company.active_template_keys?.[0] || 'RECARGA_CARTUCHOS';
    const preset = BUSINESS_PRESETS[primaryKey] || BUSINESS_PRESETS.RECARGA_CARTUCHOS;
    return {
      segment: primaryKey,
      segmentName: preset.name,
      itemLabelSingular: preset.categories[0]?.name || 'Item',
      itemLabelPlural: preset.categories[0]?.name ? `${preset.categories[0].name}s` : 'Itens',
      identifierLabel: preset.categories[0]?.identifier_label || 'Identificador',
      serviceLabel: 'Serviço Solicitado',
      hasWeightInspection: primaryKey === 'RECARGA_CARTUCHOS',
      hasChecklist: !!preset.checklist,
      defaultChecklistItems: preset.checklist?.items?.map(i => i.item_name) || [],
      defaultCategories: preset.categories.map(c => c.name)
    };
  }

  // ============================================================================
  // SCHEDULED & BULK PRICE ADJUSTMENTS
  // ============================================================================

  static getScheduledPriceAdjustments(tenantId: string): ScheduledPriceAdjustment[] {
    const data = this.getStoreData();
    return (data.scheduledPriceAdjustments || [])
      .filter((b: ScheduledPriceAdjustment) => b.tenant_id === tenantId)
      .sort(
        (a: ScheduledPriceAdjustment, b: ScheduledPriceAdjustment) =>
          new Date(b.scheduled_for || b.created_at).getTime() -
          new Date(a.scheduled_for || a.created_at).getTime()
      );
  }

  private static persistCatalogPriceChanges(
    data: any,
    tenantId: string,
    changes: PriceAdjustmentChangeItem[],
    nowIso: string
  ) {
    const allServices: Service[] = data.services || INITIAL_SERVICES;
    const allModels: ItemModel[] = data.models || INITIAL_MODELS;
    const tenantServices = allServices.filter((s: Service) => s.tenant_id === tenantId || !s.tenant_id);
    const tenantModels = allModels.filter((m: ItemModel) => m.tenant_id === tenantId);

    const { updatedServices, updatedModels, changedServiceIds, changedModelIds } =
      applyPriceChangesToCatalog(tenantServices, tenantModels, changes, nowIso);

    const updatedServiceMap = new Map(updatedServices.map(s => [s.id, s]));
    const updatedModelMap = new Map(updatedModels.map(m => [m.id, m]));

    data.services = allServices.map((s: Service) =>
      s.tenant_id === tenantId && updatedServiceMap.has(s.id) ? updatedServiceMap.get(s.id)! : s
    );
    data.models = allModels.map((m: ItemModel) =>
      m.tenant_id === tenantId && updatedModelMap.has(m.id) ? updatedModelMap.get(m.id)! : m
    );

    for (const sId of changedServiceIds) {
      const srv = updatedServiceMap.get(sId);
      if (!srv) continue;
      this.enqueueOrExecuteMutation({
        table: 'services',
        action: 'UPDATE',
        payload: { default_price: srv.default_price, updated_at: nowIso },
        matchField: 'id',
        matchValue: srv.id,
        tenant_id: tenantId
      });
    }

    for (const mId of changedModelIds) {
      const mod = updatedModelMap.get(mId);
      if (!mod) continue;
      const dbPayload = this.sanitizeItemModelDbPayload({
        service_prices: mod.service_prices || {},
        updated_at: nowIso
      });
      this.enqueueOrExecuteMutation({
        table: 'item_models',
        action: 'UPDATE',
        payload: dbPayload,
        matchField: 'id',
        matchValue: mod.id,
        tenant_id: tenantId
      });
    }
  }

  static createPriceAdjustmentBatch(params: {
    tenantId: string;
    title: string;
    notes?: string;
    changes: PriceAdjustmentChangeItem[];
    applyNow: boolean;
    scheduledFor?: string;
    createdById?: string;
    createdByName?: string;
  }): ScheduledPriceAdjustment {
    const cleanTitle = normalizeSingleSpaceText(params.title || '');
    if (!cleanTitle) {
      throw new Error('Informe um título para identificar este reajuste de preços.');
    }
    if (!Array.isArray(params.changes) || params.changes.length === 0) {
      throw new Error('Nenhuma alteração de preço foi selecionada para este lote.');
    }

    const nowIso = new Date().toISOString();
    let targetIso = nowIso;
    if (!params.applyNow) {
      if (!params.scheduledFor) {
        throw new Error('Informe a data e horário para o agendamento automático.');
      }
      const parsedMs = new Date(params.scheduledFor).getTime();
      if (!Number.isFinite(parsedMs)) {
        throw new Error('Data/hora de agendamento inválida.');
      }
      if (parsedMs <= Date.now()) {
        throw new Error('A data e hora do agendamento devem estar no futuro.');
      }
      targetIso = new Date(parsedMs).toISOString();
    }

    const data = this.getStoreData();
    if (!Array.isArray(data.scheduledPriceAdjustments)) {
      data.scheduledPriceAdjustments = [];
    }

    const actorName = params.createdByName || 'Administrador';
    const normalizedChanges: PriceAdjustmentChangeItem[] = params.changes.map(ch => ({
      ...ch,
      old_price: ch.old_price === null || ch.old_price === undefined ? null : Number(ch.old_price),
      new_price: ch.new_price === null || ch.new_price === undefined ? null : Number(ch.new_price)
    }));

    const batch: ScheduledPriceAdjustment = {
      id: generateUUID(),
      tenant_id: params.tenantId,
      title: cleanTitle,
      notes: normalizeSingleSpaceText(params.notes || '') || null,
      status: params.applyNow ? 'APPLIED' : 'PENDING',
      scheduled_for: targetIso,
      changes: normalizedChanges,
      items_count: normalizedChanges.length,
      created_by: params.createdById || null,
      created_by_name: actorName,
      applied_at: params.applyNow ? nowIso : null,
      applied_by_name: params.applyNow ? actorName : null,
      reverted_at: null,
      reverted_by_name: null,
      error_message: null,
      created_at: nowIso,
      updated_at: nowIso
    };

    if (params.applyNow) {
      this.persistCatalogPriceChanges(data, params.tenantId, normalizedChanges, nowIso);
    }

    data.scheduledPriceAdjustments = [batch, ...data.scheduledPriceAdjustments];
    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'scheduled_price_adjustments',
      action: 'INSERT',
      payload: {
        id: batch.id,
        tenant_id: batch.tenant_id,
        title: batch.title,
        notes: batch.notes,
        status: batch.status,
        scheduled_for: batch.scheduled_for,
        changes: batch.changes,
        items_count: batch.items_count,
        created_by: batch.created_by,
        created_by_name: batch.created_by_name,
        applied_at: batch.applied_at,
        applied_by_name: batch.applied_by_name,
        created_at: batch.created_at,
        updated_at: batch.updated_at
      },
      tenant_id: params.tenantId
    });

    this.logAudit({
      tenant_id: params.tenantId,
      user_id: params.createdById,
      user_name: actorName,
      action: params.applyNow ? 'REAJUSTE_PRECOS_APLICADO' : 'REAJUSTE_PRECOS_AGENDADO',
      resource: 'pricing',
      resource_id: batch.id,
      details: params.applyNow
        ? `Reajuste de preços "${batch.title}" aplicado imediatamente (${batch.items_count} alterações).`
        : `Reajuste de preços "${batch.title}" agendado para ${new Date(batch.scheduled_for).toLocaleString('pt-BR')} (${batch.items_count} alterações).`
    });

    return batch;
  }

  static updateScheduledPriceAdjustment(
    batchId: string,
    updates: {
      title?: string;
      notes?: string | null;
      scheduledFor?: string;
      changes?: PriceAdjustmentChangeItem[];
    },
    performedByName?: string
  ): ScheduledPriceAdjustment {
    const data = this.getStoreData();
    const list: ScheduledPriceAdjustment[] = data.scheduledPriceAdjustments || [];
    const idx = list.findIndex((b: ScheduledPriceAdjustment) => b.id === batchId);
    if (idx === -1) throw new Error('Agendamento de reajuste não encontrado.');
    const old = list[idx];
    if (old.status !== 'PENDING') {
      throw new Error('Somente agendamentos pendentes podem ser editados.');
    }

    const nowIso = new Date().toISOString();
    const nextTitle = updates.title !== undefined ? normalizeSingleSpaceText(updates.title) : old.title;
    if (!nextTitle) throw new Error('Informe um título válido para o agendamento.');

    let nextScheduledFor = old.scheduled_for;
    if (updates.scheduledFor !== undefined) {
      const parsedMs = new Date(updates.scheduledFor).getTime();
      if (!Number.isFinite(parsedMs) || parsedMs <= Date.now()) {
        throw new Error('A data e hora do agendamento devem estar no futuro.');
      }
      nextScheduledFor = new Date(parsedMs).toISOString();
    }

    const nextChanges = updates.changes !== undefined ? updates.changes : old.changes;
    if (!Array.isArray(nextChanges) || nextChanges.length === 0) {
      throw new Error('O agendamento precisa conter pelo menos uma alteração de preço.');
    }

    const updated: ScheduledPriceAdjustment = {
      ...old,
      title: nextTitle,
      notes: updates.notes !== undefined ? (normalizeSingleSpaceText(updates.notes || '') || null) : old.notes,
      scheduled_for: nextScheduledFor,
      changes: nextChanges,
      items_count: nextChanges.length,
      updated_at: nowIso
    };

    list[idx] = updated;
    data.scheduledPriceAdjustments = list;
    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'scheduled_price_adjustments',
      action: 'UPDATE',
      payload: {
        title: updated.title,
        notes: updated.notes,
        scheduled_for: updated.scheduled_for,
        changes: updated.changes,
        items_count: updated.items_count,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: updated.id,
      tenant_id: old.tenant_id
    });

    this.logAudit({
      tenant_id: old.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'REAJUSTE_PRECOS_EDITADO',
      resource: 'pricing',
      resource_id: updated.id,
      details: `Agendamento "${updated.title}" atualizado (${updated.items_count} alterações, previsto para ${new Date(updated.scheduled_for).toLocaleString('pt-BR')}).`
    });

    return updated;
  }

  static cancelScheduledPriceAdjustment(batchId: string, performedByName?: string): ScheduledPriceAdjustment {
    const data = this.getStoreData();
    const list: ScheduledPriceAdjustment[] = data.scheduledPriceAdjustments || [];
    const idx = list.findIndex((b: ScheduledPriceAdjustment) => b.id === batchId);
    if (idx === -1) throw new Error('Agendamento de reajuste não encontrado.');
    const old = list[idx];
    if (old.status !== 'PENDING') {
      throw new Error('Apenas agendamentos pendentes podem ser cancelados.');
    }

    const nowIso = new Date().toISOString();
    const updated: ScheduledPriceAdjustment = {
      ...old,
      status: 'CANCELLED',
      updated_at: nowIso
    };
    list[idx] = updated;
    data.scheduledPriceAdjustments = list;
    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'scheduled_price_adjustments',
      action: 'UPDATE',
      payload: { status: 'CANCELLED', updated_at: nowIso },
      matchField: 'id',
      matchValue: updated.id,
      tenant_id: old.tenant_id
    });

    this.logAudit({
      tenant_id: old.tenant_id,
      user_name: performedByName || 'Administrador',
      action: 'REAJUSTE_PRECOS_CANCELADO',
      resource: 'pricing',
      resource_id: updated.id,
      details: `Agendamento de preços "${old.title}" cancelado antes da execução.`
    });

    return updated;
  }

  static applyScheduledPriceAdjustmentNow(batchId: string, performedByName?: string): ScheduledPriceAdjustment {
    const data = this.getStoreData();
    const list: ScheduledPriceAdjustment[] = data.scheduledPriceAdjustments || [];
    const idx = list.findIndex((b: ScheduledPriceAdjustment) => b.id === batchId);
    if (idx === -1) throw new Error('Agendamento de reajuste não encontrado.');
    const old = list[idx];
    if (old.status !== 'PENDING') {
      throw new Error('Este lote não está mais pendente para aplicação.');
    }

    const nowIso = new Date().toISOString();
    const actorName = performedByName || 'Administrador';
    this.persistCatalogPriceChanges(data, old.tenant_id, old.changes || [], nowIso);

    const updated: ScheduledPriceAdjustment = {
      ...old,
      status: 'APPLIED',
      applied_at: nowIso,
      applied_by_name: actorName,
      error_message: null,
      updated_at: nowIso
    };
    list[idx] = updated;
    data.scheduledPriceAdjustments = list;
    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'scheduled_price_adjustments',
      action: 'UPDATE',
      payload: {
        status: 'APPLIED',
        applied_at: nowIso,
        applied_by_name: actorName,
        error_message: null,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: updated.id,
      tenant_id: old.tenant_id
    });

    this.logAudit({
      tenant_id: old.tenant_id,
      user_name: actorName,
      action: 'REAJUSTE_PRECOS_APLICADO',
      resource: 'pricing',
      resource_id: updated.id,
      details: `Agendamento "${old.title}" antecipado e aplicado manualmente (${old.items_count} alterações).`
    });

    return updated;
  }

  static revertAppliedPriceAdjustment(batchId: string, performedByName?: string): ScheduledPriceAdjustment {
    const data = this.getStoreData();
    const list: ScheduledPriceAdjustment[] = data.scheduledPriceAdjustments || [];
    const idx = list.findIndex((b: ScheduledPriceAdjustment) => b.id === batchId);
    if (idx === -1) throw new Error('Lote de reajuste não encontrado.');
    const old = list[idx];
    if (old.status !== 'APPLIED') {
      throw new Error('Somente reajustes já aplicados podem ser revertidos.');
    }

    const nowIso = new Date().toISOString();
    const actorName = performedByName || 'Administrador';
    const revertChanges = buildRevertChanges(old.changes || []);
    this.persistCatalogPriceChanges(data, old.tenant_id, revertChanges, nowIso);

    const updated: ScheduledPriceAdjustment = {
      ...old,
      status: 'REVERTED',
      reverted_at: nowIso,
      reverted_by_name: actorName,
      updated_at: nowIso
    };
    list[idx] = updated;
    data.scheduledPriceAdjustments = list;
    this.saveStoreData(data);

    this.enqueueOrExecuteMutation({
      table: 'scheduled_price_adjustments',
      action: 'UPDATE',
      payload: {
        status: 'REVERTED',
        reverted_at: nowIso,
        reverted_by_name: actorName,
        updated_at: nowIso
      },
      matchField: 'id',
      matchValue: updated.id,
      tenant_id: old.tenant_id
    });

    this.logAudit({
      tenant_id: old.tenant_id,
      user_name: actorName,
      action: 'REAJUSTE_PRECOS_REVERTIDO',
      resource: 'pricing',
      resource_id: updated.id,
      details: `Reajuste "${old.title}" revertido aos preços anteriores (${revertChanges.length} itens restaurados).`
    });

    return updated;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    AppStore.notifySyncStatus();
    AppStore.flushOfflineQueue().then(() => {
      const tenant = AppStore.resolveActiveTenantId();
      if (tenant) AppStore.syncFromSupabase(tenant);
    });
  });

  window.addEventListener('offline', () => {
    AppStore.notifySyncStatus();
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        lanHubClient.reconnectNow();
        if (
          (typeof navigator === 'undefined' || navigator.onLine !== false) &&
          Date.now() - AppStore.getLastSyncedAt() > 30000
        ) {
          const tenant = AppStore.resolveActiveTenantId();
          if (tenant) {
            AppStore.syncFromSupabase(tenant);
          }
        }
      }
    });
  }

  window.addEventListener('focus', () => {
    lanHubClient.reconnectNow();
  });

  setInterval(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine !== false && AppStore.getOfflineQueue().length > 0) {
      AppStore.flushOfflineQueue();
    }
  }, 20000);
}

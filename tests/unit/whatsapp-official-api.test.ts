import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  AppStore,
  MOCK_COMPANY_SUPREME,
  MOCK_PLANS,
  SYSTEM_MODULES
} from '@/lib/store';
import {
  WHATSAPP_TEMPLATE_GUIDES,
  normalizeBrazilWhatsAppE164,
  maskWhatsAppAccessToken,
  buildWhatsAppTemplateBodyParams,
  dispatchWhatsAppOfficialOrderNotification
} from '@/lib/whatsapp-official';
import { ServiceOrder } from '@/types';

describe('Fase 1: API Oficial do WhatsApp (Meta Cloud) - Módulos, Helpers, Opt-in e Disparo', () => {
  const memStorage = new Map<string, string>();
  const memSessionStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;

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

    vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (AppStore as any).lastRealtimeTenantId = null;
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
  });

  it('deve incluir whatsapp_api em SYSTEM_MODULES e habilitar por padrão apenas no Plano Profissional', () => {
    const waModule = SYSTEM_MODULES.find(m => m.key === 'whatsapp_api');
    expect(waModule).toBeDefined();
    expect(waModule?.label).toBe('API Oficial do WhatsApp (Meta Cloud)');

    const proCompany = AppStore.addCompany(
      { trade_name: 'Loja Pro WhatsApp', corporate_name: 'Loja Pro Ltda' },
      undefined,
      'a1000000-0000-0000-0000-000000000003'
    );
    const basicCompany = AppStore.addCompany(
      { trade_name: 'Loja Basica WhatsApp', corporate_name: 'Loja Basica Ltda' },
      undefined,
      'a1000000-0000-0000-0000-000000000002'
    );
    const initialCompany = AppStore.addCompany(
      { trade_name: 'Loja Inicial WhatsApp', corporate_name: 'Loja Inicial Ltda' },
      undefined,
      'a1000000-0000-0000-0000-000000000001'
    );

    expect(MOCK_PLANS.find(p => p.code === 'PROFISSIONAL')?.features).toContain(waModule?.label);
    expect(AppStore.isModuleEnabledForTenant(proCompany.id, 'whatsapp_api')).toBe(true);
    expect(AppStore.isModuleEnabledForTenant(basicCompany.id, 'whatsapp_api')).toBe(false);
    expect(AppStore.isModuleEnabledForTenant(initialCompany.id, 'whatsapp_api')).toBe(false);
  });

  it('deve normalizar telefones brasileiros para formato E.164 da Meta Cloud API', () => {
    expect(normalizeBrazilWhatsAppE164('(11) 99999-8888')).toBe('5511999998888');
    expect(normalizeBrazilWhatsAppE164('5511988887777')).toBe('5511988887777');
    expect(normalizeBrazilWhatsAppE164('011 3344-5566')).toBe('551133445566');
    expect(normalizeBrazilWhatsAppE164('123')).toBeNull();
    expect(normalizeBrazilWhatsAppE164('')).toBeNull();
    expect(normalizeBrazilWhatsAppE164(null)).toBeNull();
  });

  it('deve mascarar tokens de acesso longos e curtos corretamente', () => {
    expect(maskWhatsAppAccessToken('EAAG1234567890WXYZ')).toBe('EAAG••••WXYZ');
    expect(maskWhatsAppAccessToken('12345678')).toBe('••••••••');
    expect(maskWhatsAppAccessToken('')).toBe('');
    expect(maskWhatsAppAccessToken(undefined)).toBe('');
  });

  it('deve montar os parâmetros ordenados dos templates UTILITY da Meta para todos os eventos', () => {
    expect(WHATSAPP_TEMPLATE_GUIDES).toHaveLength(4);

    expect(
      buildWhatsAppTemplateBodyParams('ORDER_OPENED', {
        customerName: 'Maria Silva',
        orderNumber: 'OS-2026-001',
        companyName: 'WorkPrint',
        itemsSummary: 'HP 667 Preto',
        trackingUrl: 'https://agilos.supremeapps.com.br/acompanhar/abc'
      })
    ).toEqual([
      'Maria Silva',
      'OS-2026-001',
      'WorkPrint',
      'HP 667 Preto',
      'https://agilos.supremeapps.com.br/acompanhar/abc'
    ]);

    expect(
      buildWhatsAppTemplateBodyParams('ORDER_READY', {
        customerName: 'João',
        orderNumber: 'OS-2026-002',
        companyName: 'WorkPrint',
        totalFormatted: 'R$ 85,00',
        trackingUrl: 'https://agilos.supremeapps.com.br/acompanhar/def'
      })
    ).toEqual([
      'João',
      'OS-2026-002',
      'WorkPrint',
      'R$ 85,00',
      'https://agilos.supremeapps.com.br/acompanhar/def'
    ]);

    expect(
      buildWhatsAppTemplateBodyParams('QUALITY_REVIEW', {
        customerName: 'Carlos',
        orderNumber: 'OS-2026-003',
        companyName: 'WorkPrint',
        trackingUrl: 'https://agilos.supremeapps.com.br/acompanhar/ghi'
      })
    ).toEqual([
      'Carlos',
      'OS-2026-003',
      'WorkPrint',
      'https://agilos.supremeapps.com.br/acompanhar/ghi'
    ]);

    expect(
      buildWhatsAppTemplateBodyParams('ORDER_DELIVERED', {
        customerName: 'Ana',
        orderNumber: 'OS-2026-004',
        companyName: 'WorkPrint',
        deliveredAtFormatted: '05/12/2026 14:30',
        trackingUrl: 'https://agilos.supremeapps.com.br/acompanhar/jkl'
      })
    ).toEqual([
      'Ana',
      'OS-2026-004',
      'WorkPrint',
      '05/12/2026 14:30',
      'https://agilos.supremeapps.com.br/acompanhar/jkl'
    ]);
  });

  it('deve definir whatsapp_opt_in=true por padrão em addCustomer e permitir alternar via updateCustomer', () => {
    const tenantId = MOCK_COMPANY_SUPREME.id;
    const customer = AppStore.addCustomer(
      {
        tenant_id: tenantId,
        name: 'Cliente Teste Opt-in',
        phone: '(11) 97777-6666'
      },
      'Atendente'
    );

    expect(customer.whatsapp_opt_in).toBe(true);

    const updated = AppStore.updateCustomer(
      customer.id,
      { whatsapp_opt_in: false },
      'Atendente'
    );
    expect(updated?.whatsapp_opt_in).toBe(false);
  });

  it('deve ignorar envio automático quando módulo estiver fora do plano ou cliente estiver sem opt-in', async () => {
    const basicCompany = AppStore.addCompany(
      { trade_name: 'Empresa Sem WhatsApp', corporate_name: 'Empresa Sem WhatsApp Ltda' },
      undefined,
      'a1000000-0000-0000-0000-000000000002'
    );

    const baseOrder = {
      id: 'os-wa-1',
      tenant_id: basicCompany.id,
      order_number: 'OS-2026-099',
      customer_id: 'cust-wa-1',
      customer: {
        id: 'cust-wa-1',
        tenant_id: basicCompany.id,
        name: 'Cliente Teste',
        phone: '(11) 99999-8888',
        whatsapp_opt_in: true,
        created_at: new Date().toISOString()
      },
      status: 'ABERTA',
      total_amount: 120,
      items: [],
      created_at: new Date().toISOString()
    } as unknown as ServiceOrder;

    const blockedByPlan = await dispatchWhatsAppOfficialOrderNotification({
      tenantId: basicCompany.id,
      companyName: 'Empresa Sem WhatsApp',
      order: baseOrder,
      eventType: 'ORDER_OPENED'
    });
    expect(blockedByPlan.ok).toBe(false);
    expect(blockedByPlan.skipped).toBe(true);
    expect(blockedByPlan.reason).toContain('não incluído no plano');

    const proCompany = AppStore.addCompany(
      { trade_name: 'Empresa Com WhatsApp', corporate_name: 'Empresa Com WhatsApp Ltda' },
      undefined,
      'a1000000-0000-0000-0000-000000000003'
    );

    const optOutOrder = {
      ...baseOrder,
      tenant_id: proCompany.id,
      customer: {
        ...baseOrder.customer!,
        tenant_id: proCompany.id,
        whatsapp_opt_in: false
      }
    } as ServiceOrder;

    const blockedByOptOut = await dispatchWhatsAppOfficialOrderNotification({
      tenantId: proCompany.id,
      companyName: 'Empresa Com WhatsApp',
      order: optOutOrder,
      eventType: 'ORDER_READY'
    });
    expect(blockedByOptOut.ok).toBe(false);
    expect(blockedByOptOut.skipped).toBe(true);
    expect(blockedByOptOut.reason).toContain('não receber mensagens automáticas');
  });
});

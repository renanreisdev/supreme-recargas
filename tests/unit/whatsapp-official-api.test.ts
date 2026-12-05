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
  dispatchWhatsAppOfficialOrderNotification,
  fetchWhatsAppOfficialConfig
} from '@/lib/whatsapp-official';
import {
  DEFAULT_WHATSAPP_MESSAGE_TEMPLATES,
  renderWhatsAppMessageTemplate,
  convertTemplateToMetaPositional,
  buildWhatsAppOrderMessage,
  buildWhatsAppWebUrl
} from '@/lib/whatsapp-messages';
import { ServiceOrder } from '@/types';

describe('Fase 1: API Oficial do WhatsApp (Meta Cloud) - Módulos, Helpers, Opt-in e Disparo', () => {
  const memStorage = new Map<string, string>();
  const memSessionStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;
  const origFetch = globalThis.fetch;
  const origSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const origSupabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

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
    globalThis.fetch = origFetch;
    if (origSupabaseUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = origSupabaseUrl;
    if (origSupabaseAnonKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = origSupabaseAnonKey;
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
    expect(WHATSAPP_TEMPLATE_GUIDES).toHaveLength(5);

    expect(
      buildWhatsAppTemplateBodyParams('PICKUP_REMINDER', {
        customerName: 'Ana',
        orderNumber: 'OS-2026-010',
        companyName: 'WorkPrint',
        daysReady: 14,
        totalFormatted: 'R$ 150,00',
        trackingUrl: 'https://agilos.supremeapps.com.br/acompanhar/rem'
      })
    ).toEqual([
      'Ana',
      'OS-2026-010',
      'WorkPrint',
      '14',
      'R$ 150,00',
      'https://agilos.supremeapps.com.br/acompanhar/rem'
    ]);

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

  it('deve autenticar fetchWhatsAppOfficialConfig usando supreme_auth_user e supreme_session_token (e fallback em active_session_token)', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-test-key';

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        config: {
          tenant_id: MOCK_COMPANY_SUPREME.id,
          enabled: false,
          phone_number_id: '',
          waba_id: '',
          has_access_token: false,
          access_token_masked: '',
          webhook_verify_token: 'tok',
          webhook_url: 'https://example.supabase.co/functions/v1/whatsapp-official',
          api_version: 'v21.0',
          trigger_on_open: false,
          trigger_on_ready: true,
          trigger_on_quality_review: true,
          trigger_on_delivered: false,
          template_order_opened: 'agilos_os_aberta',
          template_order_ready: 'agilos_os_pronta',
          template_quality_review: 'agilos_aprovacao_qualidade',
          template_order_delivered: 'agilos_os_entregue',
          template_language: 'pt_BR'
        },
        logs: []
      })
    });
    globalThis.fetch = fetchMock as any;

    window.localStorage.setItem(
      'supreme_auth_user',
      JSON.stringify({ id: 'user-123', tenant_id: MOCK_COMPANY_SUPREME.id })
    );
    window.localStorage.setItem('supreme_session_token', 'sess-abc-999');

    const res1 = await fetchWhatsAppOfficialConfig(MOCK_COMPANY_SUPREME.id);
    expect(res1.config.tenant_id).toBe(MOCK_COMPANY_SUPREME.id);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const headers1 = fetchMock.mock.calls[0][1].headers;
    expect(headers1['x-agilos-user-id']).toBe('user-123');
    expect(headers1['x-agilos-session-token']).toBe('sess-abc-999');

    // Agora testa fallback para active_session_token dentro de supreme_auth_user quando supreme_session_token estiver ausente
    window.localStorage.removeItem('supreme_session_token');
    window.localStorage.setItem(
      'supreme_auth_user',
      JSON.stringify({
        id: 'user-456',
        tenant_id: MOCK_COMPANY_SUPREME.id,
        active_session_token: 'fallback-tok-777'
      })
    );

    await fetchWhatsAppOfficialConfig(MOCK_COMPANY_SUPREME.id);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const headers2 = fetchMock.mock.calls[1][1].headers;
    expect(headers2['x-agilos-user-id']).toBe('user-456');
    expect(headers2['x-agilos-session-token']).toBe('fallback-tok-777');
  });

  it('deve renderizar mensagens WhatsApp personalizadas por empresa, converter para variáveis Meta e gerar link wa.me', () => {
    expect(
      renderWhatsAppMessageTemplate('Oi {{cliente}}, OS #{{os}} na {{empresa}}.\n\n\nLink: {{link}}', {
        cliente: 'João',
        os: 'OS-10',
        empresa: 'WorkPrint',
        link: 'https://agilos.supremeapps.com.br/acompanhar/xyz'
      })
    ).toBe('Oi João, OS #OS-10 na WorkPrint.\n\nLink: https://agilos.supremeapps.com.br/acompanhar/xyz');

    expect(
      convertTemplateToMetaPositional('Olá {{cliente}}, OS #{{os}} na {{empresa}}: {{link}}', [
        'cliente',
        'os',
        'empresa',
        'valor',
        'link'
      ])
    ).toBe('Olá {{1}}, OS #{{2}} na {{3}}: {{5}}');

    const url = buildWhatsAppWebUrl('(11) 98888-7777', 'Olá Teste!');
    expect(url).toBe('https://wa.me/5511988887777?text=Ol%C3%A1%20Teste!');

    const tenant = AppStore.addCompany(
      { trade_name: 'Loja Msg Custom', corporate_name: 'Loja Msg Custom Ltda' },
      undefined,
      'a1000000-0000-0000-0000-000000000001'
    );

    const sampleOrder = {
      id: 'ord-msg-1',
      tenant_id: tenant.id,
      order_number: 'OS-2026-500',
      tracking_token: 'tok-500',
      customer_id: 'c1',
      customer: {
        id: 'c1',
        tenant_id: tenant.id,
        name: 'Ana Paula',
        phone: '(11) 99999-1111',
        created_at: new Date().toISOString()
      },
      status: 'ABERTA',
      total_amount: 150,
      items: [
        {
          id: 'it-1',
          service_order_id: 'ord-msg-1',
          internal_identifier: 'CRT-1',
          status: 'RECEBIDO',
          model: { name: 'HP 667 XL' }
        }
      ],
      created_at: new Date().toISOString()
    } as unknown as ServiceOrder;

    // Padrão inicial antes de customizar
    const defaultOpened = buildWhatsAppOrderMessage({
      tenantId: tenant.id,
      companyName: 'Loja Msg Custom',
      order: sampleOrder,
      templateKey: 'order_opened'
    });
    expect(DEFAULT_WHATSAPP_MESSAGE_TEMPLATES.order_opened).toContain('{{cliente}}');
    expect(defaultOpened).toContain('Ana Paula');
    expect(defaultOpened).toContain('#OS-2026-500');
    expect(defaultOpened).toContain('HP 667 XL');

    // Customizando template por empresa via AppStore.updateSettings
    AppStore.updateSettings(tenant.id, {
      whatsapp_message_templates: {
        order_opened: 'Bem-vindo(a) *{{cliente}}*! OS #{{os}} aberta na {{empresa}} ({{valor}}). {{link}}'
      }
    });

    const customOpened = buildWhatsAppOrderMessage({
      tenantId: tenant.id,
      companyName: 'Loja Msg Custom',
      order: sampleOrder,
      templateKey: 'order_opened'
    });
    expect(customOpened).toContain('Bem-vindo(a) *Ana Paula*! OS #OS-2026-500 aberta na Loja Msg Custom');
    expect(customOpened).toContain('https://agilos.supremeapps.com.br/acompanhar/tok-500');

    // Limpando customização volta para o padrão do sistema
    AppStore.updateSettings(tenant.id, {
      whatsapp_message_templates: null
    });
    const revertedOpened = buildWhatsAppOrderMessage({
      tenantId: tenant.id,
      companyName: 'Loja Msg Custom',
      order: sampleOrder,
      templateKey: 'order_opened'
    });
    expect(revertedOpened).toContain('Seu atendimento foi aberto com sucesso');
  });
});

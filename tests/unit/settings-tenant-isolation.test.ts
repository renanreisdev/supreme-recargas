import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppStore, MOCK_COMPANY_ALFA, MOCK_COMPANY_SUPREME } from '@/lib/store';

describe('Isolamento de Configurações por Empresa (cash_register_policy) & Resolução de Tenant Ativo', () => {
  const workprintId = 'c169ea2b-990c-4fb1-9c19-9c3ff77817ce';
  const demoId = MOCK_COMPANY_SUPREME.id;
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

  it('1. Mantém cash_register_policy e external_payment_mode isolados por tenant em settingsByTenant', () => {
    AppStore.updateSettings(
      workprintId,
      { cash_register_policy: 'DISABLED', external_payment_mode: true },
      'Admin WorkPrint'
    );

    // Simula atualização ou sync de outro tenant (Demonstração) no mesmo navegador
    AppStore.updateSettings(
      demoId,
      { cash_register_policy: 'AUTO_OPEN', external_payment_mode: false },
      'Admin Demo'
    );

    const workprintSettings = AppStore.getSettings(workprintId);
    const demoSettings = AppStore.getSettings(demoId);
    const alfaSettings = AppStore.getSettings(MOCK_COMPANY_ALFA.id);

    expect(workprintSettings.tenant_id).toBe(workprintId);
    expect(workprintSettings.cash_register_policy).toBe('DISABLED');
    expect(workprintSettings.external_payment_mode).toBe(true);

    expect(demoSettings.tenant_id).toBe(demoId);
    expect(demoSettings.cash_register_policy).toBe('AUTO_OPEN');
    expect(demoSettings.external_payment_mode).toBe(false);

    // Tenant sem configuração própria não herda configuração de outro tenant
    expect(alfaSettings.tenant_id).toBe(MOCK_COMPANY_ALFA.id);
    expect(alfaSettings.cash_register_policy).toBe('AUTO_OPEN');
  });

  it('2. AppStore.resolveActiveTenantId prioriza impersonação > realtime > usuário autenticado e nunca retorna companies[0] sem sessão', () => {
    // Sem sessão ativa → null (não vaza companies[0] / Demo)
    expect(AppStore.resolveActiveTenantId()).toBeNull();

    // Usuário autenticado no localStorage
    memStorage.set(
      'supreme_auth_user_v1',
      JSON.stringify({ id: 'u-1', role: 'ADMINISTRADOR', tenant_id: workprintId })
    );
    expect(AppStore.resolveActiveTenantId()).toBe(workprintId);

    // Super admin sem impersonação → null (não força tenant errado)
    memStorage.set(
      'supreme_auth_user_v1',
      JSON.stringify({ id: 'sa-1', role: 'SUPER_ADMIN', tenant_id: demoId })
    );
    expect(AppStore.resolveActiveTenantId()).toBeNull();

    // Super admin impersonando WorkPrint via sessionStorage → retorna WorkPrint
    memSessionStorage.set('supreme_impersonated_tenant_v1', workprintId);
    expect(AppStore.resolveActiveTenantId()).toBe(workprintId);
  });
});

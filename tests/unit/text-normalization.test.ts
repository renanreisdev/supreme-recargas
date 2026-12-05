import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sanitizeSingleSpaceInput, normalizeSingleSpaceText } from '@/lib/utils';
import { AppStore, MOCK_COMPANY_SUPREME } from '@/lib/store';

describe('Padronização de espaços únicos em pesquisas e cadastros', () => {
  const tenantId = MOCK_COMPANY_SUPREME.id;
  const memStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;

  beforeEach(() => {
    memStorage.clear();
    const fakeStorage = {
      getItem: (k: string) => memStorage.get(k) ?? null,
      setItem: (k: string, v: string) => memStorage.set(k, String(v)),
      removeItem: (k: string) => memStorage.delete(k),
      clear: () => memStorage.clear()
    };
    (globalThis as any).window = {
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      location: { protocol: 'https:', hostname: 'agilos.supremeapps.com.br', origin: 'https://agilos.supremeapps.com.br' }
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

    const data = (AppStore as any).getStoreData();
    data.customers = [];
    data.models = [];
    data.services = [];
    (AppStore as any).saveStoreData(data, false);
    vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
  });

  it('1. sanitizeSingleSpaceInput bloqueia espaços no início e múltiplos espaços durante a digitação', () => {
    expect(sanitizeSingleSpaceInput(' ')).toBe('');
    expect(sanitizeSingleSpaceInput('   Maria')).toBe('Maria');
    expect(sanitizeSingleSpaceInput('João  ')).toBe('João ');
    expect(sanitizeSingleSpaceInput('João   ')).toBe('João ');
    expect(sanitizeSingleSpaceInput('João Silva')).toBe('João Silva');
    expect(sanitizeSingleSpaceInput('HP   664    Preto   XL  ')).toBe('HP 664 Preto XL ');
  });

  it('2. normalizeSingleSpaceText remove espaços extras internos e nas extremidades', () => {
    expect(normalizeSingleSpaceText('  HP   664   Preto  ')).toBe('HP 664 Preto');
    expect(normalizeSingleSpaceText('   ')).toBe('');
    expect(normalizeSingleSpaceText(null)).toBe('');
    expect(normalizeSingleSpaceText(undefined)).toBe('');
  });

  it('3. AppStore normaliza nomes e descrições em clientes, modelos e serviços ao criar e editar', () => {
    const cust = AppStore.addCustomer({
      tenant_id: tenantId,
      name: '  Maria   das   Graças  ',
      company_name: '  Gráfica   Central   LTDA ',
      phone: '(48) 99988-7766'
    });
    expect(cust.name).toBe('Maria das Graças');
    expect(cust.company_name).toBe('Gráfica Central LTDA');

    const updatedCust = AppStore.updateCustomer(cust.id, {
      name: ' Maria   Atualizada  ',
      company_name: '   '
    });
    expect(updatedCust.name).toBe('Maria Atualizada');
    expect(updatedCust.company_name).toBeUndefined();

    const model = AppStore.addModel({
      tenant_id: tenantId,
      category_id: 'cat-default',
      name: '  HP   664   Preto ',
      description: '  Cartucho   de   tinta   preta   2ml  ',
      is_active: true
    });
    expect(model.name).toBe('HP 664 Preto');
    expect(model.description).toBe('Cartucho de tinta preta 2ml');

    const updatedModel = AppStore.updateModel(model.id, {
      name: '  HP  664   XL  ',
      description: '  Alta   Capacidade  '
    });
    expect(updatedModel.name).toBe('HP 664 XL');
    expect(updatedModel.description).toBe('Alta Capacidade');

    const service = AppStore.addService({
      tenant_id: tenantId,
      name: '  Recarga   Completa  ',
      code: 'RECARGA_COMPLETA',
      description: '  Limpeza   ultrassônica   e   recarga  ',
      default_price: 45,
      estimated_time_minutes: 30,
      is_active: true
    });
    expect(service.name).toBe('Recarga Completa');
    expect(service.description).toBe('Limpeza ultrassônica e recarga');

    const updatedService = AppStore.updateService(service.id, {
      name: '  Recarga   Premium ',
      description: '  Procedimento   revisado  '
    });
    expect(updatedService.name).toBe('Recarga Premium');
    expect(updatedService.description).toBe('Procedimento revisado');
  });
});

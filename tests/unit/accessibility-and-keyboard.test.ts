import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppStore, MOCK_COMPANY_SUPREME } from '@/lib/store';
import {
  DEFAULT_ACCESSIBILITY_PREFS,
  normalizeAccessibilityPrefs
} from '@/lib/accessibility';
import { resolveNewOrderGlobalShortcut } from '@/lib/form-keyboard-nav';

describe('Acessibilidade por Usuário (Zoom/Fontes) & Atalhos de Teclado da Nova OS', () => {
  const tenantId = MOCK_COMPANY_SUPREME.id;
  const memStorage = new Map<string, string>();
  const origLocalStorage = (globalThis as any).localStorage;
  const origWindow = (globalThis as any).window;

  beforeEach(() => {
    memStorage.clear();
    (globalThis as any).localStorage = {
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
    (globalThis as any).localStorage = origLocalStorage;
    (globalThis as any).window = origWindow;
  });

  it('1. normalizeAccessibilityPrefs valida faixa [90, 150] e flag highLegibility', () => {
    expect(normalizeAccessibilityPrefs(null)).toEqual(DEFAULT_ACCESSIBILITY_PREFS);
    expect(normalizeAccessibilityPrefs({ fontScale: 200, highLegibility: 1 })).toEqual({
      fontScale: 150,
      highLegibility: true
    });
    expect(normalizeAccessibilityPrefs({ fontScale: 50, highLegibility: false })).toEqual({
      fontScale: 90,
      highLegibility: false
    });
  });

  it('2. Salva preferências de acessibilidade isoladamente por usuário sem afetar colegas da mesma empresa', () => {
    const users = AppStore.getUsers(tenantId);
    const techUser = users[0];
    const attendantUser = users[1] || { ...techUser, id: 'usr-atendente-separado' };

    expect(AppStore.getUserAccessibilityPreferences(tenantId, techUser.id)).toEqual(DEFAULT_ACCESSIBILITY_PREFS);

    AppStore.saveUserAccessibilityPreferences(tenantId, techUser.id, {
      fontScale: 130,
      highLegibility: true
    });

    expect(AppStore.getUserAccessibilityPreferences(tenantId, techUser.id)).toEqual({
      fontScale: 130,
      highLegibility: true
    });

    // Atendente mantém zoom padrão 100%
    expect(AppStore.getUserAccessibilityPreferences(tenantId, attendantUser.id)).toEqual(DEFAULT_ACCESSIBILITY_PREFS);
  });

  it('3. resolveNewOrderGlobalShortcut reconhece Ctrl+I (novo item) e Ctrl+Enter (emitir OS) ignorando teclas comuns', () => {
    expect(
      resolveNewOrderGlobalShortcut({ key: 'i', ctrlKey: true, metaKey: false, altKey: false })
    ).toBe('ADD_ITEM');
    expect(
      resolveNewOrderGlobalShortcut({ key: 'I', ctrlKey: true, metaKey: false, altKey: false })
    ).toBe('ADD_ITEM');
    expect(
      resolveNewOrderGlobalShortcut({ key: 'Enter', ctrlKey: true, metaKey: false, altKey: false })
    ).toBe('SUBMIT');
    expect(
      resolveNewOrderGlobalShortcut({ key: 'Enter', ctrlKey: false, metaKey: true, altKey: false })
    ).toBe('SUBMIT');

    // Teclas sem Ctrl/Cmd não disparam ações globais
    expect(
      resolveNewOrderGlobalShortcut({ key: 'i', ctrlKey: false, metaKey: false, altKey: false })
    ).toBeNull();
    expect(
      resolveNewOrderGlobalShortcut({ key: 'Enter', ctrlKey: false, metaKey: false, altKey: false })
    ).toBeNull();
  });
});

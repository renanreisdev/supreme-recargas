import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppStore, MOCK_COMPANY_SUPREME } from '@/lib/store';
import { matchesServiceOrderSearch } from '@/lib/search-utils';
import {
  DEFAULT_KEYBOARD_SHORTCUTS,
  cycleSidebarMode,
  eventToShortcutCombo,
  findShortcutConflict,
  formatShortcutForDisplay,
  getOrderedVisibleColumnIds,
  matchesShortcutEvent,
  normalizeShortcutCombo,
  normalizeTableColumnConfig
} from '@/lib/user-ui-preferences';

describe('NFC-e na Baixa Externa, Atalhos Personalizáveis, Menu Lateral 3 Estágios e Colunas Configuráveis', () => {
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
      localStorage: fakeStorage,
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
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
  });

  it('1. deliverServiceOrder persiste nfce_number, bloqueia baixa externa sem NFC-e quando obrigatório e permite busca por NFC-e', () => {
    const cust = AppStore.addCustomer(
      { tenant_id: tenantId, name: 'Cliente NFCe', phone: '11999990009' },
      'Atendente'
    );
    const srv = AppStore.addService(
      { tenant_id: tenantId, name: 'Recarga Teste', code: 'REC_NFCE', default_price: 40, is_active: true },
      'Admin'
    );
    const model = AppStore.addModel(
      { tenant_id: tenantId, category_id: 'cat-cart', name: 'HP 664 Preto', is_active: true },
      'Admin'
    );

    AppStore.updateSettings(
      tenantId,
      {
        external_payment_mode: true,
        require_nfce_on_external_delivery: true,
        cash_register_policy: 'DISABLED'
      },
      'Admin'
    );

    const os = AppStore.addServiceOrder(
      {
        tenant_id: tenantId,
        customer_id: cust.id,
        opened_by: 'u-1',
        opened_by_name: 'Atendente',
        items: [
          {
            model_id: model.id,
            internal_identifier: 'NF-001',
            services: [{ service_id: srv.id, quantity: 1, unit_price: 40 }]
          }
        ]
      },
      'Atendente'
    );

    // Sem NFC-e deve bloquear
    expect(() =>
      AppStore.deliverServiceOrder(
        os.id,
        {
          receiver_name: 'Cliente NFCe',
          external_payment_confirmed: true
        },
        'Atendente'
      )
    ).toThrow(/NFC-e/);

    // Com NFC-e deve concluir e gravar em delivery_info + auditoria + closed_at
    const delivered = AppStore.deliverServiceOrder(
      os.id,
      {
        receiver_name: 'Cliente NFCe',
        external_payment_confirmed: true,
        nfce_number: '12639'
      },
      'Atendente'
    );

    expect(delivered.status).toBe('ENTREGUE');
    expect(delivered.closed_at).toBeTruthy();
    expect(delivered.delivery_info?.nfce_number).toBe('12639');
    expect(matchesServiceOrderSearch(delivered, '12639')).toBe(true);
    expect(
      AppStore.getAuditLogs(tenantId).some(l => l.resource_id === os.id && l.details?.includes('NFC-e #12639'))
    ).toBe(true);
  });

  it('2. Helpers de atalhos personalizados normalizam combinações, detectam conflitos e reconhecem eventos do teclado', () => {
    expect(normalizeShortcutCombo('ctrl+enter')).toBe('Ctrl+Enter');
    expect(normalizeShortcutCombo('alt + s')).toBe('Alt+S');
    expect(normalizeShortcutCombo('a')).toBe(''); // letra isolada rejeitada para não bloquear digitação
    expect(normalizeShortcutCombo('F8')).toBe('F8');

    const comboFromAltS = eventToShortcutCombo({
      key: 'ß', // layout macOS/internacional alterando key com Alt
      code: 'KeyS',
      ctrlKey: false,
      metaKey: false,
      altKey: true,
      shiftKey: false
    });
    expect(comboFromAltS).toBe('Alt+S');

    expect(
      matchesShortcutEvent(
        { key: 'Enter', code: 'Enter', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false },
        DEFAULT_KEYBOARD_SHORTCUTS.global_save
      )
    ).toBe(true);

    expect(
      matchesShortcutEvent(
        { key: 'ArrowRight', code: 'ArrowRight', ctrlKey: false, metaKey: false, altKey: true, shiftKey: false },
        DEFAULT_KEYBOARD_SHORTCUTS.kanban_status_next
      )
    ).toBe(true);

    expect(formatShortcutForDisplay('Alt+ArrowRight')).toBe('Alt+→');

    const conflict = findShortcutConflict(DEFAULT_KEYBOARD_SHORTCUTS, 'kanban_status_focus', 'Ctrl+Enter');
    expect(conflict).toBe('global_save');
  });

  it('3. Alternância de 3 estágios do menu lateral e configuração de ordem/visibilidade de colunas por usuário', () => {
    expect(cycleSidebarMode('EXPANDED')).toBe('COMPACT');
    expect(cycleSidebarMode('COMPACT')).toBe('HIDDEN');
    expect(cycleSidebarMode('HIDDEN')).toBe('EXPANDED');

    const allCols = ['order_number', 'customer', 'items', 'opened_at', 'closed_at', 'nfce', 'status', 'actions'];
    const normalized = normalizeTableColumnConfig(
      {
        order: ['order_number', 'closed_at', 'customer', 'inexistent_col'],
        hidden: ['nfce']
      },
      allCols
    );

    // Mantém ordem personalizada, descarta coluna inexistente e anexa novas colunas ao fim
    expect(normalized.order.slice(0, 3)).toEqual(['order_number', 'closed_at', 'customer']);
    expect(normalized.order).not.toContain('inexistent_col');
    expect(normalized.order).toContain('actions');

    const visible = getOrderedVisibleColumnIds(allCols, normalized);
    expect(visible).not.toContain('nfce');
    expect(visible.indexOf('closed_at')).toBeLessThan(visible.indexOf('customer'));

    // Persistência isolada por usuário em AppStore
    const profiles = AppStore.getAllProfiles();
    const u1 = profiles[0]?.id || 'user-a';
    const u2 = profiles[1]?.id || 'user-b';

    AppStore.saveUserUiPreferences(tenantId, u1, {
      sidebarMode: 'COMPACT',
      shortcuts: { global_save: 'F9' },
      tableColumns: { entradas: normalized }
    });

    const p1 = AppStore.getUserUiPreferences(tenantId, u1);
    const p2 = AppStore.getUserUiPreferences(tenantId, u2);

    expect(p1.sidebarMode).toBe('COMPACT');
    expect(p1.shortcuts.global_save).toBe('F9');
    expect(p1.tableColumns.entradas?.order.slice(0, 3)).toEqual(['order_number', 'closed_at', 'customer']);

    expect(p2.sidebarMode).toBe('EXPANDED');
    expect(p2.shortcuts.global_save).toBe('Ctrl+Enter');

    // Retrocompatibilidade: quando novas colunas opcionais (ocultas por padrão) são adicionadas após usuário já ter salvo preferência antiga
    const expandedCols = [...allCols, 'attendant', 'technician', 'payment_methods'];
    const migrated = normalizeTableColumnConfig(
      {
        order: ['order_number', 'closed_at', 'customer', 'items', 'opened_at', 'nfce', 'status', 'actions'],
        hidden: ['nfce']
      },
      expandedCols,
      ['nfce', 'attendant', 'technician', 'payment_methods']
    );
    expect(migrated.order.slice(0, 3)).toEqual(['order_number', 'closed_at', 'customer']);
    expect(migrated.hidden).toContain('attendant');
    expect(migrated.hidden).toContain('technician');
    expect(migrated.hidden).toContain('payment_methods');

    // Quando o usuário exibe uma das novas colunas, ela permanece visível ao renormalizar
    const withTechEnabled = normalizeTableColumnConfig(
      {
        order: migrated.order,
        hidden: migrated.hidden.filter(id => id !== 'technician')
      },
      expandedCols,
      ['nfce', 'attendant', 'technician', 'payment_methods']
    );
    expect(withTechEnabled.hidden).not.toContain('technician');
    expect(withTechEnabled.hidden).toContain('attendant');
  });
});

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  DEFAULT_KANBAN_ALERT_SETTINGS,
  detectNewIncomingOrders,
  loadKanbanAlertSettings,
  normalizeKanbanAlertSettings,
  resolveVerdictKeyboardShortcut,
  saveKanbanAlertSettings
} from '@/lib/kanban-alerts';
import { ServiceOrderItem } from '@/types';

describe('Kanban: Alerta Sonoro de Nova OS & Atalhos de Teclado de Parecer Técnico', () => {
  const memStorage = new Map<string, string>();
  const origLocalStorage = (globalThis as any).localStorage;

  beforeEach(() => {
    memStorage.clear();
    (globalThis as any).localStorage = {
      getItem: (k: string) => memStorage.get(k) ?? null,
      setItem: (k: string, v: string) => memStorage.set(k, String(v)),
      removeItem: (k: string) => memStorage.delete(k),
      clear: () => memStorage.clear()
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (globalThis as any).localStorage = origLocalStorage;
  });

  it('1. Normaliza e persiste tipo do som e volume/altura (0-100) por empresa e usuário', () => {
    expect(loadKanbanAlertSettings('tenant-1', 'usr-1')).toEqual(DEFAULT_KANBAN_ALERT_SETTINGS);

    const normalized = normalizeKanbanAlertSettings({
      enabled: false,
      soundType: 'SOM_INVALIDO',
      volume: 140
    });
    expect(normalized).toEqual({
      enabled: false,
      soundType: 'SINO',
      volume: 100
    });

    const saved = saveKanbanAlertSettings(
      'tenant-1',
      { enabled: true, soundType: 'ALERTA_FORTE', volume: 85 },
      'usr-tech'
    );
    expect(saved).toEqual({ enabled: true, soundType: 'ALERTA_FORTE', volume: 85 });
    expect(loadKanbanAlertSettings('tenant-1', 'usr-tech')).toEqual({
      enabled: true,
      soundType: 'ALERTA_FORTE',
      volume: 85
    });
    // Outro usuário não herda configuração sobrescrita do colega
    expect(loadKanbanAlertSettings('tenant-1', 'usr-other')).toEqual(DEFAULT_KANBAN_ALERT_SETTINGS);
  });

  it('2. Detecta apenas novas OS ativas que entraram no Kanban sem alertar OS antigas ou já entregues', () => {
    const previousOrderIds = new Set(['ord-1']);
    const items: ServiceOrderItem[] = [
      {
        id: 'it-1',
        tenant_id: 'tenant-1',
        service_order_id: 'ord-1',
        order_number: '2026-000001',
        customer_name: 'Cliente Antigo',
        model_id: 'mod-1',
        item_index: 1,
        internal_identifier: '1111',
        current_state_id: 'st-1',
        status: 'EM_RECARGA',
        subtotal_amount: 25,
        discount_amount: 0,
        total_amount: 25,
        received_at: '2026-12-04T10:00:00Z',
        created_at: '2026-12-04T10:00:00Z',
        updated_at: '2026-12-04T10:00:00Z'
      },
      {
        id: 'it-2',
        tenant_id: 'tenant-1',
        service_order_id: 'ord-2',
        order_number: '2026-000002',
        customer_name: 'Novo Cliente',
        model_id: 'mod-1',
        model: { id: 'mod-1', tenant_id: 'tenant-1', category_id: 'cat-1', name: 'HP 664 Preto', is_active: true },
        item_index: 1,
        internal_identifier: '2222',
        current_state_id: 'st-1',
        status: 'RECEBIDO',
        subtotal_amount: 25,
        discount_amount: 0,
        total_amount: 25,
        received_at: '2026-12-04T10:05:00Z',
        created_at: '2026-12-04T10:05:00Z',
        updated_at: '2026-12-04T10:05:00Z'
      },
      {
        id: 'it-3',
        tenant_id: 'tenant-1',
        service_order_id: 'ord-2',
        order_number: '2026-000002',
        customer_name: 'Novo Cliente',
        model_id: 'mod-2',
        item_index: 2,
        internal_identifier: '3333',
        current_state_id: 'st-1',
        status: 'RECEBIDO',
        subtotal_amount: 25,
        discount_amount: 0,
        total_amount: 25,
        received_at: '2026-12-04T10:05:00Z',
        created_at: '2026-12-04T10:05:00Z',
        updated_at: '2026-12-04T10:05:00Z'
      },
      {
        id: 'it-4',
        tenant_id: 'tenant-1',
        service_order_id: 'ord-3',
        order_number: '2026-000003',
        customer_name: 'Já Entregue',
        model_id: 'mod-1',
        item_index: 1,
        internal_identifier: '4444',
        current_state_id: 'st-ent',
        status: 'ENTREGUE',
        subtotal_amount: 25,
        discount_amount: 0,
        total_amount: 25,
        received_at: '2026-12-04T10:06:00Z',
        created_at: '2026-12-04T10:06:00Z',
        updated_at: '2026-12-04T10:06:00Z'
      }
    ];

    const incoming = detectNewIncomingOrders(previousOrderIds, items);
    expect(incoming).toHaveLength(1);
    expect(incoming[0]).toEqual({
      orderId: 'ord-2',
      orderNumber: '2026-000002',
      customerName: 'Novo Cliente',
      itemCount: 2,
      firstModelName: 'HP 664 Preto'
    });
  });

  it('3. Atalhos de teclado selecionam parecer via 1-9, Alt+1-9 (mesmo digitando), Alt+setas/P, Ctrl+Enter e Esc', () => {
    // Tecla 2 sem foco em campo de texto seleciona o segundo parecer (índice 1)
    expect(
      resolveVerdictKeyboardShortcut({
        key: '2',
        code: 'Digit2',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        isTypingTarget: false,
        verdictCount: 5
      })
    ).toEqual({ type: 'SELECT_INDEX', index: 1 });

    // Tecla 2 enquanto digita peso/nota NÃO troca o parecer acidentalmente
    expect(
      resolveVerdictKeyboardShortcut({
        key: '2',
        code: 'Digit2',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        isTypingTarget: true,
        verdictCount: 5
      })
    ).toBeNull();

    // Mas Alt+3 funciona MESMO quando o cursor está digitando num input
    expect(
      resolveVerdictKeyboardShortcut({
        key: '3',
        code: 'Digit3',
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        isTypingTarget: true,
        verdictCount: 5
      })
    ).toEqual({ type: 'SELECT_INDEX', index: 2 });

    // Índice fora do total de pareceres cadastrados retorna null
    expect(
      resolveVerdictKeyboardShortcut({
        key: '9',
        code: 'Digit9',
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        isTypingTarget: false,
        verdictCount: 4
      })
    ).toBeNull();

    // Alt+P / Alt+ArrowDown / Alt+ArrowUp alternam pareceres
    expect(
      resolveVerdictKeyboardShortcut({
        key: 'p',
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        isTypingTarget: true,
        verdictCount: 4
      })
    ).toEqual({ type: 'CYCLE', delta: 1 });

    expect(
      resolveVerdictKeyboardShortcut({
        key: 'ArrowUp',
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        isTypingTarget: false,
        verdictCount: 4
      })
    ).toEqual({ type: 'CYCLE', delta: -1 });

    // Ctrl+Enter salva e Escape fecha
    expect(
      resolveVerdictKeyboardShortcut({
        key: 'Enter',
        altKey: false,
        ctrlKey: true,
        metaKey: false,
        isTypingTarget: true,
        verdictCount: 4
      })
    ).toEqual({ type: 'SAVE' });

    expect(
      resolveVerdictKeyboardShortcut({
        key: 'Escape',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        isTypingTarget: true,
        verdictCount: 4
      })
    ).toEqual({ type: 'CLOSE' });
  });
});

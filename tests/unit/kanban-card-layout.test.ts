import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  DEFAULT_KANBAN_CARD_LAYOUT,
  KANBAN_CARD_PRESETS,
  addElementToLayout,
  findElementPosition,
  formatElapsedCompact,
  getExpectedDeadlineState,
  getHiddenElements,
  getVisibleElementIds,
  isDefaultKanbanCardLayout,
  moveElementInLayout,
  moveElementRowDirection,
  normalizeKanbanCardLayout,
  removeElementFromLayout,
  setElementRowMode,
  setLayoutDensity,
  updateElementStyleInLayout
} from '@/lib/kanban-card-layout';
import { normalizeUserUiPreferences } from '@/lib/user-ui-preferences';
import { AppStore } from '@/lib/store';

describe('Kanban Card Layout Builder & Per-User Persistence', () => {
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
      localStorage: fakeStorage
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
  });

  it('normalizes malformed inputs, deduplicates IDs, enforces max 3 items per row and falls back to default', () => {
    expect(isDefaultKanbanCardLayout(normalizeKanbanCardLayout(null))).toBe(true);

    const normalized = normalizeKanbanCardLayout({
      density: 'compact',
      rows: [
        {
          id: 'r1',
          items: [
            { id: 'order_number', size: 'lg', bold: true },
            { id: 'internal_identifier', size: 'xl', bold: true },
            { id: 'model_name', size: 'sm', bold: false },
            { id: 'customer_name', size: 'md', bold: true }, // overflow > 3
            { id: 'order_number', size: 'sm', bold: false }, // duplicate
            { id: 'invalid_field', size: 'md', bold: false } // invalid
          ]
        },
        { id: 'empty-row', items: [] }
      ]
    });

    expect(normalized.density).toBe('compact');
    expect(normalized.rows.length).toBe(2);
    expect(normalized.rows[0].items.map(i => i.id)).toEqual([
      'order_number',
      'internal_identifier',
      'model_name'
    ]);
    expect(normalized.rows[1].items.map(i => i.id)).toEqual(['customer_name']);
    expect(isDefaultKanbanCardLayout(normalized)).toBe(false);
  });

  it('adds, moves between rows, moves side-by-side, and removes elements while never leaving 0 visible elements', () => {
    let layout = normalizeKanbanCardLayout(DEFAULT_KANBAN_CARD_LAYOUT);

    // Add expected_at
    layout = addElementToLayout(layout, 'expected_at');
    expect(getVisibleElementIds(layout).has('expected_at')).toBe(true);

    // Move expected_at side-by-side right of customer_name
    const customerPos = findElementPosition(layout, 'customer_name')!;
    layout = moveElementInLayout(layout, 'expected_at', {
      type: 'same-row',
      rowIndex: customerPos.rowIndex,
      side: 'right',
      targetElementId: 'customer_name'
    });
    const newCustomerPos = findElementPosition(layout, 'customer_name')!;
    const expectedPos = findElementPosition(layout, 'expected_at')!;
    expect(expectedPos.rowIndex).toBe(newCustomerPos.rowIndex);
    expect(expectedPos.itemIndex).toBe(1);

    // Move customer_name to its own new row at index 0
    layout = moveElementInLayout(layout, 'customer_name', { type: 'new-row', rowIndex: 0 });
    expect(layout.rows[0].items.map(i => i.id)).toEqual(['customer_name']);

    // Remove all elements except one -> last removal must be blocked
    const allIds = Array.from(getVisibleElementIds(layout));
    for (const id of allIds) {
      layout = removeElementFromLayout(layout, id);
    }
    expect(getVisibleElementIds(layout).size).toBe(1);
  });

  it('updates size, bold, row pairing/splitting, direction and density cleanly', () => {
    let layout = normalizeKanbanCardLayout(DEFAULT_KANBAN_CARD_LAYOUT);
    layout = updateElementStyleInLayout(layout, 'model_name', { size: 'xl', bold: false });
    const modelPos = findElementPosition(layout, 'model_name')!;
    expect(modelPos.config.size).toBe('xl');
    expect(modelPos.config.bold).toBe(false);

    // Split order_number from row 1 into its own line
    layout = setElementRowMode(layout, 'order_number', 'full');
    expect(layout.rows[0].items.map(i => i.id)).toEqual(['internal_identifier']);
    expect(layout.rows[1].items.map(i => i.id)).toEqual(['order_number']);

    // Move order_number back up
    layout = moveElementRowDirection(layout, 'order_number', 'up');
    expect(layout.rows[0].items.map(i => i.id)).toEqual(['order_number']);

    // Pair order_number with next row (internal_identifier)
    layout = setElementRowMode(layout, 'order_number', 'pair');
    expect(layout.rows[0].items.length).toBe(2);

    layout = setLayoutDensity(layout, 'spacious');
    expect(layout.density).toBe('spacious');
  });

  it('hides financial item_total from hidden elements drawer when user lacks financial permission', () => {
    const withoutFinancial = getHiddenElements(DEFAULT_KANBAN_CARD_LAYOUT, false);
    const withFinancial = getHiddenElements(DEFAULT_KANBAN_CARD_LAYOUT, true);

    expect(withoutFinancial.some(el => el.id === 'item_total')).toBe(false);
    expect(withFinancial.some(el => el.id === 'item_total')).toBe(true);
  });

  it('formats elapsed time and deadline state accurately', () => {
    const baseNow = new Date(2026, 11, 10, 14, 0, 0).getTime();
    expect(formatElapsedCompact(new Date(baseNow - 25 * 60000).toISOString(), baseNow)).toBe('25min');
    expect(formatElapsedCompact(new Date(baseNow - 135 * 60000).toISOString(), baseNow)).toBe('2h 15m');
    expect(formatElapsedCompact(new Date(baseNow - 26 * 3600000).toISOString(), baseNow)).toBe('1d 2h');

    const yesterday = new Date(2026, 11, 9, 18, 0, 0).toISOString();
    const today = new Date(2026, 11, 10, 18, 0, 0).toISOString();
    const tomorrow = new Date(2026, 11, 11, 18, 0, 0).toISOString();

    expect(getExpectedDeadlineState(yesterday, baseNow)?.status).toBe('overdue');
    expect(getExpectedDeadlineState(today, baseNow)?.status).toBe('today');
    expect(getExpectedDeadlineState(tomorrow, baseNow)?.status).toBe('upcoming');
  });

  it('persists kanbanCardLayout independently per user via AppStore.saveUserUiPreferences', () => {
    const compactPreset = KANBAN_CARD_PRESETS.find(p => p.id === 'compact')!.layout;
    const technicalPreset = KANBAN_CARD_PRESETS.find(p => p.id === 'technical')!.layout;

    AppStore.saveUserUiPreferences('tenant-1', 'user-a', {
      kanbanCardLayout: compactPreset
    });
    AppStore.saveUserUiPreferences('tenant-1', 'user-b', {
      kanbanCardLayout: technicalPreset
    });

    const prefsA = AppStore.getUserUiPreferences('tenant-1', 'user-a');
    const prefsB = AppStore.getUserUiPreferences('tenant-1', 'user-b');
    const prefsC = AppStore.getUserUiPreferences('tenant-1', 'user-c');

    expect(prefsA.kanbanCardLayout?.density).toBe('compact');
    expect(prefsB.kanbanCardLayout?.rows[0].items[0].id).toBe('internal_identifier');
    expect(prefsB.kanbanCardLayout?.rows[0].items[0].size).toBe('xl');
    expect(prefsC.kanbanCardLayout).toBeUndefined();

    const renormalized = normalizeUserUiPreferences(prefsB);
    expect(renormalized.kanbanCardLayout?.rows[0].items[0].id).toBe('internal_identifier');
  });
});

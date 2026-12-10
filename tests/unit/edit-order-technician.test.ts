import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppStore } from '@/lib/store';
import type { Profile, ServiceOrder } from '@/types';

describe('Técnico responsável na OS — sincronização entre itens, Editar OS e Kanban', () => {
  const memStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;

  const tenantId = '11111111-1111-4111-8111-111111111111';
  const techRafaelId = '22222222-2222-4222-8222-222222222222';
  const techLucasId = '33333333-3333-4333-8333-333333333333';
  const orderId = '44444444-4444-4444-8444-444444444444';
  const itemId = '55555555-5555-4555-8555-555555555555';

  const makeProfiles = (): Profile[] => [
    {
      id: techRafaelId,
      tenant_id: tenantId,
      full_name: 'Rafael Gonçalves',
      email: 'rafael@workprint.com',
      role: 'TECNICO',
      is_active: true,
      created_at: '2026-12-01T10:00:00.000Z'
    },
    {
      id: techLucasId,
      tenant_id: tenantId,
      full_name: 'Lucas Mendes',
      email: 'lucas@workprint.com',
      role: 'TECNICO',
      is_active: true,
      created_at: '2026-12-01T10:00:00.000Z'
    }
  ];

  const makeOrderWithItemTechOnly = (): ServiceOrder => ({
    id: orderId,
    tenant_id: tenantId,
    order_number: '2026-000025',
    order_sequence: 25,
    order_year: 2026,
    customer_id: '66666666-6666-4666-8666-666666666666',
    opened_by: '77777777-7777-4777-8777-777777777777',
    opened_at: '2026-12-04T15:22:00.000Z',
    // Simula OS onde o técnico foi assumido na bancada apenas no item
    assigned_technician_id: undefined,
    assigned_technician_name: 'Rafael Gonçalves',
    status: 'PRONTA',
    financial_status: 'PAGO',
    subtotal_amount: 0,
    discount_amount: 0,
    surcharge_amount: 0,
    total_amount: 0,
    paid_amount: 0,
    remaining_amount: 0,
    tracking_token: 'tok-25',
    items: [
      {
        id: itemId,
        tenant_id: tenantId,
        service_order_id: orderId,
        model_id: '88888888-8888-4888-8888-888888888888',
        item_index: 1,
        internal_identifier: '4749',
        current_state_id: 'FINALIZADO',
        status: 'FINALIZADO',
        assigned_technician_id: techRafaelId,
        assigned_technician_name: 'Rafael Gonçalves',
        subtotal_amount: 0,
        discount_amount: 0,
        total_amount: 0,
        received_at: '2026-12-04T15:22:00.000Z',
        created_at: '2026-12-04T15:22:00.000Z',
        updated_at: '2026-12-04T15:22:00.000Z'
      }
    ],
    created_at: '2026-12-04T15:22:00.000Z'
  });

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

  it('1. Editar apenas observações preserva o técnico dos itens sem limpar nem disparar update desnecessário nos itens', () => {
    const mutationSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined);
    const store = (AppStore as any).getStoreData();
    store.profiles = makeProfiles();
    store.serviceOrders = [makeOrderWithItemTechOnly()];
    store.auditLogs = [];
    (AppStore as any).saveStoreData(store);

    const updated = AppStore.updateServiceOrderDetails(
      orderId,
      {
        assigned_technician_id: techRafaelId,
        assigned_technician_name: 'Rafael Gonçalves',
        notes: 'Avisar cliente no WhatsApp'
      },
      'Renan Reis'
    );

    expect(updated.assigned_technician_id).toBe(techRafaelId);
    expect(updated.assigned_technician_name).toBe('Rafael Gonçalves');
    expect(updated.items?.[0].assigned_technician_id).toBe(techRafaelId);
    expect(updated.notes).toBe('Avisar cliente no WhatsApp');

    const mutations = mutationSpy.mock.calls.map(c => c[0]);
    const orderMut = mutations.find(m => m.table === 'service_orders' && m.action === 'UPDATE');
    expect(orderMut?.payload.assigned_technician_id).toBe(techRafaelId);
    expect(orderMut?.payload.assigned_technician_name).toBe('Rafael Gonçalves');
    expect(mutations.some(m => m.table === 'service_order_items')).toBe(false);
  });

  it('2. Trocar técnico em Editar OS atualiza service_orders e itens FINALIZADO (OS PRONTA) no Supabase', () => {
    const mutationSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined);
    const store = (AppStore as any).getStoreData();
    store.profiles = makeProfiles();
    store.serviceOrders = [makeOrderWithItemTechOnly()];
    store.auditLogs = [];
    (AppStore as any).saveStoreData(store);

    const updated = AppStore.updateServiceOrderDetails(
      orderId,
      {
        assigned_technician_id: techLucasId,
        assigned_technician_name: 'Lucas Mendes'
      },
      'Renan Reis'
    );

    expect(updated.assigned_technician_id).toBe(techLucasId);
    expect(updated.assigned_technician_name).toBe('Lucas Mendes');
    expect(updated.items?.[0].assigned_technician_id).toBe(techLucasId);
    expect(updated.items?.[0].assigned_technician_name).toBe('Lucas Mendes');

    const mutations = mutationSpy.mock.calls.map(c => c[0]);
    const orderMut = mutations.find(m => m.table === 'service_orders' && m.action === 'UPDATE');
    expect(orderMut?.payload.assigned_technician_id).toBe(techLucasId);
    expect(orderMut?.payload.assigned_technician_name).toBe('Lucas Mendes');

    const itemMut = mutations.find(m => m.table === 'service_order_items' && m.action === 'UPDATE');
    expect(itemMut?.matchValue).toBe(itemId);
    expect(itemMut?.payload.assigned_technician_id).toBe(techLucasId);
    expect(itemMut?.payload.assigned_technician_name).toBe('Lucas Mendes');
  });

  it('3. Limpar técnico para vazio ("Nenhum") zera técnico em service_orders e service_order_items', () => {
    const mutationSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined);
    const store = (AppStore as any).getStoreData();
    store.profiles = makeProfiles();
    store.serviceOrders = [makeOrderWithItemTechOnly()];
    store.auditLogs = [];
    (AppStore as any).saveStoreData(store);

    const updated = AppStore.updateServiceOrderDetails(
      orderId,
      {
        assigned_technician_id: '',
        assigned_technician_name: undefined
      },
      'Renan Reis'
    );

    expect(updated.assigned_technician_id).toBeUndefined();
    expect(updated.assigned_technician_name).toBeUndefined();
    expect(updated.items?.[0].assigned_technician_id).toBeUndefined();

    const mutations = mutationSpy.mock.calls.map(c => c[0]);
    const orderMut = mutations.find(m => m.table === 'service_orders' && m.action === 'UPDATE');
    expect(orderMut?.payload.assigned_technician_id).toBeNull();
    expect(orderMut?.payload.assigned_technician_name).toBeNull();

    const itemMut = mutations.find(m => m.table === 'service_order_items' && m.action === 'UPDATE');
    expect(itemMut?.payload.assigned_technician_id).toBeNull();
    expect(itemMut?.payload.assigned_technician_name).toBeNull();
  });

  it('4. Atribuir técnico no Kanban (updateOrderItemStatus) persiste assigned_technician_id/name também em service_orders', () => {
    const mutationSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined);
    const baseOrder = makeOrderWithItemTechOnly();
    baseOrder.assigned_technician_id = undefined;
    baseOrder.assigned_technician_name = undefined;
    baseOrder.items![0].assigned_technician_id = undefined;
    baseOrder.items![0].assigned_technician_name = undefined;
    baseOrder.items![0].status = 'RECEBIDO';
    baseOrder.status = 'ABERTA';

    const store = (AppStore as any).getStoreData();
    store.profiles = makeProfiles();
    store.serviceOrders = [baseOrder];
    store.auditLogs = [];
    (AppStore as any).saveStoreData(store);

    AppStore.updateOrderItemStatus(
      itemId,
      {
        assigned_technician_id: techRafaelId,
        status: 'EM_RECARGA'
      },
      'Rafael Gonçalves'
    );

    const savedOrder = (AppStore as any).getStoreData().serviceOrders[0] as ServiceOrder;
    expect(savedOrder.assigned_technician_id).toBe(techRafaelId);
    expect(savedOrder.assigned_technician_name).toBe('Rafael Gonçalves');

    const mutations = mutationSpy.mock.calls.map(c => c[0]);
    const orderMut = mutations.find(m => m.table === 'service_orders' && m.action === 'UPDATE');
    expect(orderMut?.payload.assigned_technician_id).toBe(techRafaelId);
    expect(orderMut?.payload.assigned_technician_name).toBe('Rafael Gonçalves');
  });
});

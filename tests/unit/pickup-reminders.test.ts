import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  AppStore,
  DEFAULT_PERMISSION_GROUPS,
  MOCK_COMPANY_SUPREME
} from '@/lib/store';
import {
  DEFAULT_PICKUP_REMINDER_CONFIG,
  evaluateOrderPickupStatus,
  getOverduePickupSummary,
  getPendingPickupOrders,
  normalizePickupReminderConfig
} from '@/lib/pickup-reminders';
import { buildWhatsAppOrderMessage } from '@/lib/whatsapp-messages';
import { ServiceOrder } from '@/types';

describe('Módulo: Controle de OS Não Retiradas (Retiradas Pendentes & Régua)', () => {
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

  it('deve normalizar valores da régua de retirada com limites mínimos seguros', () => {
    expect(normalizePickupReminderConfig(undefined)).toEqual(DEFAULT_PICKUP_REMINDER_CONFIG);
    expect(
      normalizePickupReminderConfig({
        enabled: false,
        first_alert_days: 0,
        recurrence_days: -2,
        max_reminders: 0,
        critical_days: 3,
        dispatch_mode: 'AUTO_WHATSAPP_API'
      })
    ).toEqual({
      enabled: false,
      first_alert_days: 1,
      recurrence_days: 1,
      max_reminders: 0,
      critical_days: 3,
      dispatch_mode: 'AUTO_WHATSAPP_API'
    });
  });

  it('deve avaliar estágio (No Prazo, Alerta, Crítico), vencimento diário, recorrência, limite, notas e adiamento', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const daysAgo = (d: number) => new Date(now.getTime() - d * 86400000).toISOString();

    const makeOrder = (readyDaysAgo: number, pickupReminders: any[] = []): ServiceOrder =>
      ({
        id: `os-${readyDaysAgo}`,
        tenant_id: MOCK_COMPANY_SUPREME.id,
        order_number: `OS-${readyDaysAgo}`,
        order_sequence: 1,
        order_year: 2026,
        customer_id: 'c1',
        opened_by: 'u1',
        opened_at: daysAgo(readyDaysAgo + 1),
        closed_at: daysAgo(readyDaysAgo),
        status: 'PRONTA',
        financial_status: 'PENDENTE',
        subtotal_amount: 100,
        discount_amount: 0,
        surcharge_amount: 0,
        total_amount: 100,
        paid_amount: 0,
        remaining_amount: 100,
        tracking_token: 'tok',
        pickup_reminders: pickupReminders,
        created_at: daysAgo(readyDaysAgo + 1)
      }) as ServiceOrder;

    const cfg = {
      enabled: true,
      first_alert_days: 7,
      recurrence_days: 5,
      max_reminders: 3,
      critical_days: 30,
      dispatch_mode: 'MANUAL_WHATSAPP_WEB' as const
    };

    // 1. Pronta há 3 dias -> No Prazo, próximo aviso em 4d
    const onTime = evaluateOrderPickupStatus(makeOrder(3), cfg, now);
    expect(onTime.stage).toBe('ON_TIME');
    expect(onTime.daysReady).toBe(3);
    expect(onTime.isDueToday).toBe(false);
    expect(onTime.nextReminderInDays).toBe(4);

    // 2. Pronta há 8 dias sem avisos -> Alerta, vence hoje (#1)
    const alertFirst = evaluateOrderPickupStatus(makeOrder(8), cfg, now);
    expect(alertFirst.stage).toBe('ALERT');
    expect(alertFirst.isDueToday).toBe(true);
    expect(alertFirst.nextReminderNumber).toBe(1);

    // 3. 1 aviso enviado há 2 dias + 1 anotação -> nota não conta como aviso, próx. em 3d
    const waitingRecurrence = evaluateOrderPickupStatus(
      makeOrder(10, [
        { id: 'r1', sent_at: daysAgo(2), channel: 'WHATSAPP_WEB', status: 'SENT', sent_by: 'Ana', reminder_number: 1 },
        { id: 'n1', sent_at: daysAgo(1), channel: 'NOTE', status: 'NOTE', sent_by: 'Ana', note: 'Vai passar sexta' }
      ]),
      cfg,
      now
    );
    expect(waitingRecurrence.sentCount).toBe(1);
    expect(waitingRecurrence.isDueToday).toBe(false);
    expect(waitingRecurrence.nextReminderInDays).toBe(3);

    // 4. 1 aviso enviado há 5 dias -> recorrência venceu hoje (#2)
    const dueRecurrence = evaluateOrderPickupStatus(
      makeOrder(12, [
        { id: 'r1', sent_at: daysAgo(5), channel: 'WHATSAPP_API', status: 'DELIVERED', sent_by: 'Meta', reminder_number: 1 }
      ]),
      cfg,
      now
    );
    expect(dueRecurrence.isDueToday).toBe(true);
    expect(dueRecurrence.nextReminderNumber).toBe(2);

    // 5. Adiado até daqui 4 dias -> isSnoozed pausa isDueToday
    const snoozed = evaluateOrderPickupStatus(
      makeOrder(12, [
        { id: 'n2', sent_at: daysAgo(0), channel: 'NOTE', status: 'NOTE', sent_by: 'Ana', snooze_until: daysAgo(-4) }
      ]),
      cfg,
      now
    );
    expect(snoozed.isSnoozed).toBe(true);
    expect(snoozed.isDueToday).toBe(false);

    // 6. Crítico (+30d) e limite atingido (3 avisos)
    const criticalMaxed = evaluateOrderPickupStatus(
      makeOrder(35, [
        { id: 'r1', sent_at: daysAgo(25), channel: 'WHATSAPP_WEB', status: 'SENT', sent_by: 'Ana' },
        { id: 'r2', sent_at: daysAgo(15), channel: 'WHATSAPP_WEB', status: 'SENT', sent_by: 'Ana' },
        { id: 'r3', sent_at: daysAgo(8), channel: 'WHATSAPP_WEB', status: 'SENT', sent_by: 'Ana' }
      ]),
      cfg,
      now
    );
    expect(criticalMaxed.stage).toBe('CRITICAL');
    expect(criticalMaxed.reachedMaxReminders).toBe(true);
    expect(criticalMaxed.isDueToday).toBe(false);
    expect(criticalMaxed.nextReminderInDays).toBeNull();
  });

  it('deve persistir pickup_reminder_config em settings, registrar histórico no AppStore e renderizar template pickup_reminder', () => {
    const company = AppStore.addCompany(
      { trade_name: 'Oficina Retiradas Teste', corporate_name: 'Oficina Retiradas Ltda' },
      undefined,
      'a1000000-0000-0000-0000-000000000003'
    );

    const updatedSettings = AppStore.updateSettings(
      company.id,
      {
        pickup_reminder_config: {
          enabled: true,
          first_alert_days: 5,
          recurrence_days: 3,
          max_reminders: 5,
          critical_days: 20,
          dispatch_mode: 'AUTO_WHATSAPP_API'
        }
      },
      'Admin Teste'
    );
    expect(updatedSettings.pickup_reminder_config?.first_alert_days).toBe(5);
    expect(updatedSettings.pickup_reminder_config?.dispatch_mode).toBe('AUTO_WHATSAPP_API');

    const loadedSettings = AppStore.getSettings(company.id);
    expect(loadedSettings.pickup_reminder_config?.critical_days).toBe(20);

    // Inserir OS pronta simulada no store local para testar addOrderPickupReminder e getPendingPickupOrders
    const data = (AppStore as any).getStoreData();
    const orderId = 'os-pickup-test-1';
    data.serviceOrders = [
      ...(data.serviceOrders || []),
      {
        id: orderId,
        tenant_id: company.id,
        order_number: 'OS-2026-999',
        order_sequence: 999,
        order_year: 2026,
        customer_id: 'cust-1',
        customer: {
          id: 'cust-1',
          tenant_id: company.id,
          name: 'Marcos Oliveira',
          phone: '(11) 98888-7777',
          created_at: new Date().toISOString()
        },
        opened_by: 'u1',
        opened_at: new Date(Date.now() - 10 * 86400000).toISOString(),
        closed_at: new Date(Date.now() - 8 * 86400000).toISOString(),
        status: 'PRONTA',
        financial_status: 'PENDENTE',
        subtotal_amount: 180,
        discount_amount: 0,
        surcharge_amount: 0,
        total_amount: 180,
        paid_amount: 0,
        remaining_amount: 180,
        tracking_token: 'tok-999',
        items: [{ id: 'it-1', model: { name: 'Toner Brother TN-1060' }, internal_identifier: 'TNR-01' }],
        created_at: new Date(Date.now() - 10 * 86400000).toISOString()
      }
    ];
    (AppStore as any).saveStoreData(data);

    const added = AppStore.addOrderPickupReminder(company.id, orderId, {
      channel: 'WHATSAPP_WEB',
      reminder_number: 1,
      sent_by: 'Carlos Atendente',
      status: 'SENT'
    });
    expect(added).not.toBeNull();
    expect(added?.reminder_number).toBe(1);

    const pending = getPendingPickupOrders(
      AppStore.getServiceOrders(company.id),
      loadedSettings.pickup_reminder_config
    );
    expect(pending).toHaveLength(1);
    expect(pending[0].evaluation.sentCount).toBe(1);

    const msg = buildWhatsAppOrderMessage({
      tenantId: company.id,
      companyName: 'Oficina Retiradas Teste',
      order: pending[0].order,
      templateKey: 'pickup_reminder',
      daysReady: pending[0].evaluation.daysReady,
      reminderNumber: pending[0].evaluation.nextReminderNumber
    });
    expect(msg).toContain('Marcos Oliveira');
    expect(msg).toContain('#OS-2026-999');
    expect(msg).toContain('8 dias');
  });

  it('deve restringir manage_pickup_reminders apenas para Administrador nos grupos padrão RBAC', () => {
    const adminGroup = DEFAULT_PERMISSION_GROUPS.find(g => g.default_role === 'ADMINISTRADOR');
    const attendantGroup = DEFAULT_PERMISSION_GROUPS.find(g => g.default_role === 'ATENDENTE');
    const techGroup = DEFAULT_PERMISSION_GROUPS.find(g => g.default_role === 'TECNICO');

    expect(adminGroup?.permissions.view_pickup_reminders).toBe(true);
    expect(adminGroup?.permissions.manage_pickup_reminders).toBe(true);

    expect(attendantGroup?.permissions.view_pickup_reminders).toBe(true);
    expect(attendantGroup?.permissions.manage_pickup_reminders).toBe(false);

    expect(techGroup?.permissions.view_pickup_reminders).toBe(false);
    expect(techGroup?.permissions.manage_pickup_reminders).toBe(false);
  });

  it('deve contar no badge apenas OS com aviso pendente hoje ou em Atraso Crítico, ocultando alertas já avisados e não atrasados', () => {
    const now = new Date('2026-12-12T12:00:00Z');
    const daysAgo = (d: number) => new Date(now.getTime() - d * 86400000).toISOString();

    const makeOrder = (
      id: string,
      readyDaysAgo: number,
      status: ServiceOrder['status'] = 'PRONTA',
      pickupReminders: any[] = []
    ): ServiceOrder =>
      ({
        id,
        tenant_id: MOCK_COMPANY_SUPREME.id,
        order_number: id,
        order_sequence: 1,
        order_year: 2026,
        customer_id: 'c1',
        opened_by: 'u1',
        opened_at: daysAgo(readyDaysAgo + 1),
        closed_at: daysAgo(readyDaysAgo),
        status,
        financial_status: 'PENDENTE',
        subtotal_amount: 100,
        discount_amount: 0,
        surcharge_amount: 0,
        total_amount: 100,
        paid_amount: 0,
        remaining_amount: 100,
        tracking_token: 'tok',
        pickup_reminders: pickupReminders,
        created_at: daysAgo(readyDaysAgo + 1)
      }) as ServiceOrder;

    const cfg = {
      enabled: true,
      first_alert_days: 7,
      recurrence_days: 10,
      max_reminders: 3,
      critical_days: 30,
      dispatch_mode: 'MANUAL_WHATSAPP_WEB' as const
    };

    // Caso 1: apenas OS No Prazo ou já entregue -> badgeCount 0
    expect(
      getOverduePickupSummary([makeOrder('os-on-time', 2), makeOrder('os-delivered', 20, 'ENTREGUE')], cfg, now)
    ).toEqual({
      total: 0,
      alertCount: 0,
      criticalCount: 0,
      dueTodayCount: 0,
      badgeCount: 0
    });

    // Caso 2: OS em Alerta (7d) com Aviso #1 já enviado (isDueToday === false) -> badgeCount 0
    expect(
      getOverduePickupSummary(
        [
          makeOrder('os-on-time', 1),
          makeOrder('os-alert-sent', 7, 'PRONTA', [
            { id: 'r1', sent_at: daysAgo(0), channel: 'WHATSAPP_WEB', status: 'SENT', sent_by: 'Tais', reminder_number: 1 }
          ])
        ],
        cfg,
        now
      )
    ).toEqual({
      total: 1,
      alertCount: 1,
      criticalCount: 0,
      dueTodayCount: 0,
      badgeCount: 0
    });

    // Caso 3: OS em Alerta (7d) ainda NÃO avisada (isDueToday === true) -> badgeCount 1
    expect(
      getOverduePickupSummary([makeOrder('os-alert-pending', 7)], cfg, now)
    ).toEqual({
      total: 1,
      alertCount: 1,
      criticalCount: 0,
      dueTodayCount: 1,
      badgeCount: 1
    });

    // Caso 4: OS em Alerta (10d) adiada -> badgeCount 0
    expect(
      getOverduePickupSummary(
        [
          makeOrder('os-alert-snoozed', 10, 'PRONTA', [
            { id: 'n1', sent_at: daysAgo(0), channel: 'NOTE', status: 'NOTE', sent_by: 'Tais', snooze_until: daysAgo(-3) }
          ])
        ],
        cfg,
        now
      )
    ).toEqual({
      total: 1,
      alertCount: 1,
      criticalCount: 0,
      dueTodayCount: 0,
      badgeCount: 0
    });

    // Caso 5: OS em Atraso Crítico (35d, mesmo com limite atingido) + OS em Alerta vencendo hoje -> badgeCount 2
    expect(
      getOverduePickupSummary(
        [
          makeOrder('os-alert-due', 10),
          makeOrder('os-critical-maxed', 35, 'PRONTA', [
            { id: 'r1', sent_at: daysAgo(25), channel: 'WHATSAPP_WEB', status: 'SENT', sent_by: 'Ana', reminder_number: 1 },
            { id: 'r2', sent_at: daysAgo(15), channel: 'WHATSAPP_WEB', status: 'SENT', sent_by: 'Ana', reminder_number: 2 },
            { id: 'r3', sent_at: daysAgo(5), channel: 'WHATSAPP_WEB', status: 'SENT', sent_by: 'Ana', reminder_number: 3 }
          ])
        ],
        cfg,
        now
      )
    ).toEqual({
      total: 2,
      alertCount: 1,
      criticalCount: 1,
      dueTodayCount: 1,
      badgeCount: 2
    });
  });
});

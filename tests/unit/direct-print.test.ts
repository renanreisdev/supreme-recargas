import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { MOCK_COMPANY_SETTINGS, MOCK_COMPANY_SUPREME } from '@/lib/store';
import {
  buildStructuredReceiptPayload,
  dispatchOrderPrint,
  resolveEffectivePrinterConfig,
  saveTerminalPrinterConfig
} from '@/lib/direct-print';
import { CompanySettings, ServiceOrder } from '@/types';

describe('Impressora Padrão & Impressão Direta (Sem Ctrl+P)', () => {
  const memStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;
  const origFetch = globalThis.fetch;

  const sampleOrder: ServiceOrder = {
    id: 'os-print-1',
    tenant_id: MOCK_COMPANY_SUPREME.id,
    order_number: '2026-000123',
    order_sequence: 123,
    order_year: 2026,
    customer_id: 'cust-1',
    opened_by: 'user-1',
    opened_by_name: 'Ana Atendente',
    opened_at: '2026-12-02T14:00:00.000Z',
    status: 'ABERTA',
    financial_status: 'PENDENTE',
    subtotal_amount: 45,
    discount_amount: 0,
    surcharge_amount: 10,
    total_amount: 55,
    paid_amount: 0,
    remaining_amount: 55,
    tracking_token: 'TRKPRINT123',
    notes: 'Entrega em domicílio',
    created_at: '2026-12-02T14:00:00.000Z',
    customer: {
      id: 'cust-1',
      tenant_id: MOCK_COMPANY_SUPREME.id,
      internal_code: 1,
      name: 'Carlos Pereira',
      phone: '(11) 99999-0000',
      created_at: '2026-01-01T00:00:00.000Z'
    },
    items: [
      {
        id: 'it-1',
        tenant_id: MOCK_COMPANY_SUPREME.id,
        service_order_id: 'os-print-1',
        model_id: 'mod-1',
        item_index: 1,
        internal_identifier: 'SN-HP-664',
        current_state_id: 'st-1',
        status: 'RECEBIDO',
        subtotal_amount: 45,
        discount_amount: 0,
        total_amount: 45,
        received_at: '2026-12-02T14:00:00.000Z',
        created_at: '2026-12-02T14:00:00.000Z',
        updated_at: '2026-12-02T14:00:00.000Z',
        model: {
          id: 'mod-1',
          tenant_id: MOCK_COMPANY_SUPREME.id,
          category_id: 'cat-1',
          name: 'HP 664 Colorido XL',
          is_active: true
        },
        services: [
          {
            id: 'srv-it-1',
            tenant_id: MOCK_COMPANY_SUPREME.id,
            service_order_item_id: 'it-1',
            service_id: 'srv-1',
            service_name: 'Recarga Completa',
            quantity: 1,
            unit_price: 45,
            discount_amount: 0,
            surcharge_amount: 0,
            total_amount: 45,
            status: 'PENDENTE'
          }
        ]
      }
    ]
  };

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
      open: vi.fn(),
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = origFetch;
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
  });

  it('resolveEffectivePrinterConfig usa padrão da empresa e respeita bloqueio/liberação por PC', () => {
    const companySettings: CompanySettings = {
      ...MOCK_COMPANY_SETTINGS,
      print_dispatch_mode: 'HUB_DIRECT',
      allow_per_terminal_printer: true,
      default_printer_mode: 'ESC_POS_NETWORK',
      default_printer_host: '192.168.1.50',
      default_printer_port: 9100
    };

    const resolvedDefault = resolveEffectivePrinterConfig(companySettings);
    expect(resolvedDefault.source).toBe('COMPANY');
    expect(resolvedDefault.mode).toBe('ESC_POS_NETWORK');
    expect(resolvedDefault.networkHost).toBe('192.168.1.50');
    expect(resolvedDefault.networkPort).toBe(9100);
    expect(resolvedDefault.isConfigured).toBe(true);

    saveTerminalPrinterConfig({
      enabled: true,
      mode: 'WINDOWS_GDI',
      printerName: 'HP LaserJet Pro'
    });

    const resolvedLocal = resolveEffectivePrinterConfig(companySettings);
    expect(resolvedLocal.source).toBe('TERMINAL');
    expect(resolvedLocal.mode).toBe('WINDOWS_GDI');
    expect(resolvedLocal.printerName).toBe('HP LaserJet Pro');

    const lockedSettings: CompanySettings = {
      ...companySettings,
      allow_per_terminal_printer: false
    };
    const resolvedLocked = resolveEffectivePrinterConfig(lockedSettings);
    expect(resolvedLocked.source).toBe('COMPANY');
    expect(resolvedLocked.networkHost).toBe('192.168.1.50');
  });

  it('buildStructuredReceiptPayload monta 2 vias com acréscimo/taxa extra e URL de rastreio QR', () => {
    const doc = buildStructuredReceiptPayload(
      sampleOrder,
      MOCK_COMPANY_SUPREME,
      MOCK_COMPANY_SETTINGS,
      'entry',
      2
    );

    expect(doc.orderNumber).toBe('2026-000123');
    expect(doc.copies).toHaveLength(2);
    expect(doc.copies[0].copyNumber).toBe(1);
    expect(doc.copies[1].copyNumber).toBe(2);
    expect(doc.copies[0].surchargeText).toContain('10,00');
    expect(doc.copies[0].totalText).toContain('55,00');
    expect(doc.copies[0].qrUrl).toBe('https://agilos.supremeapps.com.br/acompanhar/TRKPRINT123');
    expect(doc.copies[0].items?.[0].title).toContain('HP 664 Colorido XL');
  });

  it('dispatchOrderPrint envia direto ao Hub sem abrir navegador quando HUB_DIRECT está ativo', async () => {
    const hubSettings: CompanySettings = {
      ...MOCK_COMPANY_SETTINGS,
      print_dispatch_mode: 'HUB_DIRECT',
      direct_print_on_button_click: true,
      default_printer_mode: 'ESC_POS_NETWORK',
      default_printer_host: '192.168.1.50',
      default_printer_port: 9100,
      lan_hub_url: 'https://192.168.1.10:4322',
      lan_hub_token: 'tok-hub-123'
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, mode: 'ESC_POS_NETWORK', target: '192.168.1.50:9100', bytesWritten: 412 })
    });
    globalThis.fetch = fetchMock as any;

    const openSpy = vi.fn();
    const res = await dispatchOrderPrint(sampleOrder, MOCK_COMPANY_SUPREME, hubSettings, {
      docType: 'entry',
      copies: 2,
      trigger: 'auto',
      onOpenBrowser: openSpy
    });

    expect(res.mode).toBe('HUB_DIRECT');
    expect(res.ok).toBe(true);
    expect(res.target).toBe('192.168.1.50:9100');
    expect(openSpy).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://192.168.1.10:4322/api/print');
    expect(init.headers['X-AgilOS-Token']).toBe('tok-hub-123');
  });

  it('dispatchOrderPrint faz fallback automático para navegador (?autoprint=1) quando Hub falha e respeita direct_print_on_button_click=false', async () => {
    const hubSettings: CompanySettings = {
      ...MOCK_COMPANY_SETTINGS,
      print_dispatch_mode: 'HUB_DIRECT',
      direct_print_on_button_click: false,
      default_printer_mode: 'ESC_POS_NETWORK',
      default_printer_host: '192.168.1.50',
      default_printer_port: 9100,
      lan_hub_url: 'https://192.168.1.10:4322',
      lan_hub_token: 'tok-hub-123'
    };

    // Trigger = button with direct_print_on_button_click = false -> opens preview directly
    const previewOpenSpy = vi.fn();
    const btnRes = await dispatchOrderPrint(sampleOrder, MOCK_COMPANY_SUPREME, hubSettings, {
      docType: 'entry',
      copies: 1,
      trigger: 'button',
      onOpenBrowser: previewOpenSpy
    });
    expect(btnRes.mode).toBe('BROWSER');
    expect(previewOpenSpy).toHaveBeenCalledWith('/impressao?orderId=os-print-1&type=entry&copies=1');

    // Trigger = auto when Hub is offline -> falls back to browser with ?autoprint=1
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('Connection refused')) as any;
    const fallbackOpenSpy = vi.fn();
    const autoRes = await dispatchOrderPrint(sampleOrder, MOCK_COMPANY_SUPREME, hubSettings, {
      docType: 'delivery',
      copies: 1,
      trigger: 'auto',
      onOpenBrowser: fallbackOpenSpy
    });
    expect(autoRes.mode).toBe('BROWSER');
    expect(autoRes.ok).toBe(false);
    expect(fallbackOpenSpy).toHaveBeenCalledWith('/impressao?orderId=os-print-1&type=delivery&copies=1&autoprint=1');
  });
});

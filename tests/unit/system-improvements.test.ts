import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { paginateItems } from '@/lib/pagination';
import { buildReportsCsv } from '@/lib/reports-export';
import { applyAccessibilityToDocument, resetAccessibilityOnDocument } from '@/lib/accessibility';
import { AppStore, MOCK_COMPANY_SUPREME } from '@/lib/store';
import { ServiceOrder } from '@/types';

describe('Melhorias Gerais de UX, Acessibilidade, Relatórios, Paginação e Edição de OS', () => {
  const tenantId = MOCK_COMPANY_SUPREME.id;
  const memStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;
  const origDocument = (globalThis as any).document;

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

    vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
    (globalThis as any).document = origDocument;
  });

  it('1. paginateItems fatia arrays corretamente, trata listas vazias e limita página fora do intervalo', () => {
    const empty = paginateItems([], 2, 25);
    expect(empty).toEqual({
      pageItems: [],
      currentPage: 1,
      pageSize: 25,
      totalPages: 1,
      totalItems: 0,
      startIndex: 0,
      endIndex: 0
    });

    const items = Array.from({ length: 53 }, (_, i) => i + 1);
    const page1 = paginateItems(items, 1, 25);
    expect(page1.totalPages).toBe(3);
    expect(page1.startIndex).toBe(1);
    expect(page1.endIndex).toBe(25);
    expect(page1.pageItems).toHaveLength(25);
    expect(page1.pageItems[0]).toBe(1);

    const clampedPage = paginateItems(items, 99, 25);
    expect(clampedPage.currentPage).toBe(3);
    expect(clampedPage.startIndex).toBe(51);
    expect(clampedPage.endIndex).toBe(53);
    expect(clampedPage.pageItems).toEqual([51, 52, 53]);
  });

  it('2. buildReportsCsv gera CSV com BOM UTF-8, separador ponto-e-vírgula e escape seguro de aspas', () => {
    const sampleOrder: ServiceOrder = {
      id: 'os-csv-1',
      tenant_id: tenantId,
      order_number: '2026-000777',
      order_sequence: 777,
      order_year: 2026,
      customer_id: 'c-1',
      customer: {
        id: 'c-1',
        tenant_id: tenantId,
        internal_code: 101,
        name: 'Empresa "Alfa"; Matriz',
        phone: '(48) 99988-7766',
        created_at: '2026-12-04T10:00:00.000Z'
      },
      opened_by: 'u-1',
      opened_at: '2026-12-04T10:00:00.000Z',
      status: 'PRONTA',
      financial_status: 'PAGO_PARCIAL',
      subtotal_amount: 100,
      discount_amount: 0,
      surcharge_amount: 0,
      total_amount: 100,
      paid_amount: 40,
      remaining_amount: 60,
      tracking_token: 'trk-777',
      notes: 'Urgente; ligar antes',
      created_at: '2026-12-04T10:00:00.000Z',
      items: []
    };

    const csv = buildReportsCsv([sampleOrder]);
    expect(csv.startsWith('\uFEFFNº OS;Data Abertura;Cliente;')).toBe(true);
    expect(csv).toContain('"Empresa ""Alfa""; Matriz"');
    expect(csv).toContain('"100,00";"40,00";"60,00"');
    expect(csv).toContain('"Urgente; ligar antes"');
  });

  it('3. AppStore.updateServiceOrderDetails altera cliente, técnico e observações em OS aberta e bloqueia OS entregue', () => {
    const cust1 = AppStore.addCustomer({ tenant_id: tenantId, name: 'Cliente Um', phone: '(48) 99911-1111' });
    const cust2 = AppStore.addCustomer({ tenant_id: tenantId, name: 'Cliente Dois', phone: '(48) 99922-2222' });
    const tech = AppStore.getEligibleTechnicians(tenantId)[0];
    const model =
      AppStore.getModels(tenantId)[0] ||
      AppStore.addModel({
        tenant_id: tenantId,
        category_id: 'cat-default',
        name: 'HP 664',
        is_active: true
      });
    const srv =
      AppStore.getServices(tenantId)[0] ||
      AppStore.addService({
        tenant_id: tenantId,
        name: 'Recarga',
        code: 'RECARGA',
        default_price: 50,
        estimated_time_minutes: 30,
        is_active: true
      });

    const created = AppStore.addServiceOrder({
      tenant_id: tenantId,
      customer_id: cust1.id,
      opened_by: 'u-admin',
      opened_by_name: 'Atendente',
      notes: 'Obs inicial',
      items: [
        {
          model_id: model.id,
          internal_identifier: 'SN-123',
          services: [{ service_id: srv.id, quantity: 1, unit_price: 50 }]
        }
      ]
    }, 'Atendente');

    const updated = AppStore.updateServiceOrderDetails(
      created.id,
      {
        customer_id: cust2.id,
        assigned_technician_id: tech?.id || 'tech-manual',
        assigned_technician_name: tech?.full_name || 'Técnico Novo',
        notes: 'Obs   revisada   balcão',
        internal_notes: 'Nota   interna   equipe'
      },
      'Supervisor'
    );

    expect(updated.customer_id).toBe(cust2.id);
    expect(updated.customer?.name).toBe('Cliente Dois');
    expect(updated.notes).toBe('Obs revisada balcão');
    expect(updated.internal_notes).toBe('Nota interna equipe');
    expect(updated.items?.[0]?.customer_name).toBe('Cliente Dois');
    expect(updated.items?.[0]?.order_notes).toBe('Obs revisada balcão');
    expect(AppStore.getAuditLogs(tenantId).some(l => l.resource_id === created.id && l.action === 'EDICAO_ORDEM_SERVICO')).toBe(true);

    AppStore.deliverServiceOrder(created.id, { receiver_name: 'Cliente Dois' }, 'Atendente');
    expect(() =>
      AppStore.updateServiceOrderDetails(created.id, { notes: 'Tentativa após entrega' }, 'Atendente')
    ).toThrow(/já entregue ou cancelada/);
  });

  it('4. applyAccessibilityToDocument define e resetAccessibilityOnDocument remove --a11y-scale no documentElement', () => {
    const props = new Map<string, string>();
    const classes = new Set<string>();
    (globalThis as any).document = {
      documentElement: {
        style: {
          fontSize: '',
          setProperty: (k: string, v: string) => props.set(k, v),
          removeProperty: (k: string) => props.delete(k)
        },
        classList: {
          add: (c: string) => classes.add(c),
          remove: (c: string) => classes.delete(c)
        }
      }
    };

    applyAccessibilityToDocument({ fontScale: 130, highLegibility: true });
    expect((globalThis as any).document.documentElement.style.fontSize).toBe('20.8px');
    expect(props.get('--a11y-scale')).toBe('1.3');
    expect(classes.has('a11y-high-legibility')).toBe(true);

    resetAccessibilityOnDocument();
    expect((globalThis as any).document.documentElement.style.fontSize).toBe('');
    expect(props.has('--a11y-scale')).toBe(false);
    expect(classes.has('a11y-high-legibility')).toBe(false);
  });
});

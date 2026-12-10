import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppStore, MOCK_COMPANY_SUPREME } from '@/lib/store';
import {
  computeDateRangeFromPreset,
  DEFAULT_SCREEN_FILTERS,
  getOrderClosingDate,
  matchesEntriesDateFilter,
  matchesEntriesStatusFilter,
  mergeScreenFilterDefaults,
  normalizeScreenFilterDefaults
} from '@/lib/screen-filters';

describe('Personalização de Filtros Padrão das Telas (Data e Status)', () => {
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

    vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
  });

  it('1. computeDateRangeFromPreset calcula períodos locais corretamente para HOJE, ONTEM, 7_DIAS, 30_DIAS, ESTE_MES e MES_ANTERIOR', () => {
    const fixedDate = new Date(2026, 11, 15, 14, 30, 0); // 15/12/2026

    expect(computeDateRangeFromPreset('TODOS', fixedDate)).toEqual({ startDate: '', endDate: '' });
    expect(computeDateRangeFromPreset('CUSTOM', fixedDate)).toEqual({ startDate: '', endDate: '' });
    expect(computeDateRangeFromPreset('HOJE', fixedDate)).toEqual({ startDate: '2026-12-15', endDate: '2026-12-15' });
    expect(computeDateRangeFromPreset('ONTEM', fixedDate)).toEqual({ startDate: '2026-12-14', endDate: '2026-12-14' });
    expect(computeDateRangeFromPreset('7_DIAS', fixedDate)).toEqual({ startDate: '2026-12-08', endDate: '2026-12-15' });
    expect(computeDateRangeFromPreset('30_DIAS', fixedDate)).toEqual({ startDate: '2026-11-15', endDate: '2026-12-15' });
    expect(computeDateRangeFromPreset('ESTE_MES', fixedDate)).toEqual({ startDate: '2026-12-01', endDate: '2026-12-31' });
    expect(computeDateRangeFromPreset('MES_ANTERIOR', fixedDate)).toEqual({ startDate: '2026-11-01', endDate: '2026-11-30' });
  });

  it('2. normalizeScreenFilterDefaults remove valores inválidos e mergeScreenFilterDefaults respeita precedência Sistema < Empresa < Usuário', () => {
    const dirty = {
      dashboard: { status: 'STATUS_INVALIDO', datePreset: 'HOJE' },
      entradas: { status: 'PROCESSING', datePreset: 'INVALIDO' },
      relatorios: { datePreset: 'ESTE_MES', operationalStatus: 'PRONTA', paymentStatus: 'PENDENTE' }
    };

    expect(normalizeScreenFilterDefaults(dirty)).toEqual({
      dashboard: { datePreset: 'HOJE' },
      entradas: { status: 'PROCESSING' },
      relatorios: { datePreset: 'ESTE_MES', operationalStatus: 'PRONTA', paymentStatus: 'PENDENTE' }
    });

    const merged = mergeScreenFilterDefaults(
      { dashboard: { status: 'TODOS', datePreset: '7_DIAS' } },
      { dashboard: { datePreset: 'HOJE' } }
    );

    expect(merged.dashboard).toEqual({ status: 'TODOS', datePreset: 'HOJE' });
    expect(merged.entradas).toEqual(DEFAULT_SCREEN_FILTERS.entradas);
  });

  it('3. Deve aplicar padrão da empresa (updateSettings) e permitir override por usuário e restauração ao padrão da empresa', () => {
    const users = AppStore.getUsers(tenantId);
    const userId = users[0].id;

    // 1. Sem configuração prévia, retorna padrão do sistema
    expect(AppStore.getEffectiveScreenFilters(tenantId, userId)).toEqual(DEFAULT_SCREEN_FILTERS);

    // 2. Administrador configura padrão da empresa em Configurações -> Regras
    AppStore.updateSettings(
      tenantId,
      {
        default_screen_filters: {
          dashboard: { status: 'FINALIZADO', datePreset: '7_DIAS' },
          entradas: { status: 'PROCESSING', datePreset: 'HOJE' },
          relatorios: { datePreset: 'ESTE_MES', operationalStatus: 'NAO_ENTREGUES', paymentStatus: 'PENDENTE' }
        }
      },
      'Administrador'
    );

    const companyEffective = AppStore.getEffectiveScreenFilters(tenantId, userId);
    expect(companyEffective.dashboard).toEqual({ status: 'FINALIZADO', datePreset: '7_DIAS' });
    expect(companyEffective.entradas).toEqual({ status: 'PROCESSING', datePreset: 'HOJE', dateField: 'OPENED_AT' });
    expect(companyEffective.relatorios).toEqual({
      datePreset: 'ESTE_MES',
      operationalStatus: 'NAO_ENTREGUES',
      paymentStatus: 'PENDENTE'
    });

    // 3. Usuário salva preferência pessoal na tela Entradas -> sobrepõe apenas Entradas para esse usuário
    AppStore.saveUserScreenFilterPreference(tenantId, userId, 'entradas', {
      status: 'READY',
      datePreset: 'ESTE_MES',
      dateField: 'CLOSED_AT'
    });

    const userEffective = AppStore.getEffectiveScreenFilters(tenantId, userId);
    expect(userEffective.entradas).toEqual({ status: 'READY', datePreset: 'ESTE_MES', dateField: 'CLOSED_AT' });
    // Dashboard e Relatórios continuam usando o padrão da empresa
    expect(userEffective.dashboard).toEqual({ status: 'FINALIZADO', datePreset: '7_DIAS' });
    expect(userEffective.relatorios.datePreset).toBe('ESTE_MES');

    // 4. Usuário restaura preferência pessoal de Entradas -> volta exatamente para o padrão da empresa
    AppStore.clearUserScreenFilterPreference(tenantId, userId, 'entradas');
    const restoredEffective = AppStore.getEffectiveScreenFilters(tenantId, userId);
    expect(restoredEffective.entradas).toEqual({ status: 'PROCESSING', datePreset: 'HOJE', dateField: 'OPENED_AT' });
  });

  it('4. matchesEntriesStatusFilter exclui OS PRONTA (Pronto p/ Entrega), ENTREGUE e CANCELADA do filtro Em Andamento (PROCESSING)', () => {
    // Em Andamento (PROCESSING)
    expect(matchesEntriesStatusFilter('ABERTA', 'PROCESSING')).toBe(true);
    expect(matchesEntriesStatusFilter('EM_ANDAMENTO', 'PROCESSING')).toBe(true);
    expect(matchesEntriesStatusFilter('AGUARDANDO_APROVACAO', 'PROCESSING')).toBe(true);
    expect(matchesEntriesStatusFilter('PRONTA', 'PROCESSING')).toBe(false);
    expect(matchesEntriesStatusFilter('ENTREGUE', 'PROCESSING')).toBe(false);
    expect(matchesEntriesStatusFilter('CANCELADA', 'PROCESSING')).toBe(false);

    // Prontas p/ Retirada (READY)
    expect(matchesEntriesStatusFilter('PRONTA', 'READY')).toBe(true);
    expect(matchesEntriesStatusFilter('EM_ANDAMENTO', 'READY')).toBe(false);

    // Entregues (DELIVERED)
    expect(matchesEntriesStatusFilter('ENTREGUE', 'DELIVERED')).toBe(true);
    expect(matchesEntriesStatusFilter('PRONTA', 'DELIVERED')).toBe(false);

    // Todas (ALL)
    expect(matchesEntriesStatusFilter('PRONTA', 'ALL')).toBe(true);
    expect(matchesEntriesStatusFilter('EM_ANDAMENTO', 'ALL')).toBe(true);
    expect(matchesEntriesStatusFilter('ENTREGUE', 'ALL')).toBe(true);
  });

  it('5. matchesEntriesDateFilter e getOrderClosingDate permitem conferir OS encerradas no dia sem misturar OS em aberto ou reabertas', () => {
    const abertaDiasAtrasEntregueHoje = {
      status: 'ENTREGUE',
      opened_at: '2026-12-01T10:00:00-03:00',
      delivered_at: '2026-12-09T18:30:00-03:00',
      delivery_info: { delivered_at: '2026-12-09T18:30:00-03:00' }
    };
    const abertaHojeAindaEmBancada = {
      status: 'EM_ANDAMENTO',
      opened_at: '2026-12-09T09:00:00-03:00'
    };
    const reabertaComDeliveredAntigo = {
      status: 'EM_ANDAMENTO',
      opened_at: '2026-12-05T09:00:00-03:00',
      delivered_at: '2026-12-09T11:00:00-03:00'
    };
    const canceladaHoje = {
      status: 'CANCELADA',
      opened_at: '2026-12-03T14:00:00-03:00',
      closed_at: '2026-12-09T16:00:00-03:00'
    };

    expect(getOrderClosingDate(abertaDiasAtrasEntregueHoje)).toBe('2026-12-09T18:30:00-03:00');
    expect(getOrderClosingDate(abertaHojeAindaEmBancada)).toBeUndefined();
    expect(getOrderClosingDate(reabertaComDeliveredAntigo)).toBeUndefined();
    expect(getOrderClosingDate(canceladaHoje)).toBe('2026-12-09T16:00:00-03:00');

    // Filtro por Encerramento em 09/12/2026
    expect(matchesEntriesDateFilter(abertaDiasAtrasEntregueHoje, 'CLOSED_AT', '2026-12-09', '2026-12-09')).toBe(true);
    expect(matchesEntriesDateFilter(abertaHojeAindaEmBancada, 'CLOSED_AT', '2026-12-09', '2026-12-09')).toBe(false);
    expect(matchesEntriesDateFilter(reabertaComDeliveredAntigo, 'CLOSED_AT', '2026-12-09', '2026-12-09')).toBe(false);
    expect(matchesEntriesDateFilter(canceladaHoje, 'CLOSED_AT', '2026-12-09', '2026-12-09')).toBe(true);

    // Mesmo sem datas informadas (TODOS), modo CLOSED_AT oculta OS em aberto
    expect(matchesEntriesDateFilter(abertaHojeAindaEmBancada, 'CLOSED_AT', '', '')).toBe(false);

    // Modo Abertura continua filtrando por opened_at
    expect(matchesEntriesDateFilter(abertaDiasAtrasEntregueHoje, 'OPENED_AT', '2026-12-09', '2026-12-09')).toBe(false);
    expect(matchesEntriesDateFilter(abertaHojeAindaEmBancada, 'OPENED_AT', '2026-12-09', '2026-12-09')).toBe(true);
  });
});

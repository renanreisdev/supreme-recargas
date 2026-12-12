'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  DollarSign,
  Download,
  Edit3,
  History,
  Info,
  Layers,
  Play,
  Printer,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  X,
  AlertTriangle
} from 'lucide-react';
import {
  Brand,
  BulkPriceAdjustmentMode,
  BulkPriceScope,
  Company,
  ItemCategory,
  ItemModel,
  PriceAdjustmentChangeItem,
  PriceRoundingMode,
  Profile,
  ScheduledPriceAdjustment,
  Service
} from '@/types';
import { AppStore } from '@/lib/store';
import {
  applyBulkRuleToDraft,
  buildDraftChangesFromGrid,
  countImpactedModelsForChanges,
  countModelsInheritingServiceDefault,
  formatPriceDeltaSummary,
  isPriceableService,
  isServiceCompatibleWithModel
} from '@/lib/price-adjustments';
import {
  buildPriceAdjustmentReportData,
  downloadPriceAdjustmentReportCsv,
  PriceAdjustmentReportData,
  printPriceAdjustmentReport
} from '@/lib/price-adjustment-report';
import { cn, formatCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';

export interface PriceManagementTabProps {
  models: ItemModel[];
  categories: ItemCategory[];
  brands: Brand[];
  services: Service[];
  scheduledAdjustments: ScheduledPriceAdjustment[];
  currentCompany: Company;
  currentUser: Profile | null;
  onRefresh: () => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  showConfirm: (opts: {
    title: string;
    subtitle?: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    type?: 'danger' | 'warning' | 'info' | 'success';
    onConfirm: () => void;
  }) => void;
}

type SubTab = 'GRID' | 'SCHEDULED' | 'HISTORY';

function parsePriceInput(raw: string): number | null {
  const cleaned = raw.replace(',', '.').replace(/[^\d.]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

function formatDateInputDefaults(baseDate?: string): { date: string; time: string } {
  const target = baseDate ? new Date(baseDate) : new Date(Date.now() + 86400000);
  const valid = Number.isFinite(target.getTime()) ? target : new Date(Date.now() + 86400000);
  const year = valid.getFullYear();
  const month = String(valid.getMonth() + 1).padStart(2, '0');
  const day = String(valid.getDate()).padStart(2, '0');
  const hours = baseDate ? String(valid.getHours()).padStart(2, '0') : '00';
  const minutes = baseDate ? String(valid.getMinutes()).padStart(2, '0') : '00';
  return { date: `${year}-${month}-${day}`, time: `${hours}:${minutes}` };
}

function formatCountdown(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(diffMs)) return '';
  if (diffMs <= 0) return 'Pronto para aplicação automática no próximo ciclo';
  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) return `em ${days}d ${hours}h`;
  if (hours > 0) return `em ${hours}h ${mins}min`;
  return `em ${Math.max(1, mins)}min`;
}

export function PriceManagementTab({
  models,
  categories,
  brands,
  services,
  scheduledAdjustments,
  currentCompany,
  currentUser,
  onRefresh,
  showToast,
  showConfirm
}: PriceManagementTabProps) {
  const [subTab, setSubTab] = useState<SubTab>('GRID');

  // Draft grid changes
  const [draftServiceDefaults, setDraftServiceDefaults] = useState<Record<string, number | undefined>>({});
  const [draftModelOverrides, setDraftModelOverrides] = useState<Record<string, Record<string, number | null | undefined>>>({});
  const [editingBatchId, setEditingBatchId] = useState<string | null>(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [brandFilter, setBrandFilter] = useState('ALL');
  const [onlyCustomOverrides, setOnlyCustomOverrides] = useState(false);
  const [onlyModifiedDrafts, setOnlyModifiedDrafts] = useState(false);
  const [selectedModelIds, setSelectedModelIds] = useState<string[]>([]);

  // Bulk rule controls
  const [bulkScope, setBulkScope] = useState<BulkPriceScope>('BOTH_DEFAULT_AND_CUSTOM');
  const [bulkMode, setBulkMode] = useState<BulkPriceAdjustmentMode>('PERCENT');
  const [bulkAmount, setBulkAmount] = useState('10');
  const [bulkRounding, setBulkRounding] = useState<PriceRoundingMode>('NONE');
  const [bulkServiceIds, setBulkServiceIds] = useState<string[]>([]);

  // Confirm/Review Modal state
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [batchTitle, setBatchTitle] = useState('');
  const [batchNotes, setBatchNotes] = useState('');
  const [executionMode, setExecutionMode] = useState<'NOW' | 'SCHEDULED'>('NOW');
  const [scheduleDate, setScheduleDate] = useState(() => formatDateInputDefaults().date);
  const [scheduleTime, setScheduleTime] = useState(() => formatDateInputDefaults().time);

  // Expanded details in Scheduled/History lists
  const [expandedBatches, setExpandedBatches] = useState<Record<string, boolean>>({});

  const priceableServices = useMemo(() => services.filter(isPriceableService), [services]);
  const freePriceServicesCount = useMemo(
    () => services.filter(s => s.is_active !== false && Boolean(s.allow_custom_price)).length,
    [services]
  );

  const categoryMap = useMemo(() => new Map(categories.map(c => [c.id, c])), [categories]);
  const brandMap = useMemo(() => new Map(brands.map(b => [b.id, b])), [brands]);
  const serviceMap = useMemo(() => new Map(services.map(s => [s.id, s])), [services]);

  const draftChanges = useMemo(
    () =>
      buildDraftChangesFromGrid({
        services,
        models,
        draftServiceDefaults,
        draftModelOverrides
      }),
    [services, models, draftServiceDefaults, draftModelOverrides]
  );

  const draftImpactedModelsCount = useMemo(
    () => countImpactedModelsForChanges(draftChanges, services, models, draftModelOverrides),
    [draftChanges, services, models, draftModelOverrides]
  );

  const pendingBatches = useMemo(
    () => scheduledAdjustments.filter(b => b.status === 'PENDING'),
    [scheduledAdjustments]
  );
  const historyBatches = useMemo(
    () => scheduledAdjustments.filter(b => b.status !== 'PENDING'),
    [scheduledAdjustments]
  );

  const filteredModels = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return models
      .filter(m => {
        if (m.is_active === false) return false;
        if (categoryFilter !== 'ALL' && m.category_id !== categoryFilter) return false;
        if (brandFilter !== 'ALL' && m.brand_id !== brandFilter) return false;

        if (onlyCustomOverrides) {
          const hasSavedOverride = priceableServices.some(
            srv => m.service_prices?.[srv.id] !== undefined && m.service_prices?.[srv.id] !== null
          );
          const hasDraftOverride = Boolean(
            draftModelOverrides[m.id] &&
              Object.values(draftModelOverrides[m.id]).some(v => v !== undefined && v !== null)
          );
          if (!hasSavedOverride && !hasDraftOverride) return false;
        }

        if (onlyModifiedDrafts) {
          const hasDirectChange = draftChanges.some(c => c.model_id === m.id);
          const inheritsModifiedDefault = priceableServices.some(srv => {
            if (draftServiceDefaults[srv.id] === undefined) return false;
            if (!isServiceCompatibleWithModel(srv, m)) return false;
            const draftOverride = draftModelOverrides[m.id]?.[srv.id];
            if (draftOverride === null) return true;
            if (draftOverride !== undefined) return false;
            const saved = m.service_prices?.[srv.id];
            return saved === undefined || saved === null;
          });
          if (!hasDirectChange && !inheritsModifiedDefault) return false;
        }

        if (!q) return true;
        const brandLabel = (brandMap.get(m.brand_id || '')?.name || m.brand_name || '').toLowerCase();
        const catLabel = (categoryMap.get(m.category_id)?.name || '').toLowerCase();
        return (
          m.name.toLowerCase().includes(q) ||
          (m.internal_code || '').toLowerCase().includes(q) ||
          brandLabel.includes(q) ||
          catLabel.includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [
    models,
    searchTerm,
    categoryFilter,
    brandFilter,
    onlyCustomOverrides,
    onlyModifiedDrafts,
    priceableServices,
    draftModelOverrides,
    draftServiceDefaults,
    draftChanges,
    brandMap,
    categoryMap
  ]);

  const effectiveDefaultPrice = (srv: Service): number => {
    const draftVal = draftServiceDefaults[srv.id];
    return draftVal !== undefined ? draftVal : Number(srv.default_price) || 0;
  };

  const handleChangeServiceDefault = (srv: Service, rawValue: string) => {
    const parsed = parsePriceInput(rawValue);
    setDraftServiceDefaults(prev => {
      const next = { ...prev };
      const saved = Math.round(((Number(srv.default_price) || 0) + Number.EPSILON) * 100) / 100;
      if (parsed === null || Math.abs(parsed - saved) < 0.005) {
        delete next[srv.id];
      } else {
        next[srv.id] = parsed;
      }
      return next;
    });
  };

  const handleChangeModelPrice = (model: ItemModel, srv: Service, rawValue: string) => {
    const savedOverrideRaw = model.service_prices?.[srv.id];
    const hasSavedOverride = savedOverrideRaw !== undefined && savedOverrideRaw !== null;
    const savedOverride = hasSavedOverride ? Number(savedOverrideRaw) : null;
    const parsed = parsePriceInput(rawValue);

    setDraftModelOverrides(prev => {
      const next = { ...prev };
      const modelDraft = { ...(next[model.id] || {}) };

      if (!rawValue.trim() || parsed === null) {
        if (hasSavedOverride) {
          modelDraft[srv.id] = null;
        } else {
          delete modelDraft[srv.id];
        }
      } else if (savedOverride !== null && Math.abs(parsed - savedOverride) < 0.005) {
        delete modelDraft[srv.id];
      } else {
        modelDraft[srv.id] = parsed;
      }

      if (Object.keys(modelDraft).length > 0) {
        next[model.id] = modelDraft;
      } else {
        delete next[model.id];
      }
      return next;
    });
  };

  const handleClearModelOverride = (model: ItemModel, srvId: string) => {
    const hasSavedOverride =
      model.service_prices?.[srvId] !== undefined && model.service_prices?.[srvId] !== null;

    setDraftModelOverrides(prev => {
      const next = { ...prev };
      const modelDraft = { ...(next[model.id] || {}) };
      if (hasSavedOverride) {
        modelDraft[srvId] = null;
      } else {
        delete modelDraft[srvId];
      }
      if (Object.keys(modelDraft).length > 0) {
        next[model.id] = modelDraft;
      } else {
        delete next[model.id];
      }
      return next;
    });
  };

  const handleRevertCellDraft = (modelId: string | null, serviceId: string) => {
    if (!modelId) {
      setDraftServiceDefaults(prev => {
        const next = { ...prev };
        delete next[serviceId];
        return next;
      });
      return;
    }

    setDraftModelOverrides(prev => {
      const next = { ...prev };
      const modelDraft = { ...(next[modelId] || {}) };
      delete modelDraft[serviceId];
      if (Object.keys(modelDraft).length > 0) {
        next[modelId] = modelDraft;
      } else {
        delete next[modelId];
      }
      return next;
    });
  };

  const handleDiscardDraft = () => {
    setDraftServiceDefaults({});
    setDraftModelOverrides({});
    setEditingBatchId(null);
    setOnlyModifiedDrafts(false);
  };

  const toggleBulkService = (serviceId: string) => {
    setBulkServiceIds(prev =>
      prev.includes(serviceId) ? prev.filter(id => id !== serviceId) : [...prev, serviceId]
    );
  };

  const toggleModelSelection = (modelId: string) => {
    setSelectedModelIds(prev =>
      prev.includes(modelId) ? prev.filter(id => id !== modelId) : [...prev, modelId]
    );
  };

  const allFilteredSelected =
    filteredModels.length > 0 && filteredModels.every(m => selectedModelIds.includes(m.id));

  const handleToggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredModels.map(m => m.id));
      setSelectedModelIds(prev => prev.filter(id => !filteredSet.has(id)));
    } else {
      const merged = new Set([...selectedModelIds, ...filteredModels.map(m => m.id)]);
      setSelectedModelIds(Array.from(merged));
    }
  };

  const handleSimulateBulk = () => {
    const parsedAmount = Number(bulkAmount.replace(',', '.'));
    if (!Number.isFinite(parsedAmount)) {
      showToast('Informe um valor numérico válido para simular o reajuste.', 'error');
      return;
    }
    if (bulkMode === 'SET_EXACT' && parsedAmount < 0) {
      showToast('O valor exato não pode ser negativo.', 'error');
      return;
    }

    const targetModelIds =
      selectedModelIds.length > 0 ? selectedModelIds : filteredModels.map(m => m.id);

    const result = applyBulkRuleToDraft({
      services,
      models,
      targetModelIds,
      targetServiceIds: bulkServiceIds,
      scope: bulkScope,
      mode: bulkMode,
      amount: parsedAmount,
      rounding: bulkRounding,
      draftServiceDefaults,
      draftModelOverrides
    });

    setDraftServiceDefaults(result.draftServiceDefaults);
    setDraftModelOverrides(result.draftModelOverrides);

    if (result.affectedCount === 0) {
      showToast('Nenhum item elegível sofreu alteração com os filtros atuais.', 'error');
    } else {
      showToast(
        `${result.affectedCount} valor(es) simulado(s) na grade. Confira os destaques antes de salvar!`
      );
    }
  };

  const handleOpenReviewModal = () => {
    if (draftChanges.length === 0) {
      showToast('Faça pelo menos uma alteração de preço na grade antes de revisar.', 'error');
      return;
    }
    if (editingBatchId) {
      const existing = scheduledAdjustments.find(b => b.id === editingBatchId);
      if (existing) {
        setBatchTitle(existing.title);
        setBatchNotes(existing.notes || '');
        setExecutionMode('SCHEDULED');
        const formatted = formatDateInputDefaults(existing.scheduled_for);
        setScheduleDate(formatted.date);
        setScheduleTime(formatted.time);
      }
    } else {
      if (!batchTitle.trim()) {
        setBatchTitle(`Reajuste de Preços - ${new Date().toLocaleDateString('pt-BR')}`);
      }
      const defaults = formatDateInputDefaults();
      setScheduleDate(defaults.date);
      setScheduleTime(defaults.time);
    }
    setShowReviewModal(true);
  };

  const handleConfirmBatch = (e: React.FormEvent) => {
    e.preventDefault();
    const actorName = currentUser?.full_name || 'Administrador';
    const scheduledIso =
      executionMode === 'SCHEDULED'
        ? new Date(`${scheduleDate}T${scheduleTime || '00:00'}:00`).toISOString()
        : undefined;

    try {
      if (editingBatchId) {
        AppStore.updateScheduledPriceAdjustment(
          editingBatchId,
          {
            title: batchTitle,
            notes: batchNotes,
            scheduledFor: scheduledIso,
            changes: draftChanges
          },
          actorName
        );
        showToast('Agendamento atualizado com sucesso!');
        setSubTab('SCHEDULED');
      } else {
        AppStore.createPriceAdjustmentBatch({
          tenantId: currentCompany.id,
          title: batchTitle,
          notes: batchNotes,
          changes: draftChanges,
          applyNow: executionMode === 'NOW',
          scheduledFor: scheduledIso,
          createdById: currentUser?.id,
          createdByName: actorName
        });
        showToast(
          executionMode === 'NOW'
            ? `Reajuste aplicado imediatamente (${draftChanges.length} alterações)!`
            : `Reajuste agendado para ${new Date(scheduledIso!).toLocaleString('pt-BR')}!`
        );
        setSubTab(executionMode === 'NOW' ? 'HISTORY' : 'SCHEDULED');
      }

      setShowReviewModal(false);
      setBatchTitle('');
      setBatchNotes('');
      handleDiscardDraft();
      onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Erro ao confirmar reajuste de preços.', 'error');
    }
  };

  const handleLoadPendingIntoGrid = (batch: ScheduledPriceAdjustment) => {
    const nextDefaults: Record<string, number | undefined> = {};
    const nextOverrides: Record<string, Record<string, number | null | undefined>> = {};

    for (const ch of batch.changes || []) {
      if (ch.kind === 'SERVICE_DEFAULT' && ch.new_price !== null && ch.new_price !== undefined) {
        nextDefaults[ch.service_id] = ch.new_price;
      } else if (ch.kind === 'MODEL_SERVICE_OVERRIDE' && ch.model_id) {
        if (!nextOverrides[ch.model_id]) nextOverrides[ch.model_id] = {};
        nextOverrides[ch.model_id][ch.service_id] = ch.new_price ?? null;
      }
    }

    setDraftServiceDefaults(nextDefaults);
    setDraftModelOverrides(nextOverrides);
    setEditingBatchId(batch.id);
    setBatchTitle(batch.title);
    setBatchNotes(batch.notes || '');
    const formatted = formatDateInputDefaults(batch.scheduled_for);
    setScheduleDate(formatted.date);
    setScheduleTime(formatted.time);
    setExecutionMode('SCHEDULED');
    setSubTab('GRID');
    showToast(`Agendamento "${batch.title}" carregado na grade para edição.`);
  };

  const handleApplyBatchNow = (batch: ScheduledPriceAdjustment) => {
    showConfirm({
      title: 'Aplicar Reajuste Agora?',
      subtitle: batch.title,
      message: `Deseja antecipar e aplicar imediatamente todas as ${batch.items_count} alterações de preço deste agendamento?`,
      confirmLabel: 'Sim, Aplicar Agora',
      type: 'info',
      onConfirm: () => {
        try {
          AppStore.applyScheduledPriceAdjustmentNow(batch.id, currentUser?.full_name || 'Administrador');
          showToast(`Reajuste "${batch.title}" aplicado agora!`);
          onRefresh();
        } catch (err: any) {
          showToast(err?.message || 'Erro ao aplicar reajuste.', 'error');
        }
      }
    });
  };

  const handleCancelBatch = (batch: ScheduledPriceAdjustment) => {
    showConfirm({
      title: 'Cancelar Agendamento?',
      subtitle: batch.title,
      message: 'Os preços atuais permanecerão intactos e este lote não será executado na data programada.',
      confirmLabel: 'Sim, Cancelar Agendamento',
      type: 'danger',
      onConfirm: () => {
        try {
          AppStore.cancelScheduledPriceAdjustment(batch.id, currentUser?.full_name || 'Administrador');
          if (editingBatchId === batch.id) handleDiscardDraft();
          showToast('Agendamento cancelado.');
          onRefresh();
        } catch (err: any) {
          showToast(err?.message || 'Erro ao cancelar agendamento.', 'error');
        }
      }
    });
  };

  const handleRevertBatch = (batch: ScheduledPriceAdjustment) => {
    showConfirm({
      title: 'Reverter para Preços Anteriores?',
      subtitle: batch.title,
      message: `Isso restaurará os ${batch.items_count} preços exatamente como estavam antes deste reajuste. Ordens de serviço já abertas não são alteradas.`,
      confirmLabel: 'Sim, Reverter Preços',
      type: 'warning',
      onConfirm: () => {
        try {
          AppStore.revertAppliedPriceAdjustment(batch.id, currentUser?.full_name || 'Administrador');
          showToast(`Reajuste "${batch.title}" revertido com sucesso!`);
          onRefresh();
        } catch (err: any) {
          showToast(err?.message || 'Erro ao reverter reajuste.', 'error');
        }
      }
    });
  };

  const toggleExpandBatch = (batchId: string) => {
    setExpandedBatches(prev => ({ ...prev, [batchId]: !prev[batchId] }));
  };

  const buildReportFromDraft = (): PriceAdjustmentReportData => {
    const scheduledIso =
      executionMode === 'SCHEDULED' && scheduleDate
        ? new Date(`${scheduleDate}T${scheduleTime || '00:00'}:00`).toISOString()
        : null;
    return buildPriceAdjustmentReportData({
      companyName: currentCompany.trade_name || currentCompany.corporate_name,
      title: batchTitle.trim() || 'Rascunho de Reajuste de Preços',
      notes: batchNotes.trim() || null,
      statusLabel: editingBatchId ? 'Edição de Agendamento' : 'Rascunho (Não Salvo)',
      scheduledForIso: scheduledIso,
      actorName: currentUser?.full_name || 'Administrador',
      changes: draftChanges,
      services,
      models,
      categories,
      brands,
      draftModelOverrides
    });
  };

  const buildReportFromBatch = (batch: ScheduledPriceAdjustment): PriceAdjustmentReportData => {
    const statusMap: Record<ScheduledPriceAdjustment['status'], string> = {
      PENDING: 'Agendado',
      APPLIED: 'Aplicado',
      REVERTED: 'Revertido',
      CANCELLED: 'Cancelado',
      FAILED: 'Falhou'
    };
    return buildPriceAdjustmentReportData({
      companyName: currentCompany.trade_name || currentCompany.corporate_name,
      title: batch.title,
      notes: batch.notes || null,
      statusLabel: statusMap[batch.status] || batch.status,
      scheduledForIso: batch.scheduled_for,
      appliedAtIso: batch.applied_at || null,
      actorName: batch.applied_by_name || batch.created_by_name || 'Sistema',
      changes: batch.changes || [],
      services,
      models,
      categories,
      brands
    });
  };

  const handlePrintReport = (report: PriceAdjustmentReportData) => {
    const ok = printPriceAdjustmentReport(report);
    if (!ok) {
      showToast('Permita pop-ups no navegador para abrir o relatório para impressão/PDF.', 'error');
    }
  };

  const handleExportReportCsv = (report: PriceAdjustmentReportData) => {
    downloadPriceAdjustmentReportCsv(report);
    showToast('Relatório CSV de mudanças de preço baixado com sucesso!');
  };

  const defaultChangesCount = draftChanges.filter(c => c.kind === 'SERVICE_DEFAULT').length;
  const modelChangesCount = draftChanges.filter(c => c.kind === 'MODEL_SERVICE_OVERRIDE').length;

  return (
    <div className="space-y-5">
      {/* Sub-Tabs Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0e1626] p-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('GRID')}
            className={cn(
              'flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all',
              subTab === 'GRID'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
            )}
          >
            <DollarSign className="w-3.5 h-3.5" />
            <span>Grade &amp; Reajuste em Lote</span>
            {draftChanges.length > 0 && (
              <Badge className="bg-amber-400 text-slate-950 text-[10px] px-1.5 py-0 font-extrabold">
                {draftChanges.length}
              </Badge>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('SCHEDULED')}
            className={cn(
              'flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all',
              subTab === 'SCHEDULED'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
            )}
          >
            <CalendarClock className="w-3.5 h-3.5" />
            <span>Agendamentos</span>
            {pendingBatches.length > 0 && (
              <Badge className="bg-amber-500 text-slate-950 text-[10px] px-1.5 py-0 font-extrabold">
                {pendingBatches.length}
              </Badge>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('HISTORY')}
            className={cn(
              'flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all',
              subTab === 'HISTORY'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
            )}
          >
            <History className="w-3.5 h-3.5" />
            <span>Histórico</span>
            <Badge className="bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] px-1.5 py-0 font-bold">
              {historyBatches.length}
            </Badge>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 px-2">
          <Info className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          <span>Alterações valem apenas para <strong>novas OS</strong> (OS já abertas permanecem intactas).</span>
          {freePriceServicesCount > 0 && (
            <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-700 dark:text-amber-300">
              {freePriceServicesCount} serviço(s) de valor livre na OS fora da grade
            </Badge>
          )}
        </div>
      </div>

      {/* =================================================================== */}
      {/* SUB-TAB 1: EDITABLE MATRIX + BULK SIMULATOR                         */}
      {/* =================================================================== */}
      {subTab === 'GRID' && (
        <div className="space-y-4">
          {editingBatchId && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  Editando agendamento pendente: <strong>{batchTitle}</strong>. Ajuste na grade e clique em{' '}
                  <strong>Salvar Alterações no Agendamento</strong>.
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDiscardDraft}
                className="h-7 text-[11px] font-bold"
              >
                Cancelar Edição
              </Button>
            </div>
          )}

          {/* Reajuste em Lote (Simulador na Grade) */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#0e1626] border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-black text-slate-900 dark:text-white">
                    Reajuste em Lote (Simular na Grade)
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Simule reajustes por % ou valor fixo, revise item a item na grade e depois escolha entre aplicar agora ou agendar por data.
                  </p>
                </div>
              </div>
              <Badge variant="outline" className="text-[11px] font-bold">
                {selectedModelIds.length > 0
                  ? `${selectedModelIds.length} modelo(s) marcado(s) na grade`
                  : `Todos os ${filteredModels.length} modelos filtrados`}
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Aplicar em
                </label>
                <Select
                  value={bulkScope}
                  onChange={e => setBulkScope(e.target.value as BulkPriceScope)}
                  className="h-9 text-xs"
                >
                  <option value="BOTH_DEFAULT_AND_CUSTOM">Padrão + Customizados</option>
                  <option value="SERVICES_ONLY">Somente Preço Padrão</option>
                  <option value="MODELS_CUSTOM_ONLY">Somente Preços Customizados</option>
                  <option value="MODELS_ALL_EFFECTIVE">Todos os Modelos (Fixar Preço)</option>
                </Select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Tipo de Cálculo
                </label>
                <Select
                  value={bulkMode}
                  onChange={e => setBulkMode(e.target.value as BulkPriceAdjustmentMode)}
                  className="h-9 text-xs"
                >
                  <option value="PERCENT">Percentual (%)</option>
                  <option value="FIXED_DELTA">Somar / Subtrair (R$)</option>
                  <option value="SET_EXACT">Definir Valor Exato (R$)</option>
                </Select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {bulkMode === 'PERCENT'
                    ? 'Percentual (ex: 10 ou -5)'
                    : bulkMode === 'FIXED_DELTA'
                      ? 'Variação em R$ (ex: 5 ou -3)'
                      : 'Novo Valor Fixo (R$)'}
                </label>
                <Input
                  value={bulkAmount}
                  onChange={e => setBulkAmount(e.target.value)}
                  placeholder={bulkMode === 'PERCENT' ? '10' : '35.00'}
                  className="h-9 text-xs font-bold"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Arredondamento
                </label>
                <Select
                  value={bulkRounding}
                  onChange={e => setBulkRounding(e.target.value as PriceRoundingMode)}
                  className="h-9 text-xs"
                >
                  <option value="NONE">Exato (centavos)</option>
                  <option value="NEAREST_050">Múltiplo de R$ 0,50</option>
                  <option value="NEAREST_100">Inteiro mais próximo</option>
                  <option value="NEAREST_500">Múltiplo de R$ 5,00</option>
                  <option value="CEIL_100">Inteiro acima</option>
                </Select>
              </div>

              <div className="flex items-end">
                <Button
                  type="button"
                  onClick={handleSimulateBulk}
                  className="w-full h-9 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Simular na Grade</span>
                </Button>
              </div>
            </div>

            {priceableServices.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mr-1">
                  Serviços alvo:
                </span>
                <button
                  type="button"
                  onClick={() => setBulkServiceIds([])}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors',
                    bulkServiceIds.length === 0
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  )}
                >
                  Todos ({priceableServices.length})
                </button>
                {priceableServices.map(srv => {
                  const selected = bulkServiceIds.includes(srv.id);
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => toggleBulkService(srv.id)}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors',
                        selected
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500/50'
                      )}
                    >
                      {srv.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Filtros da Grade */}
          <div className="flex flex-wrap items-center gap-2.5 bg-white dark:bg-[#0e1626] p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Buscar modelo, código ou marca..."
                className="pl-8 h-9 text-xs"
              />
            </div>

            <Select
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value)}
              className="h-9 text-xs w-full sm:w-44"
            >
              <option value="ALL">Todas as Categorias</option>
              {categories.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>

            <Select
              value={brandFilter}
              onChange={e => setBrandFilter(e.target.value)}
              className="h-9 text-xs w-full sm:w-40"
            >
              <option value="ALL">Todas as Marcas</option>
              {brands.map(b => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>

            <button
              type="button"
              onClick={() => setOnlyCustomOverrides(prev => !prev)}
              className={cn(
                'px-3 h-9 rounded-xl text-xs font-bold border transition-colors',
                onlyCustomOverrides
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              )}
            >
              Somente customizados
            </button>

            {draftChanges.length > 0 && (
              <button
                type="button"
                onClick={() => setOnlyModifiedDrafts(prev => !prev)}
                className={cn(
                  'px-3 h-9 rounded-xl text-xs font-bold border transition-colors',
                  onlyModifiedDrafts
                    ? 'bg-amber-500 text-slate-950 border-amber-500'
                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                )}
              >
                Somente alterados ({draftChanges.length})
              </button>
            )}
          </div>

          {/* Matriz Editável Modelo × Serviço */}
          {priceableServices.length === 0 ? (
            <div className="p-8 text-center rounded-2xl bg-white dark:bg-[#0e1626] border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              Nenhum serviço de preço fixo ativo cadastrado para exibição na grade.
            </div>
          ) : (
            <div className="rounded-2xl bg-white dark:bg-[#0e1626] border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800">
                      <th className="sticky left-0 z-20 bg-slate-50 dark:bg-[#0b1220] px-3.5 py-3 text-left border-r border-slate-200 dark:border-slate-800 min-w-[240px]">
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 cursor-pointer font-extrabold text-slate-800 dark:text-slate-100">
                            <input
                              type="checkbox"
                              checked={allFilteredSelected}
                              onChange={handleToggleSelectAllFiltered}
                              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            <span>Modelo ({filteredModels.length})</span>
                          </label>
                          {selectedModelIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedModelIds([])}
                              className="text-[10px] font-bold text-rose-500 hover:underline"
                            >
                              Limpar ({selectedModelIds.length})
                            </button>
                          )}
                        </div>
                      </th>
                      {priceableServices.map(srv => {
                        const isModified = draftServiceDefaults[srv.id] !== undefined;
                        const displayedVal = isModified
                          ? String(draftServiceDefaults[srv.id])
                          : String(Number(srv.default_price || 0).toFixed(2));
                        return (
                          <th
                            key={srv.id}
                            className={cn(
                              'px-3 py-2.5 text-left border-r border-slate-200/70 dark:border-slate-800/70 min-w-[175px] align-top',
                              isModified && 'bg-amber-500/10'
                            )}
                          >
                            <div className="flex items-start justify-between gap-1 mb-1.5">
                              <div className="min-w-0">
                                <div className="font-extrabold text-slate-900 dark:text-white truncate">
                                  {srv.name}
                                </div>
                                <div className="text-[10px] font-medium text-slate-400 truncate">
                                  Padrão do serviço
                                </div>
                              </div>
                              {isModified && (
                                <button
                                  type="button"
                                  onClick={() => handleRevertCellDraft(null, srv.id)}
                                  title="Desfazer alteração do padrão"
                                  className="text-amber-600 dark:text-amber-400 hover:text-amber-800 p-0.5"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                            <div className="relative">
                              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">
                                R$
                              </span>
                              <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={displayedVal}
                                onChange={e => handleChangeServiceDefault(srv, e.target.value)}
                                className={cn(
                                  'h-8 pl-7 pr-2 text-xs font-extrabold',
                                  isModified
                                    ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                                    : 'bg-white dark:bg-slate-900'
                                )}
                              />
                            </div>
                            {isModified && (
                              <div className="text-[10px] font-bold text-amber-600 dark:text-amber-400 mt-1">
                                Atual: {formatCurrency(srv.default_price)}
                              </div>
                            )}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredModels.length === 0 ? (
                      <tr>
                        <td
                          colSpan={priceableServices.length + 1}
                          className="p-8 text-center text-slate-400 text-xs"
                        >
                          Nenhum modelo encontrado com os filtros aplicados.
                        </td>
                      </tr>
                    ) : (
                      filteredModels.map(model => {
                        const isChecked = selectedModelIds.includes(model.id);
                        const catName = categoryMap.get(model.category_id)?.name;
                        const brandName = brandMap.get(model.brand_id || '')?.name || model.brand_name;

                        return (
                          <tr
                            key={model.id}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                          >
                            <td className="sticky left-0 z-10 bg-white dark:bg-[#0e1626] px-3.5 py-2.5 border-r border-slate-200 dark:border-slate-800">
                              <div className="flex items-start gap-2.5">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleModelSelection(model.id)}
                                  className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                                />
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 dark:text-slate-100 truncate max-w-[200px]">
                                    {model.name}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1 mt-0.5 text-[10px] text-slate-500">
                                    {brandName && <span>{brandName}</span>}
                                    {catName && (
                                      <span className="px-1.5 py-0 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                                        {catName}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>

                            {priceableServices.map(srv => {
                              const compatible = isServiceCompatibleWithModel(srv, model);
                              if (!compatible) {
                                return (
                                  <td
                                    key={srv.id}
                                    className="px-3 py-2.5 text-center text-slate-400 border-r border-slate-100 dark:border-slate-800/60 bg-slate-50/40 dark:bg-slate-950/30"
                                  >
                                    —
                                  </td>
                                );
                              }

                              const savedRaw = model.service_prices?.[srv.id];
                              const savedPrice =
                                savedRaw !== undefined && savedRaw !== null ? Number(savedRaw) : null;
                              const draftVal = draftModelOverrides[model.id]?.[srv.id];
                              const isDraftModified = draftVal !== undefined;
                              const effectiveVal = isDraftModified ? draftVal : savedPrice;
                              const isClearedToDefault = isDraftModified && draftVal === null;
                              const hasCustomValue =
                                effectiveVal !== null && effectiveVal !== undefined;

                              const srvDefault = effectiveDefaultPrice(srv);
                              const isServiceDefaultModified = draftServiceDefaults[srv.id] !== undefined;
                              const isAffectedByDefaultChange =
                                !hasCustomValue && !isClearedToDefault && isServiceDefaultModified;

                              return (
                                <td
                                  key={srv.id}
                                  className={cn(
                                    'px-3 py-2 border-r border-slate-100 dark:border-slate-800/60 align-top',
                                    isDraftModified
                                      ? 'bg-amber-500/10'
                                      : isAffectedByDefaultChange && 'bg-amber-500/5'
                                  )}
                                >
                                  <div className="flex items-center gap-1">
                                    <div className="relative flex-1">
                                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 font-semibold">
                                        R$
                                      </span>
                                      <Input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        value={hasCustomValue ? String(effectiveVal) : ''}
                                        placeholder={srvDefault.toFixed(2)}
                                        onChange={e =>
                                          handleChangeModelPrice(model, srv, e.target.value)
                                        }
                                        className={cn(
                                          'h-8 pl-6 pr-2 text-xs',
                                          isDraftModified
                                            ? 'border-amber-500 font-extrabold bg-amber-50/70 dark:bg-amber-950/30'
                                            : isAffectedByDefaultChange
                                              ? 'border-amber-400/70 border-dashed font-bold bg-amber-50/40 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200 placeholder:text-amber-700/80 dark:placeholder:text-amber-300/80'
                                              : hasCustomValue
                                                ? 'border-emerald-500/60 font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/5'
                                                : 'text-slate-500 dark:text-slate-400'
                                        )}
                                      />
                                    </div>
                                    {hasCustomValue && (
                                      <button
                                        type="button"
                                        onClick={() => handleClearModelOverride(model, srv.id)}
                                        title="Voltar para o preço padrão do serviço"
                                        className="p-1 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    {isDraftModified && (
                                      <button
                                        type="button"
                                        onClick={() => handleRevertCellDraft(model.id, srv.id)}
                                        title="Desfazer alteração"
                                        className="p-1 rounded-lg text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
                                      >
                                        <RotateCcw className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                  <div className="mt-1 flex items-center justify-between text-[10px]">
                                    {isClearedToDefault ? (
                                      <span className="font-bold text-amber-600 dark:text-amber-400">
                                        Era {formatCurrency(savedPrice ?? srv.default_price)} → Padrão ({formatCurrency(srvDefault)})
                                      </span>
                                    ) : isDraftModified ? (
                                      <span className="font-bold text-amber-600 dark:text-amber-400">
                                        Era: {savedPrice !== null ? formatCurrency(savedPrice) : `Padrão (${formatCurrency(srv.default_price)})`}
                                      </span>
                                    ) : isAffectedByDefaultChange ? (
                                      <span className="font-bold text-amber-600 dark:text-amber-400">
                                        Padrão: {formatCurrency(srv.default_price)} → {formatCurrency(srvDefault)}
                                      </span>
                                    ) : hasCustomValue ? (
                                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                                        Customizado
                                      </span>
                                    ) : (
                                      <span className="text-slate-400">
                                        Herdando padrão ({formatCurrency(srv.default_price)})
                                      </span>
                                    )}
                                  </div>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Barra de Rascunho Fixa */}
          {(draftChanges.length > 0 || editingBatchId) && (
            <div className="sticky bottom-3 z-30 flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900 dark:bg-slate-950 text-white border border-slate-700 shadow-2xl">
              <div className="flex flex-wrap items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30 font-black text-sm">
                  {draftChanges.length}
                </div>
                <div>
                  <div className="text-xs sm:text-sm font-black">
                    {draftChanges.length} alteração(ões) pendente(s) no rascunho
                  </div>
                  <div className="text-[11px] text-slate-300">
                    {defaultChangesCount} serviço(s) padrão • {modelChangesCount} preço(s) customizado(s) por modelo
                    {draftImpactedModelsCount > 0 && ` • ${draftImpactedModelsCount} modelo(s) impactado(s)`}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {draftChanges.length > 0 && (
                  <ReportButtons
                    onPrint={() => handlePrintReport(buildReportFromDraft())}
                    onCsv={() => handleExportReportCsv(buildReportFromDraft())}
                    dark
                  />
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleDiscardDraft}
                  className="h-9 text-xs font-bold border-slate-700 text-slate-200 hover:bg-slate-800 hover:text-white bg-transparent"
                >
                  Descartar Rascunho
                </Button>
                <Button
                  type="button"
                  onClick={handleOpenReviewModal}
                  className="h-9 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold gap-1.5 px-4"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {editingBatchId
                      ? 'Salvar Alterações no Agendamento'
                      : 'Revisar e Aplicar / Agendar...'}
                  </span>
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 2: PENDING SCHEDULED ADJUSTMENTS                             */}
      {/* =================================================================== */}
      {subTab === 'SCHEDULED' && (
        <div className="space-y-3">
          {pendingBatches.length === 0 ? (
            <div className="p-10 text-center rounded-2xl bg-white dark:bg-[#0e1626] border border-slate-200 dark:border-slate-800 space-y-2">
              <CalendarClock className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
                Nenhum reajuste programado no momento
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Edite ou simule valores na aba <strong>Grade &amp; Reajuste em Lote</strong> e escolha a opção{' '}
                <strong>Agendar para data e hora</strong>.
              </p>
            </div>
          ) : (
            pendingBatches.map(batch => {
              const isExpanded = Boolean(expandedBatches[batch.id]);
              const impactedModelsCount = countImpactedModelsForChanges(
                batch.changes || [],
                services,
                models
              );
              return (
                <div
                  key={batch.id}
                  className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#0e1626] border border-slate-200 dark:border-slate-800 shadow-xs space-y-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge className="bg-amber-500 text-slate-950 text-[10px] font-extrabold">
                          AGENDADO
                        </Badge>
                        <h3 className="text-sm font-black text-slate-900 dark:text-white">
                          {batch.title}
                        </h3>
                        <Badge variant="outline" className="text-[10px] font-bold">
                          {batch.items_count} alteração(ões)
                        </Badge>
                        {impactedModelsCount > 0 && (
                          <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[10px] font-extrabold">
                            {impactedModelsCount} modelo(s) impactado(s)
                          </Badge>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400">
                          <Clock className="w-3.5 h-3.5" />
                          Programado para {new Date(batch.scheduled_for).toLocaleString('pt-BR')} (
                          {formatCountdown(batch.scheduled_for)})
                        </span>
                        {batch.created_by_name && <span>Criado por {batch.created_by_name}</span>}
                      </div>
                      {batch.notes && (
                        <p className="text-xs text-slate-600 dark:text-slate-300">{batch.notes}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <ReportButtons
                        onPrint={() => handlePrintReport(buildReportFromBatch(batch))}
                        onCsv={() => handleExportReportCsv(buildReportFromBatch(batch))}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => toggleExpandBatch(batch.id)}
                        className="h-8 text-xs font-bold gap-1"
                      >
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        <span>{isExpanded ? 'Ocultar Itens' : 'Ver Itens'}</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleLoadPendingIntoGrid(batch)}
                        className="h-8 text-xs font-bold gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Editar na Grade</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleApplyBatchNow(batch)}
                        className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Aplicar Agora</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleCancelBatch(batch)}
                        className="h-8 text-xs font-bold text-rose-600 border-rose-500/30 hover:bg-rose-500/10 gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Cancelar</span>
                      </Button>
                    </div>
                  </div>

                  {isExpanded && (
                    <BatchChangesPreviewTable
                      changes={batch.changes || []}
                      serviceMap={serviceMap}
                      models={models}
                    />
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 3: HISTORY + ROLLBACK                                       */}
      {/* =================================================================== */}
      {subTab === 'HISTORY' && (
        <div className="space-y-3">
          {historyBatches.length === 0 ? (
            <div className="p-10 text-center rounded-2xl bg-white dark:bg-[#0e1626] border border-slate-200 dark:border-slate-800 space-y-2">
              <History className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
                Nenhum reajuste registrado no histórico ainda
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Todo reajuste aplicado (manual ou automático) fica salvo aqui com opção de conferência e reversão.
              </p>
            </div>
          ) : (
            historyBatches.map(batch => {
              const isExpanded = Boolean(expandedBatches[batch.id]);
              const impactedModelsCount = countImpactedModelsForChanges(
                batch.changes || [],
                services,
                models
              );
              const badgeConfig =
                batch.status === 'APPLIED'
                  ? { label: 'APLICADO', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' }
                  : batch.status === 'REVERTED'
                    ? { label: 'REVERTIDO', cls: 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30' }
                    : batch.status === 'FAILED'
                      ? { label: 'FALHOU', cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30' }
                      : { label: 'CANCELADO', cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30' };

              return (
                <div
                  key={batch.id}
                  className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#0e1626] border border-slate-200 dark:border-slate-800 shadow-xs space-y-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className={cn('text-[10px] font-extrabold', badgeConfig.cls)}>
                          {badgeConfig.label}
                        </Badge>
                        <h3 className="text-sm font-black text-slate-900 dark:text-white">
                          {batch.title}
                        </h3>
                        <Badge variant="outline" className="text-[10px] font-bold">
                          {batch.items_count} alteração(ões)
                        </Badge>
                        {impactedModelsCount > 0 && (
                          <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[10px] font-extrabold">
                            {impactedModelsCount} modelo(s) impactado(s)
                          </Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {batch.applied_at && (
                          <span>
                            Aplicado em {new Date(batch.applied_at).toLocaleString('pt-BR')} por{' '}
                            <strong>{batch.applied_by_name || 'Sistema'}</strong>
                          </span>
                        )}
                        {batch.reverted_at && (
                          <span className="text-purple-600 dark:text-purple-400 font-semibold">
                            Revertido em {new Date(batch.reverted_at).toLocaleString('pt-BR')} por{' '}
                            {batch.reverted_by_name || 'Administrador'}
                          </span>
                        )}
                        {!batch.applied_at && (
                          <span>Criado em {new Date(batch.created_at).toLocaleString('pt-BR')}</span>
                        )}
                      </div>

                      {batch.notes && (
                        <p className="text-xs text-slate-600 dark:text-slate-300">{batch.notes}</p>
                      )}
                      {batch.error_message && (
                        <div className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400 font-semibold">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{batch.error_message}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <ReportButtons
                        onPrint={() => handlePrintReport(buildReportFromBatch(batch))}
                        onCsv={() => handleExportReportCsv(buildReportFromBatch(batch))}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => toggleExpandBatch(batch.id)}
                        className="h-8 text-xs font-bold gap-1"
                      >
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        <span>{isExpanded ? 'Ocultar Itens' : 'Ver Itens'}</span>
                      </Button>

                      {batch.status === 'APPLIED' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleRevertBatch(batch)}
                          className="h-8 text-xs font-bold text-amber-700 dark:text-amber-300 border-amber-500/40 hover:bg-amber-500/10 gap-1"
                        >
                          <Undo2 className="w-3.5 h-3.5" />
                          <span>Reverter para Valores Anteriores</span>
                        </Button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <BatchChangesPreviewTable
                      changes={batch.changes || []}
                      serviceMap={serviceMap}
                      models={models}
                    />
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL DE CONFERÊNCIA (ANTES -> DEPOIS) E AGENDAMENTO                 */}
      {/* =================================================================== */}
      {showReviewModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleConfirmBatch}
            className="bg-white dark:bg-[#0e1626] border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    {editingBatchId
                      ? 'Revisar Alterações do Agendamento'
                      : 'Conferir Alterações de Preços (Antes → Depois)'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {draftChanges.length} alteração(ões)
                    {draftImpactedModelsCount > 0
                      ? ` • ${draftImpactedModelsCount} modelo(s) impactado(s)`
                      : ''}. OS já abertas não serão afetadas.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowReviewModal(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Título do Reajuste *
                  </label>
                  <Input
                    required
                    value={batchTitle}
                    onChange={e => setBatchTitle(e.target.value)}
                    placeholder="Ex: Reajuste Tabela Janeiro 2027"
                    className="h-9 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Observações (opcional)
                  </label>
                  <Input
                    value={batchNotes}
                    onChange={e => setBatchNotes(e.target.value)}
                    placeholder="Ex: Adequação anual de insumos"
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              {/* Execution mode */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="text-xs font-black text-slate-800 dark:text-slate-100">
                  Quando aplicar estas alterações?
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {!editingBatchId && (
                    <button
                      type="button"
                      onClick={() => setExecutionMode('NOW')}
                      className={cn(
                        'p-3 rounded-xl border text-left transition-all',
                        executionMode === 'NOW'
                          ? 'border-emerald-500 bg-emerald-500/10 ring-2 ring-emerald-500/20'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                      )}
                    >
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                        Aplicar Imediatamente
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Atualiza a tabela de preços agora mesmo para novas OS.
                      </div>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setExecutionMode('SCHEDULED')}
                    className={cn(
                      'p-3 rounded-xl border text-left transition-all',
                      editingBatchId && 'sm:col-span-2',
                      executionMode === 'SCHEDULED'
                        ? 'border-amber-500 bg-amber-500/10 ring-2 ring-amber-500/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    )}
                  >
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                      Agendar para Data e Hora
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      O servidor executa automaticamente na data programada, sem depender de ninguém logado.
                    </div>
                  </button>
                </div>

                {executionMode === 'SCHEDULED' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        Data de Vigência *
                      </label>
                      <Input
                        type="date"
                        required
                        value={scheduleDate}
                        onChange={e => setScheduleDate(e.target.value)}
                        className="h-9 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        Horário *
                      </label>
                      <Input
                        type="time"
                        required
                        value={scheduleTime}
                        onChange={e => setScheduleTime(e.target.value)}
                        className="h-9 text-xs font-bold"
                      />
                    </div>
                  </div>
                )}
              </div>

              <BatchChangesPreviewTable
                changes={draftChanges}
                serviceMap={serviceMap}
                models={models}
                draftModelOverrides={draftModelOverrides}
              />
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/40">
              <ReportButtons
                onPrint={() => handlePrintReport(buildReportFromDraft())}
                onCsv={() => handleExportReportCsv(buildReportFromDraft())}
              />
              <div className="flex items-center gap-2 ml-auto">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowReviewModal(false)}
                  className="h-9 text-xs font-bold"
                >
                  Voltar à Grade
                </Button>
                <Button
                  type="submit"
                  className="h-9 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold gap-1.5 px-4"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {editingBatchId
                      ? 'Salvar Agendamento'
                      : executionMode === 'NOW'
                        ? 'Confirmar e Aplicar Agora'
                        : 'Confirmar Agendamento Automático'}
                  </span>
                </Button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function BatchChangesPreviewTable({
  changes,
  serviceMap,
  models,
  draftModelOverrides
}: {
  changes: PriceAdjustmentChangeItem[];
  serviceMap: Map<string, Service>;
  models?: ItemModel[];
  draftModelOverrides?: Record<string, Record<string, number | null | undefined>>;
}) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
      <div className="max-h-72 overflow-y-auto">
        <table className="w-full text-xs border-collapse">
          <thead className="bg-slate-50 dark:bg-slate-950/80 border-b border-slate-200 dark:border-slate-800 sticky top-0">
            <tr>
              <th className="px-3 py-2 text-left font-bold text-slate-600 dark:text-slate-300">
                Item / Serviço
              </th>
              <th className="px-3 py-2 text-right font-bold text-slate-600 dark:text-slate-300">
                Antes
              </th>
              <th className="px-3 py-2 text-center font-bold text-slate-400 w-6"></th>
              <th className="px-3 py-2 text-right font-bold text-slate-600 dark:text-slate-300">
                Depois
              </th>
              <th className="px-3 py-2 text-right font-bold text-slate-600 dark:text-slate-300">
                Variação
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {changes.map((ch, idx) => {
              const srvObj = serviceMap.get(ch.service_id);
              const fallbackDefault = Number(srvObj?.default_price || 0);
              const { deltaValue, deltaPercent } = formatPriceDeltaSummary(
                ch.old_price,
                ch.new_price,
                fallbackDefault
              );
              const inheritedCount =
                ch.kind === 'SERVICE_DEFAULT' && models
                  ? countModelsInheritingServiceDefault(
                      { id: ch.service_id, category_ids: srvObj?.category_ids },
                      models,
                      draftModelOverrides
                    )
                  : 0;
              return (
                <tr key={`${ch.kind}-${ch.service_id}-${ch.model_id || 'srv'}-${idx}`}>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className={cn(
                          'text-[9px] font-bold shrink-0',
                          ch.kind === 'SERVICE_DEFAULT'
                            ? 'border-blue-500/40 text-blue-600 dark:text-blue-300'
                            : 'border-emerald-500/40 text-emerald-600 dark:text-emerald-300'
                        )}
                      >
                        {ch.kind === 'SERVICE_DEFAULT' ? 'Padrão' : 'Modelo'}
                      </Badge>
                      <span className="font-bold text-slate-800 dark:text-slate-100 truncate max-w-[260px]">
                        {ch.kind === 'SERVICE_DEFAULT'
                          ? ch.service_name
                          : `${ch.model_name || 'Modelo'} • ${ch.service_name}`}
                      </span>
                    </div>
                    {inheritedCount > 0 && (
                      <div className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 mt-0.5 pl-1">
                        Afeta automaticamente {inheritedCount} modelo(s) que herdam o padrão
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right text-slate-500 dark:text-slate-400">
                    {ch.old_price !== null && ch.old_price !== undefined
                      ? formatCurrency(ch.old_price)
                      : `Herdado (${formatCurrency(fallbackDefault)})`}
                  </td>
                  <td className="px-1 py-2 text-center text-slate-400">
                    <ArrowRight className="w-3 h-3 inline" />
                  </td>
                  <td className="px-3 py-2 text-right font-extrabold text-slate-900 dark:text-white">
                    {ch.new_price !== null && ch.new_price !== undefined
                      ? formatCurrency(ch.new_price)
                      : 'Herdar padrão'}
                  </td>
                  <td
                    className={cn(
                      'px-3 py-2 text-right font-bold',
                      deltaValue > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : deltaValue < 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-400'
                    )}
                  >
                    {deltaValue > 0 ? '+' : ''}
                    {formatCurrency(deltaValue)}
                    {deltaPercent !== null ? ` (${deltaPercent > 0 ? '+' : ''}${deltaPercent}%)` : ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ReportButtons({
  onPrint,
  onCsv,
  dark = false
}: {
  onPrint: () => void;
  onCsv: () => void;
  dark?: boolean;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onPrint}
        title="Gerar relatório formatado para impressão ou PDF"
        className={cn(
          'h-8 text-xs font-bold gap-1',
          dark && 'border-slate-700 text-slate-200 hover:bg-slate-800 hover:text-white bg-transparent'
        )}
      >
        <Printer className="w-3.5 h-3.5" />
        <span>Imprimir / PDF</span>
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onCsv}
        title="Baixar planilha CSV com todos os modelos impactados"
        className={cn(
          'h-8 text-xs font-bold gap-1',
          dark
            ? 'border-slate-700 text-emerald-300 hover:bg-slate-800 hover:text-emerald-200 bg-transparent'
            : 'border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10'
        )}
      >
        <Download className="w-3.5 h-3.5" />
        <span>CSV</span>
      </Button>
    </div>
  );
}

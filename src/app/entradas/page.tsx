'use client';

import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { 
  ClipboardList, 
  Search, 
  Printer, 
  PackageCheck, 
  PlusCircle, 
  RotateCcw, 
  Trash2, 
  X, 
  Phone, 
  QrCode,
  MessageCircle,
  Calendar,
  StickyNote,
  BookmarkCheck,
  Eye,
  Edit3,
  FilePenLine
} from 'lucide-react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { AppStore } from '@/lib/store';
import { dispatchOrderPrint } from '@/lib/direct-print';
import { buildWhatsAppOrderMessage, buildWhatsAppWebUrl } from '@/lib/whatsapp-messages';
import { ServiceOrder, CompanySettings, Payment } from '@/types';
import { formatCurrency, formatDateTime, getPaymentMethodLabel, getPaymentStatusBadge, getStatusBadgeConfig, sanitizeSingleSpaceInput, stripLegacyExternalDeliveryTag } from '@/lib/utils';
import { formatElapsedCompact, getExpectedDeadlineState } from '@/lib/kanban-card-layout';
import {
  computeDateRangeFromPreset,
  ENTRIES_DATE_FIELD_OPTIONS,
  EntriesDateField,
  EntriesStatusFilter,
  getOrderClosingDate,
  matchesEntriesDateFilter,
  matchesEntriesStatusFilter,
  SHORT_DATE_PRESET_OPTIONS,
  ShortDatePreset
} from '@/lib/screen-filters';
import {
  GLOBAL_SEARCH_SYNC_EVENT,
  GlobalSearchSyncDetail,
  dispatchGlobalSearchSync,
  matchesServiceOrderSearch
} from '@/lib/search-utils';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { DialogModal, DialogModalProps } from '@/components/ui/dialog-modal';
import { DeliveryCheckoutModal } from '@/components/entradas/DeliveryCheckoutModal';
import { OrderDetailsModal } from '@/components/entradas/OrderDetailsModal';
import { EditOrderModal } from '@/components/entradas/EditOrderModal';
import { EditDeliveredOrderModal } from '@/components/entradas/EditDeliveredOrderModal';
import { ReopenOrderModal } from '@/components/entradas/ReopenOrderModal';
import { DeleteOrderModal } from '@/components/entradas/DeleteOrderModal';
import { PaginationBar } from '@/components/ui/pagination-bar';
import { paginateItems } from '@/lib/pagination';
import { ColumnCustomizer, ColumnDefinition } from '@/components/ui/ColumnCustomizer';
import { getOrderedVisibleColumnIds, normalizeTableColumnConfig } from '@/lib/user-ui-preferences';
import { useUserUiPreferences } from '@/lib/use-user-shortcuts';

type EntriesDatePreset = ShortDatePreset | 'CUSTOM';

const ENTRIES_TABLE_COLUMNS: ColumnDefinition[] = [
  { id: 'order_number', label: 'Nº da OS', locked: true },
  { id: 'customer', label: 'Cliente' },
  { id: 'items', label: 'Itens / Equipamentos' },
  { id: 'opened_at', label: 'Data Abertura' },
  { id: 'closed_at', label: 'Data Encerramento' },
  { id: 'nfce', label: 'NFC-e' },
  { id: 'status', label: 'Status Operacional' },
  { id: 'financial_status', label: 'Financeiro' },
  { id: 'total_amount', label: 'Valor Total' },
  // Colunas extras opcionais (ocultas por padrão, configuráveis por usuário)
  { id: 'attendant', label: 'Atendente (Abertura)' },
  { id: 'technician', label: 'Técnico Responsável' },
  { id: 'delivered_by', label: 'Atendente (Baixa)' },
  { id: 'receiver', label: 'Recebedor (Retirada)' },
  { id: 'payment_methods', label: 'Forma de Pagamento' },
  { id: 'paid_remaining', label: 'Pago / Restante' },
  { id: 'discount_surcharge', label: 'Desconto / Acréscimo' },
  { id: 'item_count', label: 'Qtd. Itens' },
  { id: 'verdicts', label: 'Parecer Técnico' },
  { id: 'expected_at', label: 'Previsão / Prazo' },
  { id: 'cycle_time', label: 'Tempo Total (Ciclo)' },
  { id: 'notes_col', label: 'Observações / Nota Interna' },
  { id: 'actions', label: 'Ações', locked: true }
];

const ENTRIES_OPTIONAL_HIDDEN_COLUMNS: string[] = [
  'attendant',
  'technician',
  'delivered_by',
  'receiver',
  'payment_methods',
  'paid_remaining',
  'discount_surcharge',
  'item_count',
  'verdicts',
  'expected_at',
  'cycle_time',
  'notes_col'
];

function EntriesListContent() {
  const searchParams = useSearchParams();
  const initialSearch = searchParams.get('search') || '';
  const urlDateFieldRaw = searchParams.get('dateField');
  const urlDatePresetRaw = searchParams.get('datePreset');
  const urlStatusRaw = searchParams.get('status');
  const urlPaymentMethodRaw = (searchParams.get('paymentMethod') || '').trim().toUpperCase();

  const urlDateField: EntriesDateField | null =
    urlDateFieldRaw === 'OPENED_AT' || urlDateFieldRaw === 'CLOSED_AT' ? urlDateFieldRaw : null;
  const urlDatePreset: ShortDatePreset | null =
    urlDatePresetRaw && ['TODOS', 'HOJE', 'ONTEM', '7_DIAS', 'ESTE_MES'].includes(urlDatePresetRaw)
      ? (urlDatePresetRaw as ShortDatePreset)
      : null;
  const urlStatus: EntriesStatusFilter | null =
    urlStatusRaw && ['ALL', 'PROCESSING', 'READY', 'DELIVERED'].includes(urlStatusRaw)
      ? (urlStatusRaw as EntriesStatusFilter)
      : null;
  const validPaymentMethods = [
    'PIX',
    'CARTAO_CREDITO',
    'CARTAO_DEBITO',
    'CREDITO',
    'DEBITO',
    'DINHEIRO',
    'A_PRAZO',
    'TRANSFERENCIA',
    'BOLETO',
    'ISENTO',
    'OUTROS'
  ];
  const urlPaymentMethod = validPaymentMethods.includes(urlPaymentMethodRaw) ? urlPaymentMethodRaw : '';
  const hasUrlFilterOverride = Boolean(
    !initialSearch && (urlDateField || urlDatePreset || urlStatus || urlPaymentMethod)
  );

  const { currentCompany, currentUser, hasPermission } = useAuth();
  const { uiPrefs, saveUiPrefs } = useUserUiPreferences();
  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [settings, setSettings] = useState<CompanySettings>(AppStore.getSettings(currentCompany.id));
  const [searchTerm, setSearchTerm] = useState(initialSearch);
  const initialEffective = AppStore.getEffectiveScreenFilters(currentCompany.id, currentUser?.id).entradas;
  const resolvedInitialPreset: EntriesDatePreset = initialSearch
    ? 'TODOS'
    : (urlDatePreset || initialEffective.datePreset);
  const initialRange = initialSearch ? { startDate: '', endDate: '' } : computeDateRangeFromPreset(resolvedInitialPreset);
  const [statusFilter, setStatusFilter] = useState<EntriesStatusFilter>(
    initialSearch ? 'ALL' : (urlStatus || initialEffective.status)
  );
  const [dateField, setDateField] = useState<EntriesDateField>(
    initialSearch ? 'OPENED_AT' : (urlDateField || initialEffective.dateField)
  );
  const [datePreset, setDatePreset] = useState<EntriesDatePreset>(resolvedInitialPreset);
  const [startDate, setStartDate] = useState<string>(initialRange.startDate);
  const [endDate, setEndDate] = useState<string>(initialRange.endDate);
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<string>(urlPaymentMethod);
  const [hasPersonalDefault, setHasPersonalDefault] = useState<boolean>(() =>
    Boolean(AppStore.getUserScreenFilterPreferences(currentCompany.id, currentUser?.id).entradas)
  );
  const [savedFeedback, setSavedFeedback] = useState(false);
  const hasManualFilterChangeRef = useRef(hasUrlFilterOverride);
  
  // Modal selection states
  const [selectedOrderForDetails, setSelectedOrderForDetails] = useState<ServiceOrder | null>(null);
  const [selectedOrderForDelivery, setSelectedOrderForDelivery] = useState<ServiceOrder | null>(null);
  const [orderToEdit, setOrderToEdit] = useState<ServiceOrder | null>(null);
  const [orderToEditDelivered, setOrderToEditDelivered] = useState<ServiceOrder | null>(null);
  const [orderToReopen, setOrderToReopen] = useState<ServiceOrder | null>(null);
  const [orderToDelete, setOrderToDelete] = useState<ServiceOrder | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Notification and Dialog Modals
  const [actionAlert, setActionAlert] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [dialogModal, setDialogModal] = useState<DialogModalProps | null>(null);

  const canApplyDiscount = hasPermission('apply_discount_on_delivery') || hasPermission('orders_discount') || currentUser?.role === 'ADMINISTRADOR';
  const canAllowZeroValue = hasPermission('allow_zero_value_delivery') || currentUser?.role === 'ADMINISTRADOR';
  const canEditEntry = hasPermission('edit_entry') || hasPermission('orders_edit') || currentUser?.role === 'ADMINISTRADOR';
  const canEditDeliveredOrder = hasPermission('edit_delivered_order') || currentUser?.role === 'ADMINISTRADOR';
  const canReopenEntry = hasPermission('reopen_entry') || hasPermission('orders_reopen') || currentUser?.role === 'ADMINISTRADOR';
  const canDeleteEntry = hasPermission('delete_entry') || hasPermission('orders_cancel') || currentUser?.role === 'ADMINISTRADOR';
  const canAdjustItemServices = hasPermission('adjust_item_services') || currentUser?.role === 'ADMINISTRADOR';
  const canChangeItemModel = hasPermission('change_item_model') || currentUser?.role === 'ADMINISTRADOR';

  const loadData = () => {
    const data = AppStore.getServiceOrders(currentCompany.id);
    const sets = AppStore.getSettings(currentCompany.id);
    setOrders(data);
    setPayments(AppStore.getPayments(currentCompany.id));
    setSettings(sets);
    setHasPersonalDefault(Boolean(AppStore.getUserScreenFilterPreferences(currentCompany.id, currentUser?.id).entradas));
    if (!hasManualFilterChangeRef.current && !initialSearch) {
      const effective = AppStore.getEffectiveScreenFilters(currentCompany.id, currentUser?.id).entradas;
      const range = computeDateRangeFromPreset(effective.datePreset);
      setStatusFilter(effective.status);
      setDateField(effective.dateField);
      setDatePreset(effective.datePreset);
      setStartDate(range.startDate);
      setEndDate(range.endDate);
    }
  };

  useEffect(() => {
    hasManualFilterChangeRef.current = hasUrlFilterOverride;
    loadData();
    const handleUpdate = () => loadData();
    window.addEventListener('supreme_store_updated', handleUpdate);
    return () => window.removeEventListener('supreme_store_updated', handleUpdate);
  }, [currentCompany.id, currentUser?.id]);

  useEffect(() => {
    setSearchTerm(initialSearch);
    if (initialSearch.trim()) {
      setStatusFilter('ALL');
      setDateField('OPENED_AT');
      setDatePreset('TODOS');
      setStartDate('');
      setEndDate('');
    } else if (hasUrlFilterOverride) {
      hasManualFilterChangeRef.current = true;
      const effective = AppStore.getEffectiveScreenFilters(currentCompany.id, currentUser?.id).entradas;
      const nextPreset = urlDatePreset || effective.datePreset;
      const range = computeDateRangeFromPreset(nextPreset);
      setStatusFilter(urlStatus || effective.status);
      setDateField(urlDateField || effective.dateField);
      setDatePreset(nextPreset);
      setStartDate(range.startDate);
      setEndDate(range.endDate);
    } else if (!hasManualFilterChangeRef.current) {
      const effective = AppStore.getEffectiveScreenFilters(currentCompany.id, currentUser?.id).entradas;
      const range = computeDateRangeFromPreset(effective.datePreset);
      setStatusFilter(effective.status);
      setDateField(effective.dateField);
      setDatePreset(effective.datePreset);
      setStartDate(range.startDate);
      setEndDate(range.endDate);
    }
  }, [initialSearch, hasUrlFilterOverride, urlDateField, urlDatePreset, urlStatus, currentCompany.id, currentUser?.id]);

  useEffect(() => {
    const handleHeaderSearchSync = (e: Event) => {
      const detail = (e as CustomEvent<GlobalSearchSyncDetail>).detail;
      if (detail?.source !== 'header') return;
      const nextQuery = detail.query || '';
      setSearchTerm(nextQuery);
      if (nextQuery.trim()) {
        if (!hasManualFilterChangeRef.current) {
          setStatusFilter('ALL');
          setDateField('OPENED_AT');
          setDatePreset('TODOS');
          setStartDate('');
          setEndDate('');
        }
      } else if (!hasManualFilterChangeRef.current) {
        const effective = AppStore.getEffectiveScreenFilters(currentCompany.id, currentUser?.id).entradas;
        const range = computeDateRangeFromPreset(effective.datePreset);
        setStatusFilter(effective.status);
        setDateField(effective.dateField);
        setDatePreset(effective.datePreset);
        setStartDate(range.startDate);
        setEndDate(range.endDate);
      }
    };
    window.addEventListener(GLOBAL_SEARCH_SYNC_EVENT, handleHeaderSearchSync);
    return () => window.removeEventListener(GLOBAL_SEARCH_SYNC_EVENT, handleHeaderSearchSync);
  }, [currentCompany.id, currentUser?.id]);

  const handleLocalSearchChange = (nextVal: string) => {
    const cleanVal = sanitizeSingleSpaceInput(nextVal);
    setSearchTerm(cleanVal);
    dispatchGlobalSearchSync(cleanVal, 'entradas');
    if (typeof window !== 'undefined') {
      const nextUrl = cleanVal.trim()
        ? `/entradas?search=${encodeURIComponent(cleanVal.trim())}`
        : '/entradas';
      window.history.replaceState(null, '', nextUrl);
    }
  };

  if (!currentUser) return null;

  if (!hasPermission('view_entries') && !hasPermission('orders_view')) {
    return (
      <div className="max-w-2xl mx-auto mt-10 p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xl text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-rose-100 dark:bg-rose-950 text-rose-600 flex items-center justify-center mx-auto">
          <ClipboardList className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Acesso Restrito às Ordens de Serviço</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Seu usuário não possui permissão para visualizar a lista geral de ordens de serviço. Solicite ao Administrador o ajuste.
        </p>
        <div className="pt-2">
          <Link href="/dashboard">
            <Button className="bg-slate-900 text-white font-bold rounded-xl">Voltar ao Painel</Button>
          </Link>
        </div>
      </div>
    );
  }

  const handleSendWhatsAppOrder = (order: ServiceOrder) => {
    const isDelivered = order.status === 'ENTREGUE';
    const isCompleted = order.status === 'PRONTA';
    const templateKey = isDelivered
      ? 'order_delivered'
      : isCompleted
        ? 'order_ready'
        : 'order_in_progress';

    const message = buildWhatsAppOrderMessage({
      tenantId: currentCompany.id,
      companyName: currentCompany.trade_name,
      order,
      templateKey
    });
    const waUrl = buildWhatsAppWebUrl(order.customer?.phone, message);
    if (!waUrl) return;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  const applyDatePreset = (preset: EntriesDatePreset) => {
    hasManualFilterChangeRef.current = true;
    setDatePreset(preset);
    const range = computeDateRangeFromPreset(preset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const handleSaveDefaultFilter = () => {
    if (!currentUser?.id || datePreset === 'CUSTOM') return;
    AppStore.saveUserScreenFilterPreference(currentCompany.id, currentUser.id, 'entradas', {
      status: statusFilter,
      datePreset,
      dateField
    });
    setHasPersonalDefault(true);
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 2500);
  };

  const handleResetDefaultFilter = () => {
    if (!currentUser?.id) return;
    AppStore.clearUserScreenFilterPreference(currentCompany.id, currentUser.id, 'entradas');
    setHasPersonalDefault(false);
    hasManualFilterChangeRef.current = false;
    const effective = AppStore.getEffectiveScreenFilters(currentCompany.id, currentUser.id).entradas;
    const range = computeDateRangeFromPreset(effective.datePreset);
    setStatusFilter(effective.status);
    setDateField(effective.dateField);
    setDatePreset(effective.datePreset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  // Filter Orders & Tab Counts
  const orderIdsForPaymentMethod = paymentMethodFilter
    ? new Set(
        [
          ...payments.filter(p => (p.payment_method || '').toUpperCase() === paymentMethodFilter),
          ...orders.flatMap(o =>
            (o.payments || []).filter(p => (p.payment_method || '').toUpperCase() === paymentMethodFilter)
          )
        ].map(p => p.service_order_id)
      )
    : null;

  const dateAndSearchOrders = orders.filter(
    o =>
      matchesEntriesDateFilter(o, dateField, startDate, endDate) &&
      matchesServiceOrderSearch(o, searchTerm) &&
      (!orderIdsForPaymentMethod || orderIdsForPaymentMethod.has(o.id))
  );
  const countAll = dateAndSearchOrders.length;
  const countProcessing = dateAndSearchOrders.filter(o => matchesEntriesStatusFilter(o.status, 'PROCESSING')).length;
  const countReady = dateAndSearchOrders.filter(o => matchesEntriesStatusFilter(o.status, 'READY')).length;
  const countDelivered = dateAndSearchOrders.filter(o => matchesEntriesStatusFilter(o.status, 'DELIVERED')).length;

  const rawFilteredOrders = dateAndSearchOrders.filter(o => matchesEntriesStatusFilter(o.status, statusFilter));
  const filteredOrders =
    dateField === 'CLOSED_AT'
      ? [...rawFilteredOrders].sort((a, b) => {
          const aTime = new Date(getOrderClosingDate(a) || 0).getTime();
          const bTime = new Date(getOrderClosingDate(b) || 0).getTime();
          return bTime - aTime;
        })
      : rawFilteredOrders;
  const filteredTotalAmount = filteredOrders.reduce((acc, o) => acc + (Number(o.total_amount) || 0), 0);
  const paginatedOrders = paginateItems(filteredOrders, currentPage, pageSize);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, dateField, startDate, endDate, searchTerm, paymentMethodFilter]);

  return (
    <div className="space-y-6 pb-20">
      {/* Global Dialog Modal */}
      {dialogModal && <DialogModal {...dialogModal} />}

      {/* Alert banner */}
      {actionAlert && (
        <div className={`p-4 rounded-2xl border text-xs font-bold flex items-center justify-between animate-in fade-in-0 duration-150 ${
          actionAlert.type === 'success' ? 'bg-emerald-50 text-emerald-900 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-200' : 'bg-rose-50 text-rose-900 border-rose-300'
        }`}>
          <span>{actionAlert.message}</span>
          <button onClick={() => setActionAlert(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-slate-900 text-white shadow-md">
              <ClipboardList className="w-5 h-5" />
            </span>
            Ordens de Serviço & Entregas
          </h1>
          <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Histórico completo de atendimentos, controle financeiro e baixa no balcão.
          </p>
        </div>

        <Link href="/entradas/nova">
          <Button className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs h-9 gap-1.5 shadow-md shadow-emerald-600/20">
            <PlusCircle className="w-4 h-4" />
            <span>+ Nova Ordem / Comanda</span>
          </Button>
        </Link>
      </div>

      {/* Filter Tabs & Search */}
      <div data-tour="entries-filters" className="flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-800/60 p-1 rounded-xl border border-slate-200 dark:border-slate-800 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => {
              hasManualFilterChangeRef.current = true;
              setStatusFilter('ALL');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              statusFilter === 'ALL' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Todas ({countAll})
          </button>
          <button
            type="button"
            onClick={() => {
              hasManualFilterChangeRef.current = true;
              setStatusFilter('PROCESSING');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              statusFilter === 'PROCESSING' ? 'bg-white dark:bg-slate-900 text-amber-600 shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Em Andamento ({countProcessing})
          </button>
          <button
            type="button"
            onClick={() => {
              hasManualFilterChangeRef.current = true;
              setStatusFilter('READY');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              statusFilter === 'READY' ? 'bg-white dark:bg-slate-900 text-emerald-600 shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Prontas p/ Retirada ({countReady})
          </button>
          <button
            type="button"
            onClick={() => {
              hasManualFilterChangeRef.current = true;
              setStatusFilter('DELIVERED');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              statusFilter === 'DELIVERED' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Entregues ({countDelivered})
          </button>
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            placeholder="Buscar por OS, cliente, serial ou modelo..."
            value={searchTerm}
            onChange={e => handleLocalSearchChange(e.target.value)}
            className="pl-9 pr-8 h-10 text-xs rounded-xl"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => handleLocalSearchChange('')}
              aria-label="Limpar busca"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Date Filter Bar */}
      <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-3 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-0.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80 mr-1">
              <Calendar className="w-3.5 h-3.5 text-emerald-600 ml-1.5 shrink-0" />
              {ENTRIES_DATE_FIELD_OPTIONS.map(opt => {
                const isSelected = dateField === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      hasManualFilterChangeRef.current = true;
                      setDateField(opt.value);
                    }}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                      isSelected
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                    title={`Filtrar período pela ${opt.label.toLowerCase()}`}
                  >
                    {opt.value === 'OPENED_AT' ? 'Abertura' : 'Encerramento'}
                  </button>
                );
              })}
            </div>
            {SHORT_DATE_PRESET_OPTIONS.map(opt => (
              <button
                key={opt.value}
                type="button"
                onClick={() => applyDatePreset(opt.value)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                  datePreset === opt.value
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500">De:</span>
              <Input
                type="date"
                value={startDate}
                onChange={e => {
                  hasManualFilterChangeRef.current = true;
                  setStartDate(e.target.value);
                  setDatePreset('CUSTOM');
                }}
                className="h-8 text-xs rounded-xl w-36"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500">Até:</span>
              <Input
                type="date"
                value={endDate}
                onChange={e => {
                  hasManualFilterChangeRef.current = true;
                  setEndDate(e.target.value);
                  setDatePreset('CUSTOM');
                }}
                className="h-8 text-xs rounded-xl w-36"
              />
            </div>
            {(startDate || endDate) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => applyDatePreset('TODOS')}
                className="h-8 px-2.5 text-[11px] font-bold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg"
              >
                Limpar Data
              </Button>
            )}
            {(statusFilter !== 'ALL' || dateField !== 'OPENED_AT' || startDate || endDate || searchTerm.trim() || paymentMethodFilter) && (
              <Badge className="bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold">
                Exibindo {filteredOrders.length} de {orders.length}
                {(dateField === 'CLOSED_AT' || startDate || endDate) && ` • Total: ${formatCurrency(filteredTotalAmount)}`}
              </Badge>
            )}
            {paymentMethodFilter && (
              <button
                type="button"
                onClick={() => {
                  hasManualFilterChangeRef.current = true;
                  setPaymentMethodFilter('');
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[10px] font-bold hover:bg-blue-100 dark:hover:bg-blue-900/60"
                title="Remover filtro de forma de pagamento"
              >
                <span>Forma de pagamento: {paymentMethodFilter}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {savedFeedback && (
              <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                Padrão salvo!
              </span>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleSaveDefaultFilter}
              disabled={datePreset === 'CUSTOM'}
              title={datePreset === 'CUSTOM' ? 'Selecione um período predefinido para salvar como padrão' : 'Abrir sempre Entradas com este filtro de status e período'}
              className="h-8 px-2.5 text-[11px] font-bold rounded-xl gap-1.5 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
            >
              <BookmarkCheck className="w-3.5 h-3.5" />
              <span>Salvar como meu padrão</span>
            </Button>
            {hasPersonalDefault && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleResetDefaultFilter}
                title="Voltar ao padrão definido pela empresa"
                className="h-8 px-2 text-[11px] font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-xl gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Padrão empresa</span>
              </Button>
            )}
            <ColumnCustomizer
              columns={ENTRIES_TABLE_COLUMNS}
              config={uiPrefs.tableColumns.entradas}
              defaultHidden={[
                ...(settings.external_payment_mode ? [] : ['nfce']),
                ...ENTRIES_OPTIONAL_HIDDEN_COLUMNS
              ]}
              onChange={next =>
                saveUiPrefs({
                  tableColumns: {
                    ...uiPrefs.tableColumns,
                    entradas: next
                  }
                })
              }
              onReset={() =>
                saveUiPrefs({
                  tableColumns: {
                    ...uiPrefs.tableColumns,
                    entradas: normalizeTableColumnConfig(
                      null,
                      ENTRIES_TABLE_COLUMNS.map(c => c.id),
                      [
                        ...(settings.external_payment_mode ? [] : ['nfce']),
                        ...ENTRIES_OPTIONAL_HIDDEN_COLUMNS
                      ]
                    )
                  }
                })
              }
            />
          </div>
        </div>
      </Card>

      {/* Orders List Table (Desktop) & Cards (Mobile) */}
      <Card data-tour="entries-list" className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 shadow-sm bg-white dark:bg-slate-900 overflow-hidden">
        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800/70">
          {filteredOrders.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400 dark:text-slate-600">
              Nenhuma ordem de serviço encontrada.
            </div>
          ) : (
            paginatedOrders.pageItems.map(order => {
              const statusConfig = getStatusBadgeConfig(order.status);
              const isDelivered = order.status === 'ENTREGUE';
              const finConfig = getPaymentStatusBadge(order.financial_status);
              return (
                <div key={order.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setSelectedOrderForDetails(order)}
                        className="font-mono font-bold text-emerald-600 dark:text-emerald-400 hover:underline text-left"
                      >
                        #{order.order_number}
                      </button>
                      <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                        {order.customer?.name || 'Cliente'}
                      </div>
                      <div className="text-[11px] text-slate-500 space-y-0.5">
                        <div>
                          Abertura: {formatDateTime(order.opened_at)}
                          {order.assigned_technician_name ? ` • Téc: ${order.assigned_technician_name}` : ''}
                        </div>
                        {isDelivered && (order.delivery_info?.delivered_at || order.delivered_at || order.closed_at) && (
                          <div className="text-emerald-700 dark:text-emerald-400 font-medium">
                            Baixa: {formatDateTime((order.delivery_info?.delivered_at || order.delivered_at || order.closed_at)!)}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="font-black text-sm text-slate-900 dark:text-white shrink-0">
                      {formatCurrency(order.total_amount)}
                    </span>
                  </div>

                  <div className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
                    {order.items?.map((it, idx) => (
                      <div key={idx} className="truncate">
                        <span className="font-semibold text-slate-900 dark:text-white">{it.model?.name || 'Item'}</span>
                        <span className="font-mono text-slate-400 ml-1">({it.internal_identifier})</span>
                      </div>
                    ))}
                    {order.notes?.trim() && (
                      <div className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 text-amber-900 dark:text-amber-200">
                        <span className="font-bold">Obs.:</span> {order.notes.trim()}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge className={`${statusConfig.className} text-[10px] font-bold`}>{statusConfig.label}</Badge>
                    <Badge className={`${finConfig.className} text-[10px]`}>{finConfig.label}</Badge>
                    {order.delivery_info?.nfce_number && (
                      <Badge className="bg-sky-100 text-sky-800 border border-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-800 font-mono text-[10px]">
                        NFC-e #{order.delivery_info.nfce_number}
                      </Badge>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setSelectedOrderForDetails(order)}
                      className="text-xs h-8 rounded-xl px-2.5 gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Analisar</span>
                    </Button>
                    {!isDelivered && order.status !== 'CANCELADA' && (
                      <>
                        {canEditEntry && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setOrderToEdit(order)}
                            className="text-xs h-8 rounded-xl px-2.5 gap-1"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Editar</span>
                          </Button>
                        )}
                        <Button
                          size="sm"
                          onClick={() => setSelectedOrderForDelivery(order)}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs h-8 rounded-xl px-2.5 gap-1"
                        >
                          <PackageCheck className="w-3.5 h-3.5" />
                          <span>Baixa / Entrega</span>
                        </Button>
                      </>
                    )}
                    {isDelivered && canEditDeliveredOrder && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setOrderToEditDelivered(order)}
                        className="text-sky-600 border-sky-300 text-xs h-8 rounded-xl px-2.5 gap-1"
                      >
                        <FilePenLine className="w-3.5 h-3.5" />
                        <span>Corrigir Baixa</span>
                      </Button>
                    )}
                    {isDelivered && canReopenEntry && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setOrderToReopen(order)}
                        className="text-amber-600 border-amber-300 text-xs h-8 rounded-xl px-2.5 gap-1"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reabrir</span>
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table */}
        {(() => {
          const defaultHiddenCols = [
            ...(settings.external_payment_mode ? [] : ['nfce']),
            ...ENTRIES_OPTIONAL_HIDDEN_COLUMNS
          ];
          const visibleColIds = getOrderedVisibleColumnIds(
            ENTRIES_TABLE_COLUMNS.map(c => c.id),
            uiPrefs.tableColumns.entradas,
            defaultHiddenCols
          );
          const hasDedicatedTechnicianCol = visibleColIds.includes('technician');
          const colLabelMap = new Map(ENTRIES_TABLE_COLUMNS.map(c => [c.id, c.label]));
          const paymentsByOrderId = new Map<string, Payment[]>();
          for (const p of payments as Payment[]) {
            const list = paymentsByOrderId.get(p.service_order_id) || [];
            list.push(p);
            paymentsByOrderId.set(p.service_order_id, list);
          }

          return (
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-950/40 text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                    {visibleColIds.map(colId => (
                      <th
                        key={colId}
                        className={`py-3 px-4 whitespace-nowrap ${
                          colId === 'total_amount' ||
                          colId === 'paid_remaining' ||
                          colId === 'discount_surcharge' ||
                          colId === 'actions'
                            ? 'text-right'
                            : colId === 'item_count'
                              ? 'text-center'
                              : ''
                        }`}
                      >
                        {colLabelMap.get(colId)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50 text-xs">
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={visibleColIds.length} className="py-8 text-center text-slate-400 dark:text-slate-600">
                        Nenhuma ordem de serviço encontrada.
                      </td>
                    </tr>
                  ) : (
                    paginatedOrders.pageItems.map(order => {
                      const statusConfig = getStatusBadgeConfig(order.status);
                      const isDelivered = order.status === 'ENTREGUE';
                      const finConfig = getPaymentStatusBadge(order.financial_status);
                      const closedAt = getOrderClosingDate(order);

                      const renderCell = (colId: string) => {
                        switch (colId) {
                          case 'order_number':
                            return (
                              <td key={colId} className="py-3.5 px-4 font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setSelectedOrderForDetails(order)}
                                  className="hover:underline text-left cursor-pointer"
                                  title="Visualizar / Analisar OS completa"
                                >
                                  {order.order_number}
                                </button>
                              </td>
                            );
                          case 'customer':
                            return (
                              <td key={colId} className="py-3.5 px-4">
                                <div className="font-bold text-slate-900 dark:text-white">
                                  {order.customer?.name || 'Cliente'}
                                </div>
                                <div className="text-[11px] text-slate-500 flex items-center gap-1">
                                  <Phone className="w-3 h-3 text-emerald-600" />
                                  <span>{order.customer?.phone}</span>
                                </div>
                                {!hasDedicatedTechnicianCol && order.assigned_technician_name && (
                                  <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">Téc:</span>
                                    <span className="truncate">{order.assigned_technician_name}</span>
                                  </div>
                                )}
                              </td>
                            );
                          case 'items': {
                            const cleanDeliveryNotes = isDelivered
                              ? stripLegacyExternalDeliveryTag(order.delivery_info?.notes)
                              : '';
                            return (
                              <td key={colId} className="py-3.5 px-4">
                                <div className="space-y-1 max-w-xs">
                                  {order.items?.map((it, i) => {
                                    const itemDisplayName = settings.item_description_display_mode === 'FULL'
                                      ? (it.model?.description || it.model?.name || 'Item')
                                      : (it.model?.name || 'Item');

                                    return (
                                      <div key={i} className="text-[11px] text-slate-700 dark:text-slate-300 truncate">
                                        <span className="font-semibold text-slate-900 dark:text-white">{itemDisplayName}</span>
                                        <span className="font-mono text-slate-400 ml-1">({it.internal_identifier})</span>
                                      </div>
                                    );
                                  })}
                                  {(order.notes?.trim() || cleanDeliveryNotes) && (
                                    <div className="mt-1 px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 text-[10.5px] text-amber-900 dark:text-amber-200 flex items-start gap-1.5 leading-snug">
                                      <StickyNote className="w-3 h-3 text-amber-600 shrink-0 mt-0.5" />
                                      <div className="min-w-0 space-y-0.5">
                                        {order.notes?.trim() && (
                                          <div className="whitespace-pre-line break-words">
                                            <span className="font-bold">Obs.:</span> {order.notes.trim()}
                                          </div>
                                        )}
                                        {cleanDeliveryNotes && (
                                          <div className="whitespace-pre-line break-words text-[10px] opacity-85">
                                            <span className="font-bold">Entrega:</span> {cleanDeliveryNotes}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </td>
                            );
                          }
                          case 'opened_at':
                            return (
                              <td key={colId} className="py-3.5 px-4 text-slate-500 text-[11px] whitespace-nowrap">
                                {formatDateTime(order.opened_at)}
                              </td>
                            );
                          case 'closed_at':
                            return (
                              <td key={colId} className="py-3.5 px-4 text-[11px] whitespace-nowrap">
                                {closedAt ? (
                                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                    {formatDateTime(closedAt)}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                            );
                          case 'nfce':
                            return (
                              <td key={colId} className="py-3.5 px-4 whitespace-nowrap">
                                {order.delivery_info?.nfce_number ? (
                                  <Badge className="bg-sky-100 text-sky-800 border border-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-800 font-mono text-[10px]">
                                    #{order.delivery_info.nfce_number}
                                  </Badge>
                                ) : (
                                  <span className="text-slate-400 text-[11px]">—</span>
                                )}
                              </td>
                            );
                          case 'status':
                            return (
                              <td key={colId} className="py-3.5 px-4 whitespace-nowrap">
                                <Badge className={`${statusConfig.className} text-[10px] font-bold`}>
                                  {statusConfig.label}
                                </Badge>
                              </td>
                            );
                          case 'financial_status':
                            return (
                              <td key={colId} className="py-3.5 px-4 whitespace-nowrap">
                                <Badge className={`${finConfig.className} text-[10px]`}>
                                  {finConfig.label}
                                </Badge>
                              </td>
                            );
                          case 'total_amount':
                            return (
                              <td key={colId} className="py-3.5 px-4 text-right font-black text-slate-900 dark:text-white whitespace-nowrap">
                                {formatCurrency(order.total_amount)}
                              </td>
                            );
                          case 'attendant':
                            return (
                              <td key={colId} className="py-3.5 px-4 text-[11px] text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                {order.opened_by_name ? (
                                  <span className="font-semibold">{order.opened_by_name}</span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                            );
                          case 'technician': {
                            const techName =
                              order.assigned_technician_name ||
                              order.items?.find(it => it.assigned_technician_name)?.assigned_technician_name ||
                              '';
                            return (
                              <td key={colId} className="py-3.5 px-4 text-[11px] whitespace-nowrap">
                                {techName ? (
                                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                                    <span className="w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center text-[9px] font-bold shrink-0">
                                      {techName.charAt(0).toUpperCase()}
                                    </span>
                                    <span>{techName}</span>
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                            );
                          }
                          case 'delivered_by':
                            return (
                              <td key={colId} className="py-3.5 px-4 text-[11px] text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                {order.delivery_info?.delivered_by_name ? (
                                  <span className="font-semibold">{order.delivery_info.delivered_by_name}</span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                            );
                          case 'receiver':
                            return (
                              <td key={colId} className="py-3.5 px-4 text-[11px]">
                                {order.delivery_info?.receiver_name ? (
                                  <div className="min-w-0">
                                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                                      {order.delivery_info.receiver_name}
                                    </div>
                                    {order.delivery_info.receiver_relation && (
                                      <div className="text-[10px] text-slate-400 truncate">
                                        {order.delivery_info.receiver_relation}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                            );
                          case 'payment_methods': {
                            const ordPays = paymentsByOrderId.get(order.id) || order.payments || [];
                            const uniqueMethods = Array.from(
                              new Set(ordPays.map(p => p.payment_method).filter(Boolean))
                            );
                            return (
                              <td key={colId} className="py-3.5 px-4">
                                {uniqueMethods.length > 0 ? (
                                  <div className="flex flex-wrap gap-1">
                                    {uniqueMethods.map(m => (
                                      <Badge
                                        key={m}
                                        className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold"
                                      >
                                        {getPaymentMethodLabel(m)}
                                      </Badge>
                                    ))}
                                  </div>
                                ) : isDelivered && (Number(order.paid_amount) || 0) > 0 ? (
                                  <Badge className="bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[10px]">
                                    Outro PDV
                                  </Badge>
                                ) : (
                                  <span className="text-slate-400 text-[11px]">—</span>
                                )}
                              </td>
                            );
                          }
                          case 'paid_remaining': {
                            const paidVal = Number(order.paid_amount) || 0;
                            const remVal = Number(order.remaining_amount) || 0;
                            return (
                              <td key={colId} className="py-3.5 px-4 text-right whitespace-nowrap text-[11px]">
                                <div className="font-bold font-mono text-emerald-700 dark:text-emerald-400">
                                  {formatCurrency(paidVal)}
                                </div>
                                {remVal > 0 && (
                                  <div className="text-[10px] font-mono font-semibold text-amber-600 dark:text-amber-400">
                                    Falta: {formatCurrency(remVal)}
                                  </div>
                                )}
                              </td>
                            );
                          }
                          case 'discount_surcharge': {
                            const disc = Number(order.discount_amount) || 0;
                            const surch = Number(order.surcharge_amount) || 0;
                            return (
                              <td key={colId} className="py-3.5 px-4 text-right whitespace-nowrap text-[11px] font-mono">
                                {disc === 0 && surch === 0 ? (
                                  <span className="text-slate-400 font-sans">—</span>
                                ) : (
                                  <div className="space-y-0.5">
                                    {disc > 0 && (
                                      <div className="font-bold text-amber-600 dark:text-amber-400">
                                        -{formatCurrency(disc)}
                                      </div>
                                    )}
                                    {surch > 0 && (
                                      <div className="font-bold text-sky-600 dark:text-sky-400">
                                        +{formatCurrency(surch)}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                            );
                          }
                          case 'item_count': {
                            const count = order.items?.length || 0;
                            return (
                              <td key={colId} className="py-3.5 px-4 text-center whitespace-nowrap">
                                <Badge className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">
                                  {count}
                                </Badge>
                              </td>
                            );
                          }
                          case 'verdicts': {
                            const uniqueVerdicts = Array.from(
                              new Set(
                                (order.items || [])
                                  .map(it => (it.result_code || '').trim())
                                  .filter(Boolean)
                              )
                            );
                            return (
                              <td key={colId} className="py-3.5 px-4">
                                {uniqueVerdicts.length > 0 ? (
                                  <div className="flex flex-wrap gap-1 max-w-[200px]">
                                    {uniqueVerdicts.map(v => (
                                      <Badge
                                        key={v}
                                        className="bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-semibold"
                                      >
                                        {v}
                                      </Badge>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-slate-400 text-[11px]">—</span>
                                )}
                              </td>
                            );
                          }
                          case 'expected_at': {
                            const deadline = getExpectedDeadlineState(order.expected_at);
                            return (
                              <td key={colId} className="py-3.5 px-4 whitespace-nowrap text-[11px]">
                                {!order.expected_at ? (
                                  <span className="text-slate-400">—</span>
                                ) : !isDelivered && deadline?.status === 'overdue' ? (
                                  <Badge className="bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[10px] font-bold">
                                    {deadline.label}
                                  </Badge>
                                ) : !isDelivered && deadline?.status === 'today' ? (
                                  <Badge className="bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[10px] font-bold">
                                    {deadline.label}
                                  </Badge>
                                ) : (
                                  <span className="text-slate-600 dark:text-slate-300">
                                    {formatDateTime(order.expected_at)}
                                  </span>
                                )}
                              </td>
                            );
                          }
                          case 'cycle_time': {
                            const endMs = closedAt ? new Date(closedAt).getTime() : Date.now();
                            const elapsed = formatElapsedCompact(order.opened_at, endMs);
                            return (
                              <td key={colId} className="py-3.5 px-4 whitespace-nowrap text-[11px]">
                                {elapsed ? (
                                  <span
                                    className={
                                      closedAt
                                        ? 'font-mono font-semibold text-emerald-700 dark:text-emerald-400'
                                        : 'font-mono text-slate-500 dark:text-slate-400'
                                    }
                                    title={closedAt ? 'Tempo total até o encerramento' : 'Tempo decorrido desde a abertura'}
                                  >
                                    {elapsed}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                            );
                          }
                          case 'notes_col': {
                            const cleanDelivery = isDelivered
                              ? stripLegacyExternalDeliveryTag(order.delivery_info?.notes)
                              : '';
                            const hasAnyNote = Boolean(
                              order.notes?.trim() || order.internal_notes?.trim() || cleanDelivery
                            );
                            return (
                              <td key={colId} className="py-3.5 px-4 text-[11px] max-w-xs">
                                {!hasAnyNote ? (
                                  <span className="text-slate-400">—</span>
                                ) : (
                                  <div className="space-y-1">
                                    {order.notes?.trim() && (
                                      <div className="text-slate-700 dark:text-slate-200 break-words">
                                        <span className="font-bold">Obs.:</span> {order.notes.trim()}
                                      </div>
                                    )}
                                    {order.internal_notes?.trim() && (
                                      <div className="text-slate-500 dark:text-slate-400 break-words">
                                        <span className="font-bold">Interna:</span> {order.internal_notes.trim()}
                                      </div>
                                    )}
                                    {cleanDelivery && (
                                      <div className="text-emerald-700 dark:text-emerald-400 break-words">
                                        <span className="font-bold">Entrega:</span> {cleanDelivery}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                            );
                          }
                          case 'actions':
                            return (
                              <td key={colId} className="py-3.5 px-4 text-right whitespace-nowrap space-x-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setSelectedOrderForDetails(order)}
                                  className="text-xs h-8 rounded-xl px-2 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-500 hover:text-emerald-600"
                                  title="Visualizar / Analisar OS completa"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </Button>

                                {canEditEntry && !isDelivered && order.status !== 'CANCELADA' && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setOrderToEdit(order)}
                                    className="text-xs h-8 rounded-xl px-2 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-500 hover:text-emerald-600"
                                    title="Editar dados da OS aberta"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </Button>
                                )}

                                {!isDelivered && (
                                  <Button
                                    size="sm"
                                    onClick={() => setSelectedOrderForDelivery(order)}
                                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs h-8 rounded-xl px-2.5 shadow-sm"
                                  >
                                    <PackageCheck className="w-3.5 h-3.5 mr-1" />
                                    <span>Baixa / Entrega</span>
                                  </Button>
                                )}

                                {isDelivered && canEditDeliveredOrder && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setOrderToEditDelivered(order)}
                                    className="text-sky-600 border-sky-300 dark:border-sky-900/50 hover:bg-sky-50 dark:hover:bg-sky-950/40 text-xs h-8 rounded-xl px-2"
                                    title="Corrigir dados da OS já baixada (pagamento, NF, retirada)"
                                  >
                                    <FilePenLine className="w-3.5 h-3.5" />
                                  </Button>
                                )}

                                {isDelivered && canReopenEntry && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setOrderToReopen(order)}
                                    className="text-amber-600 border-amber-300 dark:border-amber-900/50 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-xs h-8 rounded-xl px-2"
                                    title="Reabrir Ordem"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  </Button>
                                )}

                                {settings.print_dispatch_mode === 'HUB_DIRECT' && settings.direct_print_on_button_click ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      const copies = (isDelivered ? (settings.print_delivery_copies || 1) : (settings.print_entry_copies || 2)) === 2 ? 2 : 1;
                                      void dispatchOrderPrint(order, currentCompany, settings, {
                                        docType: isDelivered ? 'delivery' : 'entry',
                                        copies: copies as 1 | 2,
                                        trigger: 'button'
                                      });
                                    }}
                                    className="text-xs h-8 rounded-xl px-2 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/50 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                                    title={isDelivered ? 'Imprimir Direto (Comprovante de Entrega)' : 'Imprimir Direto (Comanda)'}
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                  </Button>
                                ) : (
                                  <Link href={`/impressao?orderId=${order.id}&type=${isDelivered ? 'delivery' : 'entry'}&copies=${isDelivered ? (settings.print_delivery_copies || 1) : (settings.print_entry_copies || 2)}`}>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="text-xs h-8 rounded-xl px-2 text-slate-600 dark:text-slate-300 hover:text-emerald-600"
                                      title={isDelivered ? 'Imprimir Comprovante de Entrega' : 'Imprimir Comanda'}
                                    >
                                      <Printer className="w-3.5 h-3.5" />
                                    </Button>
                                  </Link>
                                )}

                                <Link href={`/acompanhar/${order.tracking_token}`} target="_blank">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="text-xs h-8 rounded-xl px-2 text-purple-600 border-purple-200 dark:border-purple-900/40"
                                    title="Rastreio Online"
                                  >
                                    <QrCode className="w-3.5 h-3.5" />
                                  </Button>
                                </Link>

                                {order.customer?.phone && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleSendWhatsAppOrder(order)}
                                    className="text-xs h-8 rounded-xl px-2 text-emerald-600 border-emerald-300 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                                    title="Enviar atualização no WhatsApp do cliente"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                  </Button>
                                )}

                                {canDeleteEntry && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setOrderToDelete(order)}
                                    className="text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-xs h-8 rounded-xl px-2"
                                    title="Excluir Ordem"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </Button>
                                )}
                              </td>
                            );
                          default:
                            return null;
                        }
                      };

                      return (
                        <tr key={order.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                          {visibleColIds.map(renderCell)}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          );
        })()}

        <PaginationBar
          currentPage={paginatedOrders.currentPage}
          totalPages={paginatedOrders.totalPages}
          totalItems={paginatedOrders.totalItems}
          startIndex={paginatedOrders.startIndex}
          endIndex={paginatedOrders.endIndex}
          pageSize={pageSize}
          pageSizeOptions={[25, 50, 100]}
          itemLabelPlural="ordens"
          onPageChange={setCurrentPage}
          onPageSizeChange={(next) => {
            setPageSize(next);
            setCurrentPage(1);
          }}
        />
      </Card>

      {/* Edit Open Order Modal */}
      <EditOrderModal
        isOpen={canEditEntry && !!orderToEdit}
        order={orderToEdit}
        onClose={() => setOrderToEdit(null)}
        onSuccess={loadData}
        tenantId={currentCompany.id}
        userName={currentUser?.full_name}
      />

      {/* Order Full Analysis Modal */}
      <OrderDetailsModal
        isOpen={!!selectedOrderForDetails}
        order={selectedOrderForDetails}
        onClose={() => setSelectedOrderForDetails(null)}
        company={currentCompany}
        settings={settings}
        canReopen={canReopenEntry}
        canEditDelivered={canEditDeliveredOrder}
        canChangeItemModel={canChangeItemModel}
        currentUserName={currentUser?.full_name || 'Operador'}
        onOrderUpdated={(updatedOrder) => {
          setSelectedOrderForDetails({ ...updatedOrder, items: [...(updatedOrder.items || [])] });
          loadData();
        }}
        onOpenDelivery={(ord) => setSelectedOrderForDelivery(ord)}
        onOpenReopen={(ord) => setOrderToReopen(ord)}
        onOpenEditDelivered={(ord) => setOrderToEditDelivered(ord)}
        onSendWhatsApp={(ord) => handleSendWhatsAppOrder(ord)}
      />

      {/* Post-Delivery Correction Modal */}
      <EditDeliveredOrderModal
        isOpen={!!orderToEditDelivered}
        order={orderToEditDelivered}
        onClose={() => setOrderToEditDelivered(null)}
        onSuccess={(updatedOrder) => {
          loadData();
          if (selectedOrderForDetails?.id === updatedOrder.id) {
            setSelectedOrderForDetails({ ...updatedOrder, items: [...(updatedOrder.items || [])] });
          }
        }}
        tenantId={currentCompany.id}
        userName={currentUser?.full_name}
        userId={currentUser?.id}
      />

      {/* Modular Delivery Checkout Modal */}
      <DeliveryCheckoutModal
        isOpen={!!selectedOrderForDelivery}
        order={selectedOrderForDelivery}
        onClose={() => setSelectedOrderForDelivery(null)}
        onSuccess={loadData}
        currentUser={currentUser}
        canAllowZeroValue={canAllowZeroValue}
        canApplyDiscount={canApplyDiscount}
        canAdjustItemServices={canAdjustItemServices}
        autoPrintOnDelivery={settings.auto_print_on_delivery}
        printDeliveryCopies={settings.print_delivery_copies}
        company={currentCompany}
      />

      {/* Modular Reopen Order Modal */}
      <ReopenOrderModal
        isOpen={!!orderToReopen}
        order={orderToReopen}
        onClose={() => setOrderToReopen(null)}
        onSuccess={loadData}
        userName={currentUser?.full_name}
        userId={currentUser?.id}
      />

      {/* Modular Delete Order Modal */}
      <DeleteOrderModal
        isOpen={!!orderToDelete}
        order={orderToDelete}
        onClose={() => setOrderToDelete(null)}
        onSuccess={loadData}
        userName={currentUser?.full_name}
      />
    </div>
  );
}

export default function EntriesPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs text-slate-500">Carregando ordens de serviço...</div>}>
      <EntriesListContent />
    </Suspense>
  );
}

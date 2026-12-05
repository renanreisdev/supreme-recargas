'use client';

import React, { useState, useEffect, useRef } from 'react';
import { 
  Wrench, 
  TrendingUp, 
  DollarSign, 
  ArrowRight, 
  PlusCircle, 
  Users, 
  Printer, 
  Calendar, 
  ChevronRight, 
  ShieldCheck, 
  Zap, 
  CreditCard, 
  Banknote, 
  PackageCheck, 
  User,
  Search,
  Layers,
  ClipboardList,
  StickyNote,
  BookmarkCheck,
  RotateCcw,
  X,
  Eye
} from 'lucide-react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { AppStore } from '@/lib/store';
import { ServiceOrderItem, ServiceOrder, WorkflowState } from '@/types';
import { formatCurrency, formatDateTime, getStatusBadgeConfig, matchesDateRange, sanitizeSingleSpaceInput } from '@/lib/utils';
import {
  computeDateRangeFromPreset,
  DashboardStatusFilter,
  SHORT_DATE_PRESET_OPTIONS,
  ShortDatePreset
} from '@/lib/screen-filters';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { OrderDetailsModal } from '@/components/entradas/OrderDetailsModal';
import { ColumnCustomizer, ColumnDefinition } from '@/components/ui/ColumnCustomizer';
import { getOrderedVisibleColumnIds, normalizeTableColumnConfig } from '@/lib/user-ui-preferences';
import { useUserUiPreferences } from '@/lib/use-user-shortcuts';

const DASHBOARD_TABLE_COLUMNS: ColumnDefinition[] = [
  { id: 'order_number', label: 'OS', locked: true },
  { id: 'identifier', label: 'Identificador' },
  { id: 'model', label: 'Modelo / Equipamento' },
  { id: 'customer', label: 'Cliente' },
  { id: 'opened_at', label: 'Abertura' },
  { id: 'technician', label: 'Técnico' },
  { id: 'status', label: 'Etapa Atual' },
  { id: 'actions', label: 'Ação', locked: true }
];

export default function DashboardPage() {
  const { currentCompany, currentUser, hasPermission } = useAuth();
  const { uiPrefs, saveUiPrefs } = useUserUiPreferences();
  const [items, setItems] = useState<ServiceOrderItem[]>([]);
  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [workflowStates, setWorkflowStates] = useState<WorkflowState[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const initialDefaults = AppStore.getEffectiveScreenFilters(currentCompany.id, currentUser?.id).dashboard;
  const initialRange = computeDateRangeFromPreset(initialDefaults.datePreset);
  const [statusFilter, setStatusFilter] = useState<string>(initialDefaults.status);
  const [datePreset, setDatePreset] = useState<ShortDatePreset | 'CUSTOM'>(initialDefaults.datePreset);
  const [startDate, setStartDate] = useState<string>(initialRange.startDate);
  const [endDate, setEndDate] = useState<string>(initialRange.endDate);
  const [hasPersonalDefault, setHasPersonalDefault] = useState<boolean>(() =>
    Boolean(AppStore.getUserScreenFilterPreferences(currentCompany.id, currentUser?.id).dashboard)
  );
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [selectedOrderForDetails, setSelectedOrderForDetails] = useState<ServiceOrder | null>(null);
  const hasManualFilterChangeRef = useRef(false);

  const handleOpenOrderDetails = (item: ServiceOrderItem) => {
    const resolved =
      AppStore.getServiceOrderById(item.service_order_id || item.order_number || '') ||
      orders.find(o => o.id === item.service_order_id || (item.order_number && o.order_number === item.order_number)) ||
      null;
    if (resolved) setSelectedOrderForDetails(resolved);
  };

  const applyDatePreset = (preset: ShortDatePreset, markManual = true) => {
    if (markManual) hasManualFilterChangeRef.current = true;
    setDatePreset(preset);
    const range = computeDateRangeFromPreset(preset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const loadData = () => {
    const allItems = AppStore.getCartridges(currentCompany.id);
    const allOrders = AppStore.getServiceOrders(currentCompany.id);
    setItems(allItems);
    setOrders(allOrders);
    setWorkflowStates(AppStore.getWorkflowStates(currentCompany.id));
    setHasPersonalDefault(Boolean(AppStore.getUserScreenFilterPreferences(currentCompany.id, currentUser?.id).dashboard));
    if (!hasManualFilterChangeRef.current) {
      const defaults = AppStore.getEffectiveScreenFilters(currentCompany.id, currentUser?.id).dashboard;
      const range = computeDateRangeFromPreset(defaults.datePreset);
      setStatusFilter(defaults.status);
      setDatePreset(defaults.datePreset);
      setStartDate(range.startDate);
      setEndDate(range.endDate);
    }
  };

  useEffect(() => {
    hasManualFilterChangeRef.current = false;
    loadData();
    const handleUpdate = () => loadData();
    window.addEventListener('supreme_store_updated', handleUpdate);
    return () => window.removeEventListener('supreme_store_updated', handleUpdate);
  }, [currentCompany.id, currentUser?.id]);

  const handleSaveDefaultFilter = () => {
    if (!currentUser?.id || datePreset === 'CUSTOM') return;
    AppStore.saveUserScreenFilterPreference(currentCompany.id, currentUser.id, 'dashboard', {
      status: (['NAO_FINALIZADOS', 'FINALIZADO', 'ENTREGUE', 'TODOS'].includes(statusFilter)
        ? statusFilter
        : 'NAO_FINALIZADOS') as DashboardStatusFilter,
      datePreset
    });
    setHasPersonalDefault(true);
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 2500);
  };

  const handleResetDefaultFilter = () => {
    if (!currentUser?.id) return;
    AppStore.clearUserScreenFilterPreference(currentCompany.id, currentUser.id, 'dashboard');
    setHasPersonalDefault(false);
    hasManualFilterChangeRef.current = false;
    const effective = AppStore.getEffectiveScreenFilters(currentCompany.id, currentUser.id).dashboard;
    const range = computeDateRangeFromPreset(effective.datePreset);
    setStatusFilter(effective.status);
    setDatePreset(effective.datePreset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  if (!currentUser) return null;

  // Stats (respecting custom Kanban stage completion / is_final configuration + active date range)
  const isItemCompleted = (status?: string) =>
    Boolean(currentCompany && AppStore.isItemStatusCompleted(currentCompany.id, status, workflowStates));
  const isItemCancelled = (status?: string) =>
    Boolean(currentCompany && AppStore.isItemStatusCancelled(currentCompany.id, status, workflowStates));
  const isItemDelivered = (status?: string) => (status || '').trim().toUpperCase() === 'ENTREGUE';

  const dateFilteredItems = items.filter(it => matchesDateRange(it.received_at || it.created_at, startDate, endDate));
  const totalItems = dateFilteredItems.length;
  const deliveredTotal = dateFilteredItems.filter(it => isItemDelivered(it.status)).length;
  const readyPickup = dateFilteredItems.filter(it => isItemCompleted(it.status) && !isItemDelivered(it.status)).length;
  const inProgress = dateFilteredItems.filter(it => !isItemCompleted(it.status) && !isItemCancelled(it.status)).length;

  const dateFilteredOrders = orders.filter(
    o => o.status !== 'CANCELADA' && matchesDateRange(o.opened_at || o.created_at, startDate, endDate)
  );
  const totalRevenue = dateFilteredOrders.reduce((acc, curr) => acc + (curr.total_amount || 0), 0);
  const paidRevenue = dateFilteredOrders.reduce((acc, curr) => acc + (curr.paid_amount || 0), 0);
  const pendingRevenue = Math.max(0, totalRevenue - paidRevenue);

  // Filtered items list
  const filteredItems = dateFilteredItems.filter(it => {
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch = !query ||
      it.internal_identifier.toLowerCase().includes(query) ||
      (it.order_number && it.order_number.toLowerCase().includes(query)) ||
      (it.customer_name && it.customer_name.toLowerCase().includes(query)) ||
      (it.model?.name && it.model.name.toLowerCase().includes(query));

    if (!matchesSearch) return false;

    if (statusFilter === 'NAO_FINALIZADOS') {
      return !isItemCompleted(it.status) && !isItemCancelled(it.status);
    }
    if (statusFilter === 'TODOS') return true;
    if (statusFilter === 'FINALIZADO') return isItemCompleted(it.status) && !isItemDelivered(it.status);
    if (statusFilter === 'ENTREGUE') return isItemDelivered(it.status);

    return it.status === statusFilter;
  });

  const filterTabs = [
    { id: 'NAO_FINALIZADOS', label: 'Na Bancada / Em Andamento', count: inProgress, color: 'text-amber-500 bg-amber-500/10 border-amber-500/30' },
    { id: 'FINALIZADO', label: 'Prontos p/ Retirada', count: readyPickup, color: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/30' },
    { id: 'ENTREGUE', label: 'Entregues ao Cliente', count: deliveredTotal, color: 'text-slate-500 bg-slate-500/10 border-slate-500/30' },
    { id: 'TODOS', label: 'Todos os Itens', count: totalItems, color: 'text-slate-500 bg-slate-500/10 border-slate-500/30' }
  ];

  return (
    <div className="space-y-6 pb-20">
      {/* Top Banner */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white dark:bg-[#0e1626] p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm text-slate-900 dark:text-white transition-colors duration-150">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white">
              Visão Geral & Painel Operacional
            </h1>
            <span className="text-[10px] bg-emerald-50 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300 px-2.5 py-0.5 rounded-full font-bold border border-emerald-200 dark:border-emerald-500/30 font-mono">
              {currentCompany.trade_name}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xl">
            Acompanhe o fluxo da bancada técnica, ordens de serviço e faturamento em tempo real.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link href="/entradas/nova">
            <Button className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs h-10 px-4 gap-2 shadow-lg shadow-emerald-600/20">
              <PlusCircle className="w-4 h-4" />
              <span>Nova Ordem de Serviço</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Na Bancada Técnica</span>
            <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600">
              <Wrench className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
            {inProgress}
          </div>
          <span className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">Itens em execução</span>
        </Card>

        <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Prontos p/ Retirada</span>
            <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600">
              <PackageCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-emerald-600 dark:text-emerald-400">
            {readyPickup}
          </div>
          <span className="text-[11px] text-emerald-600 font-semibold">Aguardando cliente</span>
        </Card>

        <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Receita Realizada</span>
            <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-blue-600 dark:text-blue-400">
            {formatCurrency(paidRevenue)}
          </div>
          <span className="text-[11px] text-slate-500">
            {datePreset === 'TODOS' ? 'Total pago / recebido' : 'Recebido no período'}
          </span>
        </Card>

        <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Saldo Pendente</span>
            <div className="p-2 rounded-xl bg-purple-50 dark:bg-purple-950/50 text-purple-600">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
            {formatCurrency(pendingRevenue)}
          </div>
          <span className="text-[11px] text-purple-600 dark:text-purple-400 font-semibold">
            {datePreset === 'TODOS' ? 'A receber na baixa' : 'Pendente no período'}
          </span>
        </Card>
      </div>

      {/* Workbench Queue Quick Filter */}
      <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
        <div className="p-4 bg-slate-50/50 dark:bg-slate-950/40 border-b border-slate-100 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-emerald-600" />
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">
              Fila Operacional da Oficina
            </h3>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder="Buscar por serial, OS ou cliente..."
              value={searchQuery}
              onChange={e => setSearchQuery(sanitizeSingleSpaceInput(e.target.value))}
              className="pl-9 pr-8 h-8 text-xs rounded-xl"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpar busca"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Filter Buttons */}
        <div className="p-3 border-b border-slate-100 dark:border-slate-800/80 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {filterTabs.map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    hasManualFilterChangeRef.current = true;
                    setStatusFilter(tab.id);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    statusFilter === tab.id
                      ? 'bg-slate-900 text-white shadow-sm dark:bg-white dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              {savedFeedback && (
                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 px-2">
                  Padrão salvo!
                </span>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSaveDefaultFilter}
                disabled={datePreset === 'CUSTOM'}
                title={datePreset === 'CUSTOM' ? 'Escolha um período predefinido (Hoje, Ontem, Últimos 7 Dias, Este Mês ou Todo o Período) para salvar como padrão' : 'Abrir sempre a Visão Geral com este filtro e período'}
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
                columns={DASHBOARD_TABLE_COLUMNS}
                config={uiPrefs.tableColumns.dashboard}
                onChange={next =>
                  saveUiPrefs({
                    tableColumns: {
                      ...uiPrefs.tableColumns,
                      dashboard: next
                    }
                  })
                }
                onReset={() =>
                  saveUiPrefs({
                    tableColumns: {
                      ...uiPrefs.tableColumns,
                      dashboard: normalizeTableColumnConfig(
                        null,
                        DASHBOARD_TABLE_COLUMNS.map(c => c.id)
                      )
                    }
                  })
                }
              />
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/70">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1 mr-1">
                <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                <span>Período:</span>
              </span>
              {SHORT_DATE_PRESET_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => applyDatePreset(opt.value)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                    datePreset === opt.value
                      ? 'bg-emerald-600 text-white shadow-sm'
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
                  className="h-7 text-[11px] rounded-lg w-32"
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
                  className="h-7 text-[11px] rounded-lg w-32"
                />
              </div>
              {(startDate || endDate) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => applyDatePreset('TODOS')}
                  className="h-7 px-2 text-[11px] font-bold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg"
                >
                  Limpar Data
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Table */}
        {(() => {
          const visibleColIds = getOrderedVisibleColumnIds(
            DASHBOARD_TABLE_COLUMNS.map(c => c.id),
            uiPrefs.tableColumns.dashboard
          );
          const colLabelMap = new Map(DASHBOARD_TABLE_COLUMNS.map(c => [c.id, c.label]));

          return (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-950/40 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    {visibleColIds.map(colId => (
                      <th
                        key={colId}
                        className={`py-3 px-4 whitespace-nowrap ${colId === 'actions' ? 'text-right' : ''}`}
                      >
                        {colLabelMap.get(colId)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50 text-xs">
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={visibleColIds.length} className="py-8 text-center text-slate-400">
                        Nenhum item na fila para o filtro selecionado.
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map(item => {
                      const statusConfig = getStatusBadgeConfig(item.status);
                      const renderCell = (colId: string) => {
                        switch (colId) {
                          case 'order_number':
                            return (
                              <td key={colId} className="py-3.5 px-4 font-mono font-bold text-emerald-600 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => handleOpenOrderDetails(item)}
                                  className="hover:underline text-left cursor-pointer"
                                  title="Analisar OS completa"
                                >
                                  {item.order_number}
                                </button>
                              </td>
                            );
                          case 'identifier':
                            return (
                              <td key={colId} className="py-3.5 px-4 font-mono font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                {item.internal_identifier}
                              </td>
                            );
                          case 'model':
                            return (
                              <td key={colId} className="py-3.5 px-4">
                                <div className="font-semibold text-slate-900 dark:text-white">{item.model?.name}</div>
                                {item.order_notes?.trim() && (
                                  <div
                                    title={item.order_notes.trim()}
                                    className="text-[10.5px] text-amber-700 dark:text-amber-300 flex items-center gap-1 mt-0.5 max-w-xs truncate"
                                  >
                                    <StickyNote className="w-3 h-3 shrink-0" />
                                    <span className="truncate">Obs.: {item.order_notes.trim()}</span>
                                  </div>
                                )}
                              </td>
                            );
                          case 'customer':
                            return (
                              <td key={colId} className="py-3.5 px-4 text-slate-600 dark:text-slate-400">
                                {item.customer_name}
                              </td>
                            );
                          case 'opened_at':
                            return (
                              <td key={colId} className="py-3.5 px-4 text-slate-500 text-[11px] whitespace-nowrap">
                                {formatDateTime(item.received_at || item.created_at)}
                              </td>
                            );
                          case 'technician':
                            return (
                              <td key={colId} className="py-3.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {item.assigned_technician_name || <span className="text-slate-400">—</span>}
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
                          case 'actions':
                            return (
                              <td key={colId} className="py-3.5 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleOpenOrderDetails(item)}
                                    className="h-7 text-xs rounded-lg px-2 gap-1"
                                    title="Analisar OS completa"
                                  >
                                    <Eye className="w-3 h-3" />
                                    <span>Analisar</span>
                                  </Button>
                                  <Link href="/bancada">
                                    <Button size="sm" variant="outline" className="h-7 text-xs rounded-lg px-2">
                                      Ver na Bancada <ChevronRight className="w-3 h-3 ml-1" />
                                    </Button>
                                  </Link>
                                </div>
                              </td>
                            );
                          default:
                            return null;
                        }
                      };

                      return (
                        <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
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
      </Card>

      <OrderDetailsModal
        isOpen={!!selectedOrderForDetails}
        order={selectedOrderForDetails}
        onClose={() => setSelectedOrderForDetails(null)}
        company={currentCompany}
        settings={AppStore.getSettings(currentCompany.id)}
      />
    </div>
  );
}

'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  BarChart3, 
  FileSpreadsheet, 
  FileText, 
  Printer, 
  Filter, 
  DollarSign, 
  TrendingUp, 
  Users, 
  Wrench, 
  Clock, 
  CheckCircle, 
  PackageCheck, 
  Calendar, 
  Search, 
  RotateCcw,
  Tag,
  BookmarkCheck,
  Eye,
  Download,
  X
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { AppStore } from '@/lib/store';
import { ServiceOrderItem, ServiceOrder, Customer, Payment } from '@/types';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  getPaymentMethodLabel,
  getPaymentStatusBadge,
  getResultBadgeConfig,
  getStatusBadgeConfig,
  matchesDateRange,
  sanitizeSingleSpaceInput
} from '@/lib/utils';
import {
  computeDateRangeFromPreset,
  REPORTS_DATE_PRESET_OPTIONS,
  ReportsDatePreset,
  ReportsOperationalStatusFilter,
  ReportsPaymentStatusFilter
} from '@/lib/screen-filters';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { OrderDetailsModal } from '@/components/entradas/OrderDetailsModal';
import { CustomerCombobox } from '@/components/CustomerCombobox';
import { PaginationBar } from '@/components/ui/pagination-bar';
import { paginateItems } from '@/lib/pagination';
import { buildReportsCsv } from '@/lib/reports-export';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';

type DatePreset = ReportsDatePreset | 'CUSTOM';

export default function ReportsPage() {
  const { currentCompany, currentUser } = useAuth();
  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [items, setItems] = useState<ServiceOrderItem[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [activeTab, setActiveTab] = useState<'FINANCIAL' | 'TECHNICAL'>('FINANCIAL');

  const initialEffective = AppStore.getEffectiveScreenFilters(currentCompany.id, currentUser?.id).relatorios;
  const initialRange = computeDateRangeFromPreset(initialEffective.datePreset);

  // Date Filters
  const [datePreset, setDatePreset] = useState<DatePreset>(initialEffective.datePreset);
  const [startDate, setStartDate] = useState<string>(initialRange.startDate);
  const [endDate, setEndDate] = useState<string>(initialRange.endDate);

  // Search & Filter
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [selectedPaymentStatus, setSelectedPaymentStatus] = useState<string>(initialEffective.paymentStatus);
  const [selectedOperationalStatus, setSelectedOperationalStatus] = useState<string>(initialEffective.operationalStatus);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [hasPersonalDefault, setHasPersonalDefault] = useState<boolean>(() =>
    Boolean(AppStore.getUserScreenFilterPreferences(currentCompany.id, currentUser?.id).relatorios)
  );
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [selectedOrderForDetails, setSelectedOrderForDetails] = useState<ServiceOrder | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const hasManualFilterChangeRef = useRef(false);

  const loadData = () => {
    setOrders(AppStore.getServiceOrders(currentCompany.id));
    setPayments(AppStore.getPayments(currentCompany.id));
    setItems(AppStore.getCartridges(currentCompany.id));
    setCustomers(AppStore.getCustomers(currentCompany.id));
    setHasPersonalDefault(Boolean(AppStore.getUserScreenFilterPreferences(currentCompany.id, currentUser?.id).relatorios));
    if (!hasManualFilterChangeRef.current) {
      const effective = AppStore.getEffectiveScreenFilters(currentCompany.id, currentUser?.id).relatorios;
      const range = computeDateRangeFromPreset(effective.datePreset);
      setDatePreset(effective.datePreset);
      setStartDate(range.startDate);
      setEndDate(range.endDate);
      setSelectedOperationalStatus(effective.operationalStatus);
      setSelectedPaymentStatus(effective.paymentStatus);
    }
  };

  useEffect(() => {
    hasManualFilterChangeRef.current = false;
    loadData();
    const handleUpdate = () => loadData();
    window.addEventListener('supreme_store_updated', handleUpdate);
    return () => window.removeEventListener('supreme_store_updated', handleUpdate);
  }, [currentCompany.id, currentUser?.id]);

  const applyPreset = (preset: DatePreset) => {
    hasManualFilterChangeRef.current = true;
    setDatePreset(preset);
    const range = computeDateRangeFromPreset(preset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const handleSaveDefaultFilter = () => {
    if (!currentUser?.id || datePreset === 'CUSTOM') return;
    AppStore.saveUserScreenFilterPreference(currentCompany.id, currentUser.id, 'relatorios', {
      datePreset,
      operationalStatus: selectedOperationalStatus as ReportsOperationalStatusFilter,
      paymentStatus: selectedPaymentStatus as ReportsPaymentStatusFilter
    });
    setHasPersonalDefault(true);
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 2500);
  };

  const handleResetDefaultFilter = () => {
    if (!currentUser?.id) return;
    AppStore.clearUserScreenFilterPreference(currentCompany.id, currentUser.id, 'relatorios');
    setHasPersonalDefault(false);
    hasManualFilterChangeRef.current = false;
    const effective = AppStore.getEffectiveScreenFilters(currentCompany.id, currentUser.id).relatorios;
    const range = computeDateRangeFromPreset(effective.datePreset);
    setDatePreset(effective.datePreset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
    setSelectedOperationalStatus(effective.operationalStatus);
    setSelectedPaymentStatus(effective.paymentStatus);
  };

  // Filtered Orders
  const filteredOrders = useMemo(() => {
    return orders.filter(o => {
      if (!matchesDateRange(o.opened_at || o.created_at, startDate, endDate)) return false;
      if (selectedCustomerId && o.customer_id !== selectedCustomerId) return false;
      if (selectedPaymentStatus && o.financial_status !== selectedPaymentStatus) return false;
      if (selectedOperationalStatus === 'NAO_ENTREGUES') {
        if (o.status === 'ENTREGUE' || o.status === 'CANCELADA') return false;
      } else if (selectedOperationalStatus && o.status !== selectedOperationalStatus) {
        return false;
      }

      if (searchTerm.trim()) {
        const term = searchTerm.trim().toLowerCase();
        const matches =
          o.order_number.toLowerCase().includes(term) ||
          (o.customer?.name && o.customer.name.toLowerCase().includes(term)) ||
          (o.customer?.phone && o.customer.phone.includes(searchTerm.trim())) ||
          Boolean(
            o.items?.some(
              it =>
                (it.internal_identifier && it.internal_identifier.toLowerCase().includes(term)) ||
                (it.model?.name && it.model.name.toLowerCase().includes(term))
            )
          );
        if (!matches) return false;
      }

      return true;
    });
  }, [orders, startDate, endDate, selectedCustomerId, selectedPaymentStatus, selectedOperationalStatus, searchTerm]);

  const paginatedOrders = useMemo(() => {
    return paginateItems(filteredOrders, currentPage, pageSize);
  }, [filteredOrders, currentPage, pageSize]);

  useEffect(() => {
    setCurrentPage(1);
  }, [startDate, endDate, selectedCustomerId, selectedPaymentStatus, selectedOperationalStatus, searchTerm]);

  const handleExportCsv = () => {
    const csv = buildReportsCsv(filteredOrders);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `relatorio-os-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Financial Metrics
  const totalRevenue = filteredOrders.reduce((sum, o) => sum + (o.total_amount || 0), 0);
  const totalPaid = filteredOrders.reduce((sum, o) => sum + (o.paid_amount || 0), 0);
  const totalRemaining = Math.max(0, totalRevenue - totalPaid);
  const totalDiscounts = filteredOrders.reduce((sum, o) => sum + (o.discount_amount || 0), 0);
  const averageTicket = filteredOrders.length > 0 ? totalRevenue / filteredOrders.length : 0;

  // Consolidated Breakdown by Payment Method (including External PDV payments)
  const paymentBreakdown = useMemo(() => {
    const filteredOrderIds = new Set(filteredOrders.map(o => o.id));
    const map = new Map<string, { method: string; label: string; amount: number; count: number }>();
    const paidSumByOrder = new Map<string, number>();

    for (const p of payments) {
      if (!filteredOrderIds.has(p.service_order_id)) continue;
      const amt = Number(p.amount) || 0;
      if (amt <= 0) continue;
      paidSumByOrder.set(p.service_order_id, (paidSumByOrder.get(p.service_order_id) || 0) + amt);
      const key = p.payment_method || 'OUTRO';
      const existing = map.get(key) || {
        method: key,
        label: getPaymentMethodLabel(p.payment_method),
        amount: 0,
        count: 0
      };
      existing.amount += amt;
      existing.count += 1;
      map.set(key, existing);
    }

    for (const o of filteredOrders) {
      const recordedPay = paidSumByOrder.get(o.id) || 0;
      const externalDelta = (Number(o.paid_amount) || 0) - recordedPay;
      if (externalDelta > 0.009) {
        const key = 'EXTERNO';
        const existing = map.get(key) || {
          method: key,
          label: 'Recebimento Externo / Outro PDV',
          amount: 0,
          count: 0
        };
        existing.amount += externalDelta;
        existing.count += 1;
        map.set(key, existing);
      }
    }

    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  }, [filteredOrders, payments]);

  return (
    <div className="space-y-6 pb-20 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-blue-600 text-white shadow-md shadow-blue-600/20">
              <BarChart3 className="w-5 h-5" />
            </span>
            Relatórios Financeiros & Indicadores
          </h1>
          <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Análise consolidada de faturamento, tickets médios e produtividade da oficina.
          </p>
        </div>

        <div className="flex items-center gap-2 no-print">
          <Button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredOrders.length === 0}
            variant="outline"
            size="sm"
            className="text-xs h-9 gap-1.5 rounded-xl border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
          >
            <Download className="w-4 h-4" />
            <span>Exportar CSV</span>
          </Button>

          <Button
            onClick={() => window.print()}
            variant="outline"
            size="sm"
            className="text-xs h-9 gap-1.5 rounded-xl"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir Relatório</span>
          </Button>
        </div>
      </div>

      {/* Filter Card */}
      <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 shadow-sm bg-white dark:bg-slate-900 p-4 space-y-3 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {REPORTS_DATE_PRESET_OPTIONS.map(opt => (
              <button
                key={opt.value}
                type="button"
                onClick={() => applyPreset(opt.value)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  datePreset === opt.value
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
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
              title={datePreset === 'CUSTOM' ? 'Selecione um período predefinido para salvar como padrão' : 'Abrir sempre os Relatórios com este período e status'}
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
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="sm:col-span-2 lg:col-span-2">
            <span className="text-[11px] text-slate-500 block mb-1 font-medium">Buscar OS, Cliente, Serial ou Modelo:</span>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                placeholder="Digite nº da OS, cliente ou serial..."
                value={searchTerm}
                onChange={e => setSearchTerm(sanitizeSingleSpaceInput(e.target.value))}
                className="pl-9 pr-8 h-10 text-xs rounded-xl"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  aria-label="Limpar busca"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="sm:col-span-2 lg:col-span-2">
            <span className="text-[11px] text-slate-500 block mb-1 font-medium">Filtrar por Cliente:</span>
            <CustomerCombobox
              customers={customers}
              selectedCustomerId={selectedCustomerId}
              onSelect={setSelectedCustomerId}
              placeholder="Todos os clientes..."
            />
          </div>

          <div>
            <span className="text-[11px] text-slate-500 block mb-1 font-medium">Status Operacional:</span>
            <Select
              value={selectedOperationalStatus}
              onChange={e => {
                hasManualFilterChangeRef.current = true;
                setSelectedOperationalStatus(e.target.value);
              }}
              className="h-10 text-xs rounded-xl"
            >
              <option value="">Todos os Status</option>
              <option value="NAO_ENTREGUES">Em Aberto (Não Entregues)</option>
              <option value="ABERTA">Aberta</option>
              <option value="EM_ANDAMENTO">Em Andamento</option>
              <option value="AGUARDANDO_APROVACAO">Aguardando Aprovação</option>
              <option value="PRONTA">Pronta p/ Entrega</option>
              <option value="ENTREGUE">Entregue</option>
              <option value="CANCELADA">Cancelada</option>
            </Select>
          </div>

          <div>
            <span className="text-[11px] text-slate-500 block mb-1 font-medium">Status de Pagamento:</span>
            <Select
              value={selectedPaymentStatus}
              onChange={e => {
                hasManualFilterChangeRef.current = true;
                setSelectedPaymentStatus(e.target.value);
              }}
              className="h-10 text-xs rounded-xl"
            >
              <option value="">Todos os Status</option>
              <option value="PAGO">Pago</option>
              <option value="PAGO_PARCIAL">Pago Parcial</option>
              <option value="PENDENTE">Pendente</option>
              <option value="ISENTO">Isento</option>
            </Select>
          </div>

          <div>
            <span className="text-[11px] text-slate-500 block mb-1 font-medium">Data Início:</span>
            <Input
              type="date"
              value={startDate}
              onChange={e => {
                hasManualFilterChangeRef.current = true;
                setStartDate(e.target.value);
                setDatePreset('CUSTOM');
              }}
              className="h-10 text-xs rounded-xl"
            />
          </div>

          <div>
            <span className="text-[11px] text-slate-500 block mb-1 font-medium">Data Fim:</span>
            <Input
              type="date"
              value={endDate}
              onChange={e => {
                hasManualFilterChangeRef.current = true;
                setEndDate(e.target.value);
                setDatePreset('CUSTOM');
              }}
              className="h-10 text-xs rounded-xl"
            />
          </div>
        </div>
      </Card>

      {/* Financial KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm">
          <span className="text-xs font-bold text-slate-500 block">Total Faturado</span>
          <div className="text-xl font-black text-slate-900 dark:text-white mt-1">
            {formatCurrency(totalRevenue)}
          </div>
          <span className="text-[10px] text-slate-400 font-semibold">{filteredOrders.length} ordens emitidas</span>
        </Card>

        <Card className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm">
          <span className="text-xs font-bold text-slate-500 block">Total Recebido (Caixa)</span>
          <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
            {formatCurrency(totalPaid)}
          </div>
          <span className="text-[10px] text-emerald-600 font-semibold">Valores quitados</span>
        </Card>

        <Card className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm">
          <span className="text-xs font-bold text-slate-500 block">Saldo Pendente</span>
          <div className="text-xl font-black text-amber-600 dark:text-amber-400 mt-1">
            {formatCurrency(totalRemaining)}
          </div>
          <span className="text-[10px] text-amber-600 font-semibold">A receber na retirada</span>
        </Card>

        <Card className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm">
          <span className="text-xs font-bold text-slate-500 block">Ticket Médio por OS</span>
          <div className="text-xl font-black text-blue-600 dark:text-blue-400 mt-1">
            {formatCurrency(averageTicket)}
          </div>
          <span className="text-[10px] text-slate-400 font-semibold">Descontos: {formatCurrency(totalDiscounts)}</span>
        </Card>
      </div>

      {/* Consolidated Breakdown by Payment Method */}
      {paymentBreakdown.length > 0 && (
        <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <DollarSign className="w-4 h-4 text-emerald-600" />
                <span>Resumo por Forma de Pagamento (Período Filtrado)</span>
              </h3>
              <p className="text-[11px] text-slate-500">
                Consolidado dos valores recebidos no setor para conferência com o fechamento ou com seu PDV principal.
              </p>
            </div>
            <Badge className="bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold">
              Total Recebido: {formatCurrency(totalPaid)}
            </Badge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            {paymentBreakdown.map(entry => {
              const pct = totalPaid > 0 ? (entry.amount / totalPaid) * 100 : 0;
              return (
                <div
                  key={entry.method}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 truncate">
                      {entry.label}
                    </span>
                    <span className="text-[10px] font-bold text-emerald-600 shrink-0">
                      {pct.toFixed(0)}%
                    </span>
                  </div>
                  <div className="text-base font-black text-slate-900 dark:text-white">
                    {formatCurrency(entry.amount)}
                  </div>
                  <div className="text-[10px] text-slate-400 font-medium">
                    {entry.count} lançamento(s)
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Orders Table (Desktop) & Cards (Mobile) */}
      <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 shadow-sm bg-white dark:bg-slate-900 overflow-hidden">
        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800/70">
          {filteredOrders.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              Nenhum registro encontrado no período selecionado.
            </div>
          ) : (
            paginatedOrders.pageItems.map(order => {
              const rem = Math.max(0, order.total_amount - (order.paid_amount || 0));
              const opStatus = getStatusBadgeConfig(order.status);
              const finStatus = getPaymentStatusBadge(order.financial_status);
              return (
                <div key={order.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setSelectedOrderForDetails(order)}
                        className="font-mono font-bold text-emerald-600 hover:underline text-left"
                      >
                        #{order.order_number}
                      </button>
                      <div className="font-bold text-slate-900 dark:text-white truncate">{order.customer?.name}</div>
                      <div className="text-[11px] text-slate-400">{formatDate(order.opened_at)} • {order.items?.length || 0} item(ns)</div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setSelectedOrderForDetails(order)}
                      className="h-8 text-xs rounded-xl px-2.5 gap-1 shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Analisar</span>
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge className={`${opStatus.className} text-[10px]`}>{opStatus.label}</Badge>
                    <Badge className={`${finStatus.className} text-[10px]`}>{finStatus.label}</Badge>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] bg-slate-50 dark:bg-slate-950/50 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="text-slate-400 block">Total</span>
                      <span className="font-bold text-slate-900 dark:text-white">{formatCurrency(order.total_amount)}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Pago</span>
                      <span className="font-bold text-emerald-600">{formatCurrency(order.paid_amount || 0)}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Saldo</span>
                      <span className="font-bold text-amber-600">{formatCurrency(rem)}</span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-950/40 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                <th className="py-3 px-4">OS</th>
                <th className="py-3 px-4">Data</th>
                <th className="py-3 px-4">Cliente</th>
                <th className="py-3 px-4">Itens</th>
                <th className="py-3 px-4">Status Operacional</th>
                <th className="py-3 px-4">Financeiro</th>
                <th className="py-3 px-4 text-right">Valor Total</th>
                <th className="py-3 px-4 text-right">Pago</th>
                <th className="py-3 px-4 text-right">Saldo</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50 text-xs">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-400">
                    Nenhum registro encontrado no período selecionado.
                  </td>
                </tr>
              ) : (
                paginatedOrders.pageItems.map(order => {
                  const rem = Math.max(0, order.total_amount - (order.paid_amount || 0));
                  const opStatus = getStatusBadgeConfig(order.status);
                  return (
                    <tr key={order.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3.5 px-4 font-mono font-bold text-emerald-600">
                        <button
                          type="button"
                          onClick={() => setSelectedOrderForDetails(order)}
                          className="hover:underline text-left cursor-pointer"
                          title="Analisar OS completa"
                        >
                          {order.order_number}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">
                        {formatDate(order.opened_at)}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{order.customer?.name}</div>
                        {order.notes?.trim() && (
                          <div
                            title={order.notes.trim()}
                            className="text-[10.5px] text-amber-700 dark:text-amber-300 max-w-xs truncate mt-0.5"
                          >
                            Obs.: {order.notes.trim()}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400">
                        {order.items?.length || 0} item(ns)
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge className={`${opStatus.className} text-[10px]`}>
                          {opStatus.label}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge className={`${getPaymentStatusBadge(order.financial_status).className} text-[10px]`}>
                          {getPaymentStatusBadge(order.financial_status).label}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4 text-right font-bold text-slate-900 dark:text-white">
                        {formatCurrency(order.total_amount)}
                      </td>
                      <td className="py-3.5 px-4 text-right text-emerald-600 font-bold">
                        {formatCurrency(order.paid_amount || 0)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-bold text-amber-600">
                        {formatCurrency(rem)}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setSelectedOrderForDetails(order)}
                          className="h-7 text-xs rounded-lg px-2 gap-1"
                          title="Analisar OS completa"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Analisar</span>
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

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

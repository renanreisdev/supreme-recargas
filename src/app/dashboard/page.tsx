'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Wrench,
  TrendingUp,
  DollarSign,
  PlusCircle,
  Calendar,
  PackageCheck,
  BookmarkCheck,
  RotateCcw,
  ClipboardCheck,
  ClipboardList,
  Clock,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Users,
  Lock,
  Copy,
  SlidersHorizontal,
  X
} from 'lucide-react';
import { useAuth, resolveDefaultHomeRoute } from '@/lib/auth-context';
import { AppStore } from '@/lib/store';
import { useUserUiPreferences } from '@/lib/use-user-shortcuts';
import {
  DASHBOARD_WIDGET_DEFINITIONS,
  DashboardWidgetId
} from '@/lib/user-ui-preferences';
import {
  ServiceOrderItem,
  ServiceOrder,
  WorkflowState,
  KanbanColumnColor,
  Payment,
  CashRegisterSession,
  Customer,
  ItemCategory
} from '@/types';
import { formatCurrency } from '@/lib/utils';
import {
  computeDateRangeFromPreset,
  SHORT_DATE_PRESET_OPTIONS,
  ShortDatePreset
} from '@/lib/screen-filters';
import {
  buildDashboardWhatsAppSummary,
  canUserViewDashboardFinancials,
  computeDashboardMetrics
} from '@/lib/dashboard-metrics';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { OrderDetailsModal } from '@/components/entradas/OrderDetailsModal';
import {
  DeltaBadge,
  ExecutiveDashboardSection
} from '@/components/dashboard/ExecutiveDashboardSection';
import { toast } from '@/lib/toast';

const STAGE_BAR_COLORS: Record<KanbanColumnColor, string> = {
  slate: 'bg-slate-500',
  amber: 'bg-amber-500',
  purple: 'bg-purple-500',
  blue: 'bg-blue-500',
  emerald: 'bg-emerald-500',
  rose: 'bg-rose-500',
  teal: 'bg-teal-500',
  indigo: 'bg-indigo-500'
};

export default function DashboardPage() {
  const router = useRouter();
  const { currentCompany, currentUser, hasPermission } = useAuth();
  const { uiPrefs, saveUiPrefs } = useUserUiPreferences();
  const [items, setItems] = useState<ServiceOrderItem[]>([]);
  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [workflowStates, setWorkflowStates] = useState<WorkflowState[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [cashRegisters, setCashRegisters] = useState<CashRegisterSession[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [categories, setCategories] = useState<ItemCategory[]>([]);
  const [settings, setSettings] = useState(() => AppStore.getSettings(currentCompany.id));
  const [showWidgetConfigModal, setShowWidgetConfigModal] = useState(false);
  const [goalDraft, setGoalDraft] = useState<string>('');

  const initialDefaults = AppStore.getEffectiveScreenFilters(currentCompany.id, currentUser?.id).dashboard;
  const initialRange = computeDateRangeFromPreset(initialDefaults.datePreset);
  const [datePreset, setDatePreset] = useState<ShortDatePreset | 'CUSTOM'>(initialDefaults.datePreset);
  const [startDate, setStartDate] = useState<string>(initialRange.startDate);
  const [endDate, setEndDate] = useState<string>(initialRange.endDate);
  const [hasPersonalDefault, setHasPersonalDefault] = useState<boolean>(() =>
    Boolean(AppStore.getUserScreenFilterPreferences(currentCompany.id, currentUser?.id).dashboard)
  );
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [selectedOrderForDetails, setSelectedOrderForDetails] = useState<ServiceOrder | null>(null);
  const hasManualFilterChangeRef = useRef(false);

  const canViewFinancials = canUserViewDashboardFinancials(currentUser, hasPermission);

  const loadData = () => {
    setItems(AppStore.getCartridges(currentCompany.id));
    setOrders(AppStore.getServiceOrders(currentCompany.id));
    setWorkflowStates(AppStore.getWorkflowStates(currentCompany.id));
    setSettings(AppStore.getSettings(currentCompany.id));
    if (canViewFinancials) {
      setPayments(AppStore.getPayments(currentCompany.id));
      setCashRegisters(AppStore.getCashRegisterHistory(currentCompany.id));
      setCustomers(AppStore.getCustomers(currentCompany.id));
      setCategories(AppStore.getCategories(currentCompany.id));
    }
    setHasPersonalDefault(
      Boolean(AppStore.getUserScreenFilterPreferences(currentCompany.id, currentUser?.id).dashboard)
    );
    if (!hasManualFilterChangeRef.current) {
      const defaults = AppStore.getEffectiveScreenFilters(currentCompany.id, currentUser?.id).dashboard;
      const range = computeDateRangeFromPreset(defaults.datePreset);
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

  const applyDatePreset = (preset: ShortDatePreset) => {
    hasManualFilterChangeRef.current = true;
    setDatePreset(preset);
    const range = computeDateRangeFromPreset(preset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const handleSaveDefaultFilter = () => {
    if (!currentUser?.id || datePreset === 'CUSTOM') return;
    const currentDefault = AppStore.getEffectiveScreenFilters(currentCompany.id, currentUser.id).dashboard;
    AppStore.saveUserScreenFilterPreference(currentCompany.id, currentUser.id, 'dashboard', {
      status: currentDefault.status,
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
    setDatePreset(effective.datePreset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const canViewDashboard = hasPermission('view_dashboard');
  const fallbackRoute = resolveDefaultHomeRoute(currentUser, hasPermission);

  useEffect(() => {
    if (currentUser && !canViewDashboard && fallbackRoute !== '/dashboard') {
      router.replace(fallbackRoute);
    }
  }, [currentUser, canViewDashboard, fallbackRoute, router]);

  const metrics = useMemo(() => {
    return computeDashboardMetrics({
      orders,
      items,
      workflowStates,
      pickupConfig: settings.pickup_reminder_config,
      startDate,
      endDate,
      isItemCompleted: (status) =>
        Boolean(currentCompany && AppStore.isItemStatusCompleted(currentCompany.id, status, workflowStates)),
      isItemCancelled: (status) =>
        Boolean(currentCompany && AppStore.isItemStatusCancelled(currentCompany.id, status, workflowStates)),
      ...(canViewFinancials
        ? {
            payments,
            cashRegisters,
            customers,
            categories,
            monthlyRevenueGoal: uiPrefs.dashboardWidgets?.monthlyRevenueGoal,
            externalPaymentMode: settings.external_payment_mode,
            cashRegisterPolicy: settings.cash_register_policy
          }
        : {})
    });
  }, [
    orders,
    items,
    workflowStates,
    settings.pickup_reminder_config,
    settings.external_payment_mode,
    settings.cash_register_policy,
    startDate,
    endDate,
    currentCompany,
    canViewFinancials,
    payments,
    cashRegisters,
    customers,
    categories,
    uiPrefs.dashboardWidgets?.monthlyRevenueGoal
  ]);

  if (!currentUser) return null;

  if (!canViewDashboard) {
    return (
      <div className="max-w-xl mx-auto mt-12 p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-sm text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
          Acesso ao Dashboard Desabilitado
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          Seu perfil de acesso está configurado para ir diretamente às telas operacionais sem visualizar a Visão Geral.
        </p>
        {fallbackRoute !== '/dashboard' && (
          <Link href={fallbackRoute}>
            <Button className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl">
              Ir para Minha Tela Inicial
            </Button>
          </Link>
        )}
      </div>
    );
  }

  const canCreateEntry = hasPermission('create_entry');
  const canViewEntries = hasPermission('view_entries') || hasPermission('orders_view');
  const canWorkbench = hasPermission('technical_workbench');
  const canPickup = hasPermission('register_delivery') || hasPermission('view_pickup_reminders');
  const canOperateCash = hasPermission('cash_register_operate');

  const hiddenExecutiveWidgets = new Set<DashboardWidgetId>(
    uiPrefs.dashboardWidgets?.hidden || []
  );

  const resolveCurrentPeriodLabel = () => {
    if (datePreset !== 'CUSTOM') {
      const opt = SHORT_DATE_PRESET_OPTIONS.find(o => o.value === datePreset);
      if (opt) return opt.label;
    }
    if (startDate && endDate) return `${startDate} a ${endDate}`;
    return 'Período Personalizado';
  };

  const handleCopyDailySummary = async () => {
    const text = buildDashboardWhatsAppSummary({
      companyName: currentCompany.trade_name,
      periodLabel: resolveCurrentPeriodLabel(),
      metrics
    });
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Resumo do dia copiado! Cole no WhatsApp para compartilhar.');
    } catch {
      toast.error('Não foi possível acessar a área de transferência do navegador.');
    }
  };

  const handleToggleExecutiveWidget = (widgetId: DashboardWidgetId) => {
    const nextHidden = new Set(uiPrefs.dashboardWidgets?.hidden || []);
    if (nextHidden.has(widgetId)) {
      nextHidden.delete(widgetId);
    } else {
      nextHidden.add(widgetId);
    }
    saveUiPrefs({
      dashboardWidgets: {
        ...uiPrefs.dashboardWidgets,
        hidden: Array.from(nextHidden)
      }
    });
  };

  const handleSaveMonthlyGoal = (goal: number) => {
    saveUiPrefs({
      dashboardWidgets: {
        hidden: uiPrefs.dashboardWidgets?.hidden || [],
        monthlyRevenueGoal: goal > 0 ? goal : undefined
      }
    });
    toast.success(goal > 0 ? `Meta mensal salva: ${formatCurrency(goal)}` : 'Meta mensal removida.');
  };

  const handleOpenOrderByIdOrNumber = (orderId?: string, orderNumber?: string) => {
    const resolved =
      AppStore.getServiceOrderById(orderId || orderNumber || '') ||
      orders.find((o) => o.id === orderId || (orderNumber && o.order_number === orderNumber)) ||
      null;
    if (resolved) setSelectedOrderForDetails(resolved);
  };

  const entriesOpenedHref =
    datePreset !== 'CUSTOM'
      ? `/entradas?dateField=OPENED_AT&datePreset=${datePreset}`
      : '/entradas?dateField=OPENED_AT';
  const entriesClosedHref =
    datePreset !== 'CUSTOM'
      ? `/entradas?dateField=CLOSED_AT&datePreset=${datePreset}`
      : '/entradas?dateField=CLOSED_AT';

  const maxDailyCount = Math.max(
    1,
    ...metrics.dailyTrend.flatMap((d) => [d.openedCount, d.closedCount])
  );
  const weeklyOpenedTotal = metrics.dailyTrend.reduce((acc, d) => acc + d.openedCount, 0);
  const weeklyClosedTotal = metrics.dailyTrend.reduce((acc, d) => acc + d.closedCount, 0);

  return (
    <div className="space-y-6 pb-20">
      {/* Top Executive Header + Quick Operational Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white dark:bg-[#0e1626] p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm text-slate-900 dark:text-white transition-colors duration-150">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white">
              Visão Geral & Radar da Oficina
            </h1>
            <span className="text-[10px] bg-emerald-50 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300 px-2.5 py-0.5 rounded-full font-bold border border-emerald-200 dark:border-emerald-500/30 font-mono">
              {currentCompany.trade_name}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
            Resumo executivo em tempo real: ritmo de entradas e entregas, gargalos da bancada e alertas de retirada.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canViewFinancials && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={handleCopyDailySummary}
                className="font-bold rounded-xl text-xs h-10 px-3.5 gap-1.5 border-slate-200 dark:border-slate-700"
                title="Copiar resumo formatado para enviar no WhatsApp"
              >
                <Copy className="w-4 h-4 text-blue-600" />
                <span>Copiar Resumo</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setGoalDraft(
                    uiPrefs.dashboardWidgets?.monthlyRevenueGoal
                      ? String(uiPrefs.dashboardWidgets.monthlyRevenueGoal)
                      : ''
                  );
                  setShowWidgetConfigModal(true);
                }}
                className="font-bold rounded-xl text-xs h-10 px-3.5 gap-1.5 border-slate-200 dark:border-slate-700"
                title="Escolher quais blocos executivos exibir no Dashboard"
              >
                <SlidersHorizontal className="w-4 h-4 text-purple-600" />
                <span>Personalizar Painel</span>
              </Button>
            </>
          )}
          {canViewEntries && (
            <Link href="/entradas?dateField=CLOSED_AT&datePreset=HOJE">
              <Button
                variant="outline"
                className="font-bold rounded-xl text-xs h-10 px-3.5 gap-1.5 border-slate-200 dark:border-slate-700"
              >
                <ClipboardCheck className="w-4 h-4 text-emerald-600" />
                <span>Conferir Encerradas Hoje</span>
              </Button>
            </Link>
          )}
          {canWorkbench && (
            <Link href="/bancada">
              <Button
                variant="outline"
                className="font-bold rounded-xl text-xs h-10 px-3.5 gap-1.5 border-slate-200 dark:border-slate-700"
              >
                <Wrench className="w-4 h-4 text-amber-500" />
                <span>Ir para Bancada</span>
              </Button>
            </Link>
          )}
          {canCreateEntry && (
            <Link href="/entradas/nova">
              <Button className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs h-10 px-4 gap-2 shadow-lg shadow-emerald-600/20">
                <PlusCircle className="w-4 h-4" />
                <span>Nova OS</span>
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* Period Selector Bar */}
      <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-3 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1 mr-1">
              <Calendar className="w-3.5 h-3.5 text-emerald-600" />
              <span>Período dos Indicadores:</span>
            </span>
            {SHORT_DATE_PRESET_OPTIONS.map((opt) => (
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
                onChange={(e) => {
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
                onChange={(e) => {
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
                Limpar
              </Button>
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
              title={
                datePreset === 'CUSTOM'
                  ? 'Escolha um período predefinido para salvar como padrão'
                  : 'Abrir sempre o Dashboard com este período'
              }
              className="h-7 px-2.5 text-[11px] font-bold rounded-lg gap-1 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
            >
              <BookmarkCheck className="w-3.5 h-3.5" />
              <span>Salvar padrão</span>
            </Button>
            {hasPersonalDefault && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleResetDefaultFilter}
                className="h-7 px-2 text-[11px] font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-lg gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Padrão empresa</span>
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* KPI Grid (Operational + Permission-Gated Financial Cards) */}
      <div
        className={`grid grid-cols-2 gap-4 ${
          canViewFinancials ? 'md:grid-cols-3 xl:grid-cols-6' : 'md:grid-cols-4'
        }`}
      >
        <Link href={canViewEntries ? entriesOpenedHref : '/dashboard'} className="block group">
          <Card className="h-full rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-4 transition-all group-hover:border-sky-400 dark:group-hover:border-sky-700">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-500">OS Abertas</span>
              <div className="p-2 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-600">
                <ClipboardList className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 flex items-baseline gap-2 flex-wrap">
              <span className="text-2xl font-black text-slate-900 dark:text-white">
                {metrics.openedInPeriod}
              </span>
              {canViewFinancials && (
                <DeltaBadge
                  delta={metrics.executive.openedDelta}
                  comparisonLabel={metrics.executive.comparisonLabel}
                />
              )}
            </div>
            <span className="text-[11px] text-sky-600 dark:text-sky-400 font-semibold flex items-center gap-1">
              <span>Entraram no período</span>
              {canViewEntries && <ArrowUpRight className="w-3 h-3 opacity-70" />}
            </span>
          </Card>
        </Link>

        <Link href={canViewEntries ? entriesClosedHref : '/dashboard'} className="block group">
          <Card className="h-full rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-4 transition-all group-hover:border-emerald-400 dark:group-hover:border-emerald-700">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-500">OS Encerradas</span>
              <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600">
                <ClipboardCheck className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 flex items-baseline gap-2 flex-wrap">
              <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                {metrics.closedInPeriod}
              </span>
              {canViewFinancials && (
                <DeltaBadge
                  delta={metrics.executive.closedDelta}
                  comparisonLabel={metrics.executive.comparisonLabel}
                />
              )}
            </div>
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
              <span>Entregues no período</span>
              {canViewEntries && <ArrowUpRight className="w-3 h-3 opacity-70" />}
            </span>
          </Card>
        </Link>

        <Link href={canWorkbench ? '/bancada' : '/dashboard'} className="block group">
          <Card className="h-full rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-4 transition-all group-hover:border-amber-400 dark:group-hover:border-amber-700">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-500">Na Bancada Agora</span>
              <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600">
                <Wrench className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
              {metrics.activeWorkbenchCount}
            </div>
            <span className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold flex items-center gap-1">
              <span>Itens ativos hoje</span>
              {canWorkbench && <ArrowUpRight className="w-3 h-3 opacity-70" />}
            </span>
          </Card>
        </Link>

        <Link href={canPickup ? '/retiradas' : '/entradas?status=READY'} className="block group">
          <Card className="h-full rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-4 transition-all group-hover:border-purple-400 dark:group-hover:border-purple-700">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-500">Prontas p/ Retirada</span>
              <div className="p-2 rounded-xl bg-purple-50 dark:bg-purple-950/50 text-purple-600">
                <PackageCheck className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
              {metrics.readyForPickupCount}
            </div>
            <span
              className={`text-[11px] font-semibold flex items-center gap-1 ${
                metrics.overduePickupCount > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-purple-600 dark:text-purple-400'
              }`}
            >
              <span>
                {metrics.overduePickupCount > 0
                  ? `${metrics.overduePickupCount} aguardando há dias`
                  : 'Aguardando cliente'}
              </span>
              <ArrowUpRight className="w-3 h-3 opacity-70" />
            </span>
          </Card>
        </Link>

        {canViewFinancials && (
          <>
            <Card className="h-full rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500">Faturado (Encerr.)</span>
                <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600">
                  <DollarSign className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-2 flex items-baseline gap-2 flex-wrap">
                <span className="text-xl sm:text-2xl font-black text-blue-600 dark:text-blue-400 truncate">
                  {formatCurrency(metrics.revenueClosedInPeriod)}
                </span>
                <DeltaBadge
                  delta={metrics.executive.revenueDelta}
                  comparisonLabel={metrics.executive.comparisonLabel}
                />
              </div>
              <span className="text-[11px] text-slate-500 truncate block">
                Recebido: {formatCurrency(metrics.paidClosedInPeriod)}
              </span>
            </Card>

            <Card className="h-full rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500">A Receber (Geral)</span>
                <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-black text-slate-900 dark:text-white truncate">
                {formatCurrency(metrics.totalPendingReceivable)}
              </div>
              <span className="text-[11px] text-slate-500 block">
                Saldo em aberto nas OS
              </span>
            </Card>
          </>
        )}
      </div>

      {/* Analytics Row: 7-Day Rhythm + Kanban Bottlenecks & Technician Load */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 7-Day Opened vs Closed Chart */}
        <Card className="lg:col-span-7 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-5 flex flex-col justify-between space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-emerald-600" />
                <span>Ritmo dos Últimos 7 Dias</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Comparativo diário entre OS abertas ({weeklyOpenedTotal}) e OS encerradas ({weeklyClosedTotal}).
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-bold">
              <span className="inline-flex items-center gap-1.5 text-sky-600 dark:text-sky-400">
                <span className="w-2.5 h-2.5 rounded-sm bg-sky-500" />
                Abertas
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                Encerradas
              </span>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-2 pt-2 items-end h-44 border-b border-slate-100 dark:border-slate-800 pb-3">
            {metrics.dailyTrend.map((day) => {
              const openedPct = Math.round((day.openedCount / maxDailyCount) * 100);
              const closedPct = Math.round((day.closedCount / maxDailyCount) * 100);
              return (
                <div key={day.ymd} className="flex flex-col items-center justify-end h-full gap-1.5">
                  <div className="w-full flex items-end justify-center gap-1 flex-1 min-h-0">
                    <div className="flex flex-col items-center justify-end h-full w-3.5 sm:w-4">
                      {day.openedCount > 0 && (
                        <span className="text-[9px] font-bold text-sky-600 dark:text-sky-400 mb-0.5">
                          {day.openedCount}
                        </span>
                      )}
                      <div
                        className="w-full rounded-t-md bg-sky-500/85 transition-all duration-300"
                        style={{ height: day.openedCount > 0 ? `${Math.max(10, openedPct)}%` : '3px', opacity: day.openedCount > 0 ? 1 : 0.25 }}
                        title={`${day.label}: ${day.openedCount} abertas`}
                      />
                    </div>
                    <div className="flex flex-col items-center justify-end h-full w-3.5 sm:w-4">
                      {day.closedCount > 0 && (
                        <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400 mb-0.5">
                          {day.closedCount}
                        </span>
                      )}
                      <div
                        className="w-full rounded-t-md bg-emerald-500 transition-all duration-300"
                        style={{ height: day.closedCount > 0 ? `${Math.max(10, closedPct)}%` : '3px', opacity: day.closedCount > 0 ? 1 : 0.25 }}
                        title={`${day.label}: ${day.closedCount} encerradas`}
                      />
                    </div>
                  </div>
                  <div className="text-center leading-tight">
                    <span className="block text-[10px] font-bold text-slate-700 dark:text-slate-300">
                      {day.weekdayLabel}
                    </span>
                    <span className="block text-[9px] font-mono text-slate-400">
                      {day.label}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        {/* Kanban Stage Distribution + Technician Load */}
        <Card className="lg:col-span-5 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Wrench className="w-4 h-4 text-amber-500" />
                <span>Fila Atual por Etapa</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Onde os {metrics.activeWorkbenchCount} item(ns) ativo(s) estão concentrados agora.
              </p>
            </div>
            {canWorkbench && (
              <Link
                href="/bancada"
                className="text-[11px] font-bold text-emerald-600 hover:underline flex items-center gap-0.5"
              >
                Abrir Kanban
                <ArrowUpRight className="w-3 h-3" />
              </Link>
            )}
          </div>

          <div className="space-y-2.5">
            {metrics.stageDistribution.length === 0 ? (
              <p className="text-xs text-slate-400 py-3">Nenhuma etapa ativa configurada.</p>
            ) : (
              metrics.stageDistribution.map((st) => {
                const barBlock = (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                        {st.name}
                      </span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {st.count} ({st.percent}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${STAGE_BAR_COLORS[st.color] || 'bg-slate-500'}`}
                        style={{ width: `${st.count > 0 ? Math.max(6, st.percent) : 0}%` }}
                      />
                    </div>
                  </div>
                );

                return canViewFinancials && canWorkbench && st.code !== 'OUTRAS' ? (
                  <Link
                    key={st.code}
                    href={`/bancada?stage=${encodeURIComponent(st.code)}`}
                    className="block rounded-lg p-1 -m-1 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                    title={`Filtrar etapa "${st.name}" na Bancada`}
                  >
                    {barBlock}
                  </Link>
                ) : (
                  <div key={st.code}>{barBlock}</div>
                );
              })
            )}
          </div>

          {metrics.technicianLoad.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-slate-400" />
                <span>Carga na Bancada por Técnico</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {metrics.technicianLoad.map((tech) => {
                  const chip = (
                    <span
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-700 transition-colors"
                    >
                      <span className="truncate max-w-[140px]">{tech.name}</span>
                      <Badge className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-0 text-[10px] font-black px-1.5 py-0">
                        {tech.count}
                      </Badge>
                    </span>
                  );

                  if (canViewFinancials && canWorkbench) {
                    const techParam = tech.technicianId
                      ? tech.technicianId
                      : tech.name === 'Sem técnico atribuído'
                        ? 'UNASSIGNED'
                        : tech.name;
                    return (
                      <Link
                        key={tech.technicianId || tech.name}
                        href={`/bancada?tech=${encodeURIComponent(techParam)}`}
                        title={`Ver fila de ${tech.name} na Bancada`}
                      >
                        {chip}
                      </Link>
                    );
                  }

                  return <React.Fragment key={tech.technicianId || tech.name}>{chip}</React.Fragment>;
                })}
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Attention Radar Row: Top 5 Workbench Bottlenecks + Top 5 Waiting Pickup */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Oldest Items on Workbench */}
        <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/50 dark:bg-slate-950/40">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-500" />
              <div>
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                  Mais Tempo na Bancada (Top 5)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Itens em aberto com maior tempo desde a entrada.
                </p>
              </div>
            </div>
            {canWorkbench && (
              <Link
                href="/bancada"
                className="text-[11px] font-bold text-emerald-600 hover:underline shrink-0"
              >
                Ver bancada
              </Link>
            )}
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {metrics.oldestWorkbenchItems.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Nenhum item em aberto na bancada no momento.
              </div>
            ) : (
              metrics.oldestWorkbenchItems.map(({ item, daysWaiting, stageLabel }) => (
                <div
                  key={item.id}
                  className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() =>
                          handleOpenOrderByIdOrNumber(item.service_order_id, item.order_number)
                        }
                        className="font-mono font-bold text-xs text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        {item.order_number || 'OS'}
                      </button>
                      <span className="font-mono text-[11px] text-slate-500">
                        ({item.internal_identifier})
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {stageLabel}
                      </Badge>
                    </div>
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {item.model?.name || 'Item'} — {item.customer_name || 'Cliente'}
                    </div>
                    {item.assigned_technician_name && (
                      <div className="text-[10px] text-slate-400">
                        Técnico: {item.assigned_technician_name}
                      </div>
                    )}
                  </div>

                  <Badge
                    className={`shrink-0 text-[10px] font-extrabold ${
                      daysWaiting >= 5
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                        : daysWaiting >= 2
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-800'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {daysWaiting === 0 ? 'Hoje' : `${daysWaiting} dia(s)`}
                  </Badge>
                </div>
              ))
            )}
          </div>
        </Card>

        {/* Oldest Orders Waiting Pickup */}
        <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/50 dark:bg-slate-950/40">
            <div className="flex items-center gap-2">
              <AlertTriangle
                className={`w-4 h-4 ${
                  metrics.overduePickupCount > 0 ? 'text-rose-500' : 'text-purple-500'
                }`}
              />
              <div>
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                  Aguardando Retirada Há Mais Tempo (Top 5)
                </h3>
                <p className="text-[11px] text-slate-500">
                  OS prontas esperando o cliente buscar na loja.
                </p>
              </div>
            </div>
            {canPickup && (
              <Link
                href="/retiradas"
                className="text-[11px] font-bold text-purple-600 dark:text-purple-400 hover:underline shrink-0"
              >
                Abrir retiradas
              </Link>
            )}
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {metrics.topPendingPickups.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Nenhuma OS pronta aguardando retirada no momento.
              </div>
            ) : (
              metrics.topPendingPickups.map(({ order, evaluation }) => (
                <div
                  key={order.id}
                  className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => handleOpenOrderByIdOrNumber(order.id, order.order_number)}
                        className="font-mono font-bold text-xs text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        {order.order_number}
                      </button>
                      <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {order.customer?.name || 'Cliente'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {(order.items || []).length} item(ns)
                      {canViewFinancials ? ` • ${formatCurrency(order.total_amount)}` : ''}
                      {order.customer?.phone ? ` • ${order.customer.phone}` : ''}
                    </div>
                  </div>

                  <Badge
                    className={`shrink-0 text-[10px] font-extrabold ${
                      evaluation.stage === 'CRITICAL'
                        ? 'bg-rose-600 text-white'
                        : evaluation.stage === 'ALERT'
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {evaluation.daysReady === 0
                      ? 'Pronta hoje'
                      : `${evaluation.daysReady}d pronta`}
                  </Badge>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* Executive & Financial Analytics Section (Strictly gated to view_financial_reports / Admin) */}
      {canViewFinancials && (
        <ExecutiveDashboardSection
          metrics={metrics}
          hiddenWidgets={hiddenExecutiveWidgets}
          datePreset={datePreset}
          canViewEntries={canViewEntries}
          canWorkbench={canWorkbench}
          canOperateCash={canOperateCash}
          onOpenOrder={handleOpenOrderByIdOrNumber}
          onSaveMonthlyGoal={handleSaveMonthlyGoal}
        />
      )}

      {/* Executive Panel Customization Modal (Only when canViewFinancials) */}
      {canViewFinancials && showWidgetConfigModal && (
        <div
          onClick={() => setShowWidgetConfigModal(false)}
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-4 max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Personalizar Blocos do Dashboard
                </h3>
                <p className="text-[11px] text-slate-500">
                  Escolha quais análises executivas exibir no seu painel.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setShowWidgetConfigModal(false)}
                className="h-8 w-8 p-0 text-slate-400"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="space-y-2.5 overflow-y-auto pr-1">
              {DASHBOARD_WIDGET_DEFINITIONS.map((w) => {
                const isVisible = !hiddenExecutiveWidgets.has(w.id);
                return (
                  <label
                    key={w.id}
                    className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800/60"
                  >
                    <input
                      type="checkbox"
                      checked={isVisible}
                      onChange={() => handleToggleExecutiveWidget(w.id)}
                      className="mt-0.5 w-4 h-4 text-emerald-600 rounded"
                    />
                    <div>
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                        {w.label}
                      </span>
                      <p className="text-[10px] text-slate-500">{w.description}</p>
                    </div>
                  </label>
                );
              })}

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                  Meta de Faturamento Mensal (R$)
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={0}
                    step="100"
                    placeholder="Ex: 20000"
                    value={goalDraft}
                    onChange={(e) => setGoalDraft(e.target.value)}
                    className="h-8 text-xs rounded-lg"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      const num = Number(String(goalDraft).replace(',', '.'));
                      if (Number.isFinite(num) && num >= 0) {
                        handleSaveMonthlyGoal(num);
                      }
                    }}
                    className="h-8 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg"
                  >
                    Salvar Meta
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  saveUiPrefs({
                    dashboardWidgets: {
                      hidden: [],
                      monthlyRevenueGoal: uiPrefs.dashboardWidgets?.monthlyRevenueGoal
                    }
                  })
                }
                className="text-xs text-slate-500"
              >
                Exibir todos os blocos
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => setShowWidgetConfigModal(false)}
                className="bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold rounded-xl"
              >
                Concluir
              </Button>
            </div>
          </div>
        </div>
      )}

      <OrderDetailsModal
        isOpen={!!selectedOrderForDetails}
        order={selectedOrderForDetails}
        onClose={() => setSelectedOrderForDetails(null)}
        company={currentCompany}
        settings={settings}
      />
    </div>
  );
}

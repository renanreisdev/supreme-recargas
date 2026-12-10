'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Award,
  CheckCircle2,
  CreditCard,
  DollarSign,
  Gauge,
  Percent,
  RotateCcw,
  ShieldCheck,
  Target,
  Timer,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  Wrench
} from 'lucide-react';
import {
  DashboardMetrics,
  MetricDelta,
  formatDurationCompact
} from '@/lib/dashboard-metrics';
import { DashboardWidgetId } from '@/lib/user-ui-preferences';
import { ShortDatePreset } from '@/lib/screen-filters';
import { formatCurrency } from '@/lib/utils';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface ExecutiveDashboardSectionProps {
  metrics: DashboardMetrics;
  hiddenWidgets: Set<DashboardWidgetId>;
  datePreset: ShortDatePreset | 'CUSTOM';
  canViewEntries: boolean;
  canWorkbench: boolean;
  canOperateCash: boolean;
  onOpenOrder: (orderId?: string, orderNumber?: string) => void;
  onSaveMonthlyGoal: (goal: number) => void;
}

export function DeltaBadge({
  delta,
  comparisonLabel
}: {
  delta: MetricDelta | null;
  comparisonLabel?: string | null;
}) {
  if (!delta) return null;
  if (delta.percent === null) {
    return delta.current > 0 ? (
      <span
        className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
        title={comparisonLabel || undefined}
      >
        <TrendingUp className="w-2.5 h-2.5" />
        <span>Novo</span>
      </span>
    ) : null;
  }

  const isUp = delta.percent > 0;
  const isDown = delta.percent < 0;
  const colorClass = isUp
    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
    : isDown
      ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';

  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-md ${colorClass}`}
      title={comparisonLabel || 'Comparativo com período anterior equivalente'}
    >
      {isUp ? (
        <TrendingUp className="w-2.5 h-2.5" />
      ) : isDown ? (
        <TrendingDown className="w-2.5 h-2.5" />
      ) : null}
      <span>{isUp ? `+${delta.percent}%` : `${delta.percent}%`}</span>
    </span>
  );
}

const PAYMENT_BAR_COLORS: Record<string, string> = {
  PIX: 'bg-emerald-500',
  CARTAO_CREDITO: 'bg-indigo-500',
  CARTAO_DEBITO: 'bg-sky-500',
  CREDITO: 'bg-indigo-500',
  DEBITO: 'bg-sky-500',
  DINHEIRO: 'bg-amber-500',
  A_PRAZO: 'bg-rose-500',
  TRANSFERENCIA: 'bg-teal-500',
  BOLETO: 'bg-purple-500',
  ISENTO: 'bg-slate-400',
  OUTROS: 'bg-slate-500'
};

export function ExecutiveDashboardSection({
  metrics,
  hiddenWidgets,
  datePreset,
  canViewEntries,
  canWorkbench,
  canOperateCash,
  onOpenOrder,
  onSaveMonthlyGoal
}: ExecutiveDashboardSectionProps) {
  const ex = metrics.executive;
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalInput, setGoalInput] = useState(
    ex.monthlyGoal.monthlyGoal > 0 ? String(ex.monthlyGoal.monthlyGoal) : ''
  );

  useEffect(() => {
    if (!editingGoal) {
      setGoalInput(ex.monthlyGoal.monthlyGoal > 0 ? String(ex.monthlyGoal.monthlyGoal) : '');
    }
  }, [ex.monthlyGoal.monthlyGoal, editingGoal]);

  const handleConfirmGoal = (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(String(goalInput).replace(',', '.'));
    if (Number.isFinite(numeric) && numeric >= 0) {
      onSaveMonthlyGoal(numeric);
    }
    setEditingGoal(false);
  };

  const presetSuffix = datePreset !== 'CUSTOM' ? `&datePreset=${datePreset}` : '';

  return (
    <div className="space-y-5">
      {/* 1. Financial Extras: Ticket Médio, Descontos Concedidos & Meta Mensal */}
      {!hiddenWidgets.has('kpi_financial_extras') && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Ticket Médio */}
          <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-500">Ticket Médio (Encerr.)</span>
              <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600">
                <DollarSign className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-2xl font-black text-slate-900 dark:text-white">
                {formatCurrency(ex.averageTicket)}
              </span>
              <DeltaBadge delta={ex.avgTicketDelta} comparisonLabel={ex.comparisonLabel} />
            </div>
            <p className="text-[11px] text-slate-500">
              {metrics.closedInPeriod > 0
                ? `Média em ${metrics.closedInPeriod} OS encerrada(s)${ex.comparisonLabel ? ` (${ex.comparisonLabel})` : ''}`
                : 'Nenhuma OS encerrada no período'}
            </p>
          </Card>

          {/* Descontos Concedidos */}
          <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-500">Descontos Concedidos</span>
              <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600">
                <Percent className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-2xl font-black text-amber-600 dark:text-amber-400">
                {formatCurrency(ex.totalDiscountInPeriod)}
              </span>
              <Badge className="bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border-0 text-[10px] font-bold">
                {ex.discountPercentOfGross}% do bruto
              </Badge>
            </div>
            <p className="text-[11px] text-slate-500">
              {ex.discountedOrdersCount > 0
                ? `${ex.discountedOrdersCount} OS encerrada(s) com desconto`
                : 'Nenhum desconto aplicado nas entregas do período'}
            </p>
          </Card>

          {/* Meta Mensal & Projeção */}
          <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-500 flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-emerald-600" />
                <span>Meta do Mês & Projeção</span>
              </span>
              <button
                type="button"
                onClick={() => setEditingGoal((v) => !v)}
                className="text-[11px] font-bold text-emerald-600 hover:underline cursor-pointer"
              >
                {editingGoal
                  ? 'Cancelar'
                  : ex.monthlyGoal.monthlyGoal > 0
                    ? 'Alterar meta'
                    : 'Definir meta'}
              </button>
            </div>

            {editingGoal ? (
              <form onSubmit={handleConfirmGoal} className="flex items-center gap-2 pt-1">
                <Input
                  type="number"
                  min={0}
                  step="100"
                  placeholder="Ex: 15000"
                  value={goalInput}
                  onChange={(e) => setGoalInput(e.target.value)}
                  className="h-8 text-xs rounded-lg"
                />
                <Button
                  type="submit"
                  size="sm"
                  className="h-8 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg"
                >
                  Salvar
                </Button>
              </form>
            ) : ex.monthlyGoal.monthlyGoal > 0 ? (
              <>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-lg font-black text-slate-900 dark:text-white">
                    {formatCurrency(ex.monthlyGoal.currentMonthRevenue)}
                  </span>
                  <span className="text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {ex.monthlyGoal.progressPercent}% de {formatCurrency(ex.monthlyGoal.monthlyGoal)}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      ex.monthlyGoal.onTrack ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(4, ex.monthlyGoal.progressPercent))}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500">
                  Projeção ({ex.monthlyGoal.dayOfMonth}/{ex.monthlyGoal.daysInMonth}d):{' '}
                  <strong className={ex.monthlyGoal.onTrack ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                    {formatCurrency(ex.monthlyGoal.projectedMonthRevenue)}
                  </strong>
                </p>
              </>
            ) : (
              <div className="space-y-1">
                <div className="text-lg font-black text-slate-900 dark:text-white">
                  {formatCurrency(ex.monthlyGoal.currentMonthRevenue)}
                </div>
                <p className="text-[11px] text-slate-500">
                  No ritmo de {ex.monthlyGoal.dayOfMonth}/{ex.monthlyGoal.daysInMonth}d, projeção do mês:{' '}
                  <strong>{formatCurrency(ex.monthlyGoal.projectedMonthRevenue)}</strong>
                </p>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* 2. Formas de Pagamento & Status do Caixa */}
      {!hiddenWidgets.has('payment_and_cash') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Quebra por Forma de Pagamento */}
          <Card className="lg:col-span-7 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-blue-600" />
                  <span>Recebimentos por Forma de Pagamento</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Clique em uma forma de pagamento para conferir as OS correspondentes.
                </p>
              </div>
              {canViewEntries && (
                <Link
                  href={`/entradas?dateField=CLOSED_AT${presetSuffix}`}
                  className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-0.5 shrink-0"
                >
                  <span>Conferir OS</span>
                  <ArrowUpRight className="w-3 h-3" />
                </Link>
              )}
            </div>

            {ex.paymentMethodBreakdown.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                Nenhum pagamento registrado para o período selecionado.
              </p>
            ) : (
              <div className="space-y-3">
                {ex.paymentMethodBreakdown.map((pm) => {
                  const drillHref = `/entradas?dateField=CLOSED_AT${presetSuffix}&paymentMethod=${encodeURIComponent(pm.method)}`;
                  const barColor = PAYMENT_BAR_COLORS[pm.method] || 'bg-slate-500';
                  const rowBody = (
                    <div className="space-y-1 p-1.5 -mx-1.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                          <span>{pm.label}</span>
                          <span className="text-[10px] font-normal text-slate-400">
                            ({pm.count} {pm.count === 1 ? 'lançamento' : 'lançamentos'})
                          </span>
                        </span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {formatCurrency(pm.total)} ({pm.percent}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                          style={{ width: `${Math.max(4, pm.percent)}%` }}
                        />
                      </div>
                    </div>
                  );

                  return canViewEntries ? (
                    <Link key={pm.method} href={drillHref} className="block">
                      {rowBody}
                    </Link>
                  ) : (
                    <div key={pm.method}>{rowBody}</div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Status do Caixa Hoje */}
          <Card className="lg:col-span-5 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-5 flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-600" />
                  <span>Status do Caixa</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Situação em tempo real do movimento financeiro.
                </p>
              </div>
              {ex.cashRegisterStatus.enabled && canOperateCash && (
                <Link
                  href="/caixa"
                  className="text-[11px] font-bold text-emerald-600 hover:underline flex items-center gap-0.5 shrink-0"
                >
                  <span>Abrir Caixa</span>
                  <ArrowUpRight className="w-3 h-3" />
                </Link>
              )}
            </div>

            {ex.cashRegisterStatus.externalPaymentMode ? (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <Badge className="bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 text-[10px] font-bold">
                  Modo PDV Externo
                </Badge>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  O fechamento financeiro ocorre em PDV externo. Os recebimentos anotados nas baixas continuam consolidados ao lado e em Relatórios.
                </p>
              </div>
            ) : !ex.cashRegisterStatus.enabled ? (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                Controle de caixa interno desabilitado nas configurações da empresa.
              </div>
            ) : ex.cashRegisterStatus.primaryOpen ? (
              <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 space-y-2.5">
                <div className="flex items-center justify-between">
                  <Badge className="bg-emerald-600 text-white text-[10px] font-bold">
                    Caixa Aberto ({ex.cashRegisterStatus.openCount})
                  </Badge>
                  <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                    há {ex.cashRegisterStatus.primaryOpen.hoursOpen}h
                  </span>
                </div>
                <div className="text-2xl font-black text-emerald-700 dark:text-emerald-300">
                  {formatCurrency(ex.cashRegisterStatus.primaryOpen.currentBalance)}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between">
                  <span>Operador: <strong>{ex.cashRegisterStatus.primaryOpen.openedByName}</strong></span>
                  <span>{ex.cashRegisterStatus.primaryOpen.movementsCount} mov.</span>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 space-y-2">
                <Badge className="bg-amber-500 text-slate-950 text-[10px] font-bold">
                  Nenhum Caixa Aberto
                </Badge>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Não há sessão de caixa aberta no momento.
                </p>
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100 dark:border-slate-800">
              <span>Saldo a receber nas OS abertas:</span>
              <strong className="text-rose-600 dark:text-rose-400 font-mono">
                {formatCurrency(metrics.totalPendingReceivable)}
              </strong>
            </div>
          </Card>
        </div>
      )}

      {/* 3. SLA de Prazo, Tempo Médio (Lead Time) & Qualidade/Pareceres */}
      {!hiddenWidgets.has('sla_and_lead_time') && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* SLA & Prazos */}
          <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <AlertTriangle
                  className={`w-4 h-4 ${
                    ex.slaAlerts.overdueCount > 0 ? 'text-rose-500' : 'text-amber-500'
                  }`}
                />
                <span>SLA & Prazos Prometidos</span>
              </h3>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/60">
                <div className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-300">
                  Prazo Estourado
                </div>
                <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-0.5">
                  {ex.slaAlerts.overdueCount}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60">
                <div className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">
                  Vence Hoje
                </div>
                <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-0.5">
                  {ex.slaAlerts.dueTodayCount}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              {ex.slaAlerts.overdueOrders.length === 0 && ex.slaAlerts.dueTodayOrders.length === 0 ? (
                <p className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1.5 pt-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Todas as OS com prazo previsto estão em dia.</span>
                </p>
              ) : (
                [...ex.slaAlerts.overdueOrders.slice(0, 3), ...ex.slaAlerts.dueTodayOrders.slice(0, 2)].map(
                  (entry) => (
                    <div
                      key={entry.order.id}
                      className="flex items-center justify-between gap-2 text-xs p-2 rounded-lg bg-slate-50 dark:bg-slate-800/50"
                    >
                      <div className="min-w-0 truncate">
                        <button
                          type="button"
                          onClick={() => onOpenOrder(entry.order.id, entry.order.order_number)}
                          className="font-mono font-bold text-emerald-600 dark:text-emerald-400 hover:underline mr-1.5 cursor-pointer"
                        >
                          {entry.order.order_number}
                        </button>
                        <span className="text-slate-700 dark:text-slate-200 truncate">
                          {entry.order.customer?.name || 'Cliente'}
                        </span>
                      </div>
                      <Badge
                        className={`shrink-0 text-[10px] font-bold ${
                          entry.dueToday
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-rose-600 text-white'
                        }`}
                      >
                        {entry.dueToday ? 'Hoje' : `-${entry.overdueDays}d`}
                      </Badge>
                    </div>
                  )
                )
              )}
            </div>
          </Card>

          {/* Tempo Médio (Lead Time) */}
          <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Timer className="w-4 h-4 text-sky-500" />
              <span>Tempo Médio (Lead Time)</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Velocidade da bancada e tempo que o cliente leva para retirar no período.
            </p>

            <div className="space-y-2.5">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200">Bancada (Entrada → Pronto)</div>
                  <div className="text-[10px] text-slate-400">{ex.leadTime.benchSampleCount} item(ns) concluído(s)</div>
                </div>
                <span className="text-lg font-black font-mono text-sky-600 dark:text-sky-400">
                  {formatDurationCompact(ex.leadTime.avgBenchHours)}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200">Retirada (Pronto → Entregue)</div>
                  <div className="text-[10px] text-slate-400">{ex.leadTime.pickupSampleCount} OS medida(s)</div>
                </div>
                <span className="text-lg font-black font-mono text-purple-600 dark:text-purple-400">
                  {formatDurationCompact(ex.leadTime.avgPickupHours)}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200">Ciclo Total (Abertura → Entrega)</div>
                  <div className="text-[10px] text-slate-400">{ex.leadTime.totalSampleCount} OS entregue(s)</div>
                </div>
                <span className="text-lg font-black font-mono text-emerald-600 dark:text-emerald-400">
                  {formatDurationCompact(ex.leadTime.avgTotalHours)}
                </span>
              </div>
            </div>
          </Card>

          {/* Taxa de Aproveitamento / Pareceres */}
          <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Gauge className="w-4 h-4 text-emerald-600" />
              <span>Aproveitamento & Pareceres</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Proporção entre itens concluídos com sucesso vs. condenados / isentos.
            </p>

            {ex.verdictSummary.totalEvaluated === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                Nenhum item concluído no período para medir pareceres.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-emerald-600 dark:text-emerald-400">
                    OK / Recuperados: {ex.verdictSummary.successCount} ({ex.verdictSummary.successRatePercent}%)
                  </span>
                  <span className="text-rose-600 dark:text-rose-400">
                    Perda: {ex.verdictSummary.condemnedCount} ({ex.verdictSummary.condemnedRatePercent}%)
                  </span>
                </div>

                <div className="h-3 rounded-full bg-rose-200 dark:bg-rose-950 overflow-hidden flex">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${ex.verdictSummary.successRatePercent}%` }}
                  />
                </div>

                {ex.verdictSummary.topCondemnedReasons.length > 0 && (
                  <div className="space-y-1 pt-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Principais motivos de não-aproveitamento
                    </div>
                    {ex.verdictSummary.topCondemnedReasons.map((r) => (
                      <div key={r.reason} className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-700 dark:text-slate-300 truncate">{r.reason}</span>
                        <Badge variant="outline" className="text-[10px] font-mono">
                          {r.count}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* 4. Produtividade dos Técnicos (Concluídos × Fila) */}
      {!hiddenWidgets.has('tech_productivity') && (
        <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Wrench className="w-4 h-4 text-amber-500" />
                <span>Produtividade da Equipe Técnica</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Comparativo entre itens concluídos no período, receita produzida e fila ativa na bancada.
              </p>
            </div>
            {canWorkbench && (
              <Link
                href="/bancada"
                className="text-[11px] font-bold text-emerald-600 hover:underline flex items-center gap-0.5 shrink-0"
              >
                <span>Ver Bancada</span>
                <ArrowUpRight className="w-3 h-3" />
              </Link>
            )}
          </div>

          {ex.technicianProductivity.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              Sem movimentação técnica registrada no período.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50/70 dark:bg-slate-950/50 border-b border-slate-100 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                    <th className="py-2.5 px-4">Técnico</th>
                    <th className="py-2.5 px-4 text-center">Concluídos no Período</th>
                    <th className="py-2.5 px-4 text-center">Na Fila Agora</th>
                    <th className="py-2.5 px-4 text-right">Valor Produzido</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {ex.technicianProductivity.map((tech) => {
                    const techHref = tech.technicianId
                      ? `/bancada?tech=${encodeURIComponent(tech.technicianId)}`
                      : tech.name === 'Sem técnico atribuído'
                        ? '/bancada?tech=UNASSIGNED'
                        : `/bancada?tech=${encodeURIComponent(tech.name)}`;
                    return (
                      <tr key={tech.technicianId || tech.name} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 font-bold text-slate-800 dark:text-slate-200">
                          {canWorkbench ? (
                            <Link href={techHref} className="hover:text-emerald-600 hover:underline inline-flex items-center gap-1">
                              <span>{tech.name}</span>
                              <ArrowUpRight className="w-3 h-3 opacity-60" />
                            </Link>
                          ) : (
                            tech.name
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <Badge className="bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 text-[11px] font-black">
                            {tech.completedInPeriod}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <Badge className="bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 text-[11px] font-black">
                            {tech.activeCount}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-900 dark:text-white">
                          {formatCurrency(tech.revenueInPeriod)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* 5. Comercial: Clientes Novos vs Recorrentes + Top 5 Modelos + Top 5 Serviços */}
      {!hiddenWidgets.has('commercial_intelligence') && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Clientes Novos vs Recorrentes */}
          <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-blue-600" />
              <span>Clientes Novos vs. Recorrentes</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {ex.customerRetention.totalActiveCustomers} cliente(s) único(s) abriram OS no período.
            </p>

            {ex.customerRetention.totalActiveCustomers === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                Sem atendimentos no período.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-900/50">
                    <div className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-300">Novos</div>
                    <div className="text-xl font-black text-sky-600 dark:text-sky-400">
                      {ex.customerRetention.newCustomersCount}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/50">
                    <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">Recorrentes</div>
                    <div className="text-xl font-black text-emerald-600 dark:text-emerald-400">
                      {ex.customerRetention.returningCustomersCount}
                    </div>
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-bold">
                    <span className="text-slate-600 dark:text-slate-300">Taxa de Retenção</span>
                    <span className="text-emerald-600 dark:text-emerald-400">{ex.customerRetention.returningRatePercent}%</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-sky-200 dark:bg-sky-950 overflow-hidden flex">
                    <div
                      className="h-full bg-emerald-500"
                      style={{ width: `${ex.customerRetention.returningRatePercent}%` }}
                    />
                  </div>
                </div>
              </div>
            )}
          </Card>

          {/* Top 5 Modelos */}
          <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-purple-500" />
              <span>Top 5 Modelos Atendidos</span>
            </h3>
            {ex.topModels.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">Nenhum item registrado no período.</p>
            ) : (
              <div className="space-y-2">
                {ex.topModels.map((m, i) => (
                  <div key={m.name} className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-black flex items-center justify-center shrink-0 text-slate-600 dark:text-slate-300">
                        {i + 1}
                      </span>
                      {canViewEntries ? (
                        <Link
                          href={`/entradas?search=${encodeURIComponent(m.name)}`}
                          className="font-semibold text-slate-800 dark:text-slate-200 hover:text-emerald-600 hover:underline truncate"
                        >
                          {m.name}
                        </Link>
                      ) : (
                        <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">{m.name}</span>
                      )}
                    </div>
                    <div className="shrink-0 text-right font-mono">
                      <span className="font-black text-slate-900 dark:text-white">{m.count}x</span>
                      <span className="text-[10px] text-slate-400 ml-1.5">{formatCurrency(m.revenue)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Top 5 Serviços */}
          <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-500" />
              <span>Top 5 Serviços Realizados</span>
            </h3>
            {ex.topServices.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">Nenhum serviço lançado no período.</p>
            ) : (
              <div className="space-y-2">
                {ex.topServices.map((s, i) => (
                  <div key={s.name} className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-black flex items-center justify-center shrink-0 text-slate-600 dark:text-slate-300">
                        {i + 1}
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {s.name}
                      </span>
                    </div>
                    <div className="shrink-0 text-right font-mono">
                      <span className="font-black text-slate-900 dark:text-white">{s.count}x</span>
                      <span className="text-[10px] text-slate-400 ml-1.5">{formatCurrency(s.revenue)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* 6. Radar de Retornos / Garantia (<= 30 dias) */}
      {!hiddenWidgets.has('warranty_returns') && (
        <Card className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/50 dark:bg-slate-950/40">
            <div className="flex items-center gap-2">
              <RotateCcw
                className={`w-4 h-4 ${
                  ex.warrantyReturns.totalReturnsInPeriod > 0 ? 'text-rose-500' : 'text-emerald-500'
                }`}
              />
              <div>
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                  Radar de Retorno / Garantia (até 30 dias)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Detecta equipamentos com mesmo serial ou mesmo cliente+modelo retornando em menos de 30 dias.
                </p>
              </div>
            </div>
            <Badge
              className={`text-[10px] font-bold ${
                ex.warrantyReturns.totalReturnsInPeriod > 0
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {ex.warrantyReturns.totalReturnsInPeriod} alerta(s)
            </Badge>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {ex.warrantyReturns.items.length === 0 ? (
              <div className="p-5 text-center text-xs text-emerald-600 dark:text-emerald-400 font-semibold flex items-center justify-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                <span>Nenhum retorno recente detectado para as entradas deste período.</span>
              </div>
            ) : (
              ex.warrantyReturns.items.map((alert) => (
                <div
                  key={alert.item.id}
                  className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onOpenOrder(alert.order.id, alert.order.order_number)}
                        className="font-mono font-bold text-xs text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        {alert.order.order_number}
                      </button>
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                        {alert.order.customer?.name || 'Cliente'}
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {alert.matchReason === 'SERIAL' ? 'Mesmo Serial' : 'Cliente + Modelo'}
                      </Badge>
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {alert.item.model?.name || 'Item'} ({alert.item.internal_identifier}) • OS anterior:{' '}
                      <strong className="font-mono">{alert.previousOrderNumber}</strong>
                    </div>
                  </div>
                  <Badge className="shrink-0 bg-rose-600 text-white text-[10px] font-extrabold">
                    Retornou em {alert.daysSincePrevious}d
                  </Badge>
                </div>
              ))
            )}
          </div>
        </Card>
      )}
    </div>
  );
}

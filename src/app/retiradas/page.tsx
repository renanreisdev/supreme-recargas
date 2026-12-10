'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BellRing,
  Search,
  Settings,
  MessageCircle,
  PackageCheck,
  Clock,
  AlertTriangle,
  CheckCircle2,
  StickyNote,
  Send,
  Phone,
  Lock,
  ExternalLink,
  CalendarClock,
  Sparkles,
  RefreshCw
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { AppStore } from '@/lib/store';
import { PickupReminderConfig, ServiceOrder } from '@/types';
import {
  PendingPickupOrderItem,
  getPendingPickupOrders,
  normalizePickupReminderConfig
} from '@/lib/pickup-reminders';
import {
  buildWhatsAppOrderMessage,
  buildWhatsAppWebUrl
} from '@/lib/whatsapp-messages';
import { dispatchWhatsAppOfficialOrderNotification } from '@/lib/whatsapp-official';
import { PickupRuleConfigModal } from '@/components/retiradas/PickupRuleConfigModal';
import { DeliveryCheckoutModal } from '@/components/entradas/DeliveryCheckoutModal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { toast } from '@/lib/toast';

export default function RetiradasPendentesPage() {
  const { currentCompany, currentUser, hasPermission } = useAuth();

  const canView = hasPermission('view_pickup_reminders');
  const canManageRules = hasPermission('manage_pickup_reminders') || hasPermission('manage_company');
  const canDeliver = hasPermission('register_delivery');
  const canAllowZeroValue = hasPermission('allow_zero_value_delivery');
  const canApplyDiscount = hasPermission('apply_discount_on_delivery');
  const canAdjustItemServices = hasPermission('adjust_item_services');

  const hasOfficialApiModule = AppStore.isModuleEnabledForTenant(currentCompany.id, 'whatsapp_api');

  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [settings, setSettings] = useState(() => AppStore.getSettings(currentCompany.id));
  const [config, setConfig] = useState<PickupReminderConfig>(() =>
    normalizePickupReminderConfig(AppStore.getSettings(currentCompany.id).pickup_reminder_config)
  );
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [onlyDueToday, setOnlyDueToday] = useState(false);

  // Modals & side-panel inputs
  const [isRuleModalOpen, setIsRuleModalOpen] = useState(false);
  const [checkoutOrder, setCheckoutOrder] = useState<ServiceOrder | null>(null);
  const [noteInput, setNoteInput] = useState('');
  const [snoozeDateInput, setSnoozeDateInput] = useState('');
  const [isSendingOrderId, setIsSendingOrderId] = useState<string | null>(null);
  const [isBatchDispatching, setIsBatchDispatching] = useState(false);

  const autoRunExecutedRef = useRef<string | null>(null);

  const reloadData = () => {
    const freshOrders = AppStore.getServiceOrders(currentCompany.id);
    const freshSettings = AppStore.getSettings(currentCompany.id);
    const normalizedCfg = normalizePickupReminderConfig(freshSettings.pickup_reminder_config);
    setOrders(freshOrders);
    setSettings(freshSettings);
    setConfig(normalizedCfg);
  };

  useEffect(() => {
    reloadData();
    const onStoreUpdated = () => reloadData();
    window.addEventListener('supreme_store_updated', onStoreUpdated);
    return () => window.removeEventListener('supreme_store_updated', onStoreUpdated);
  }, [currentCompany.id]);

  const pendingItems = useMemo(
    () => getPendingPickupOrders(orders, config),
    [orders, config]
  );

  const dueTodayItems = useMemo(
    () => pendingItems.filter(item => item.evaluation.isDueToday),
    [pendingItems]
  );

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return pendingItems.filter(({ order, evaluation }) => {
      if (onlyDueToday && !evaluation.isDueToday) return false;
      if (!q) return true;
      const customerName = (order.customer?.name || '').toLowerCase();
      const phone = (order.customer?.phone || '').toLowerCase();
      const orderNum = (order.order_number || '').toLowerCase();
      const itemsText = (order.items || [])
        .map(it => `${it.model?.name || ''} ${it.internal_identifier || ''}`.toLowerCase())
        .join(' ');
      return (
        customerName.includes(q) ||
        phone.includes(q) ||
        orderNum.includes(q) ||
        itemsText.includes(q)
      );
    });
  }, [pendingItems, searchTerm, onlyDueToday]);

  const columns = useMemo(() => {
    return {
      ON_TIME: filteredItems.filter(i => i.evaluation.stage === 'ON_TIME'),
      ALERT: filteredItems.filter(i => i.evaluation.stage === 'ALERT'),
      CRITICAL: filteredItems.filter(i => i.evaluation.stage === 'CRITICAL')
    };
  }, [filteredItems]);

  // Keep selected order synced with filtered list
  useEffect(() => {
    if (filteredItems.length === 0) {
      setSelectedOrderId(null);
      return;
    }
    const stillExists = selectedOrderId && filteredItems.some(i => i.order.id === selectedOrderId);
    if (!stillExists) {
      const preferred =
        filteredItems.find(i => i.evaluation.stage !== 'ON_TIME') || filteredItems[0];
      setSelectedOrderId(preferred.order.id);
    }
  }, [filteredItems, selectedOrderId]);

  const selectedEntry: PendingPickupOrderItem | null = useMemo(() => {
    if (!selectedOrderId) return null;
    return pendingItems.find(i => i.order.id === selectedOrderId) || null;
  }, [pendingItems, selectedOrderId]);

  // Daily automatic API runner when dispatch_mode === AUTO_WHATSAPP_API
  useEffect(() => {
    if (!canView || !config.enabled || config.dispatch_mode !== 'AUTO_WHATSAPP_API' || !hasOfficialApiModule) {
      return;
    }
    const todayKey = new Date().toISOString().slice(0, 10);
    const guardKey = `agilos_auto_pickup_last_run_${currentCompany.id}_${todayKey}`;
    if (autoRunExecutedRef.current === guardKey) return;
    if (typeof window !== 'undefined' && window.localStorage.getItem(guardKey)) {
      autoRunExecutedRef.current = guardKey;
      return;
    }
    if (dueTodayItems.length === 0) return;

    autoRunExecutedRef.current = guardKey;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(guardKey, new Date().toISOString());
    }

    const runAutoReminders = async () => {
      let sentOk = 0;
      for (const item of dueTodayItems) {
        const { order, evaluation } = item;
        if (!order.customer?.phone || order.customer.whatsapp_opt_in === false) continue;
        const messageText = buildWhatsAppOrderMessage({
          tenantId: currentCompany.id,
          companyName: currentCompany.trade_name,
          order,
          templateKey: 'pickup_reminder',
          daysReady: evaluation.daysReady,
          reminderNumber: evaluation.nextReminderNumber
        });
        const res = await dispatchWhatsAppOfficialOrderNotification({
          tenantId: currentCompany.id,
          companyName: currentCompany.trade_name,
          order,
          eventType: 'PICKUP_REMINDER',
          daysReady: evaluation.daysReady
        });
        if (res.ok) {
          sentOk += 1;
          AppStore.addOrderPickupReminder(currentCompany.id, order.id, {
            channel: 'WHATSAPP_API',
            reminder_number: evaluation.nextReminderNumber,
            sent_by: currentUser?.full_name || 'Automação Agil OS',
            status: 'SENT',
            message_preview: messageText,
            meta_message_id: res.meta_message_id ?? null
          });
        }
      }
      if (sentOk > 0) {
        reloadData();
        toast.success(`${sentOk} lembrete(s) de retirada enviado(s) automaticamente pela API Oficial!`);
      }
    };

    void runAutoReminders();
  }, [canView, config.enabled, config.dispatch_mode, hasOfficialApiModule, currentCompany.id, dueTodayItems.length]);

  if (!canView) {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <Card className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-white dark:bg-[#0e1626] p-8 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
            Acesso não autorizado
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Seu perfil não possui permissão para visualizar o módulo de Retiradas Pendentes. Solicite ao administrador da empresa em <strong>Minha Empresa → Grupos &amp; Permissões</strong>.
          </p>
        </Card>
      </div>
    );
  }

  const sendReminderViaManualWhatsApp = (item: PendingPickupOrderItem) => {
    const { order, evaluation } = item;
    const message = buildWhatsAppOrderMessage({
      tenantId: currentCompany.id,
      companyName: currentCompany.trade_name,
      order,
      templateKey: 'pickup_reminder',
      daysReady: evaluation.daysReady,
      reminderNumber: evaluation.nextReminderNumber
    });
    const waUrl = buildWhatsAppWebUrl(order.customer?.phone, message);
    if (!waUrl) {
      toast.warning('Este cliente não possui um número de telefone válido para WhatsApp.');
      return;
    }

    window.open(waUrl, '_blank', 'noopener,noreferrer');
    AppStore.addOrderPickupReminder(currentCompany.id, order.id, {
      channel: 'WHATSAPP_WEB',
      reminder_number: evaluation.nextReminderNumber,
      sent_by: currentUser?.full_name || 'Atendente',
      status: 'SENT',
      message_preview: message
    });
    reloadData();
    toast.success(`Aviso #${evaluation.nextReminderNumber} registrado no histórico da OS #${order.order_number}!`);
  };

  const sendReminderViaOfficialApi = async (item: PendingPickupOrderItem) => {
    const { order, evaluation } = item;
    setIsSendingOrderId(order.id);
    try {
      const message = buildWhatsAppOrderMessage({
        tenantId: currentCompany.id,
        companyName: currentCompany.trade_name,
        order,
        templateKey: 'pickup_reminder',
        daysReady: evaluation.daysReady,
        reminderNumber: evaluation.nextReminderNumber
      });
      const res = await dispatchWhatsAppOfficialOrderNotification({
        tenantId: currentCompany.id,
        companyName: currentCompany.trade_name,
        order,
        eventType: 'PICKUP_REMINDER',
        forceManual: true,
        daysReady: evaluation.daysReady
      });
      if (res.ok) {
        AppStore.addOrderPickupReminder(currentCompany.id, order.id, {
          channel: 'WHATSAPP_API',
          reminder_number: evaluation.nextReminderNumber,
          sent_by: currentUser?.full_name || 'Sistema',
          status: 'SENT',
          message_preview: message,
          meta_message_id: res.meta_message_id ?? null
        });
        reloadData();
        toast.success(`Aviso #${evaluation.nextReminderNumber} enviado pela API Oficial para ${order.customer?.name || 'o cliente'}!`);
      } else {
        toast.error(res.error || res.reason || 'Não foi possível enviar pela API Oficial. Use o botão WhatsApp Web.');
      }
    } finally {
      setIsSendingOrderId(null);
    }
  };

  const handlePrimaryWhatsAppClick = (item: PendingPickupOrderItem) => {
    if (config.dispatch_mode === 'AUTO_WHATSAPP_API' && hasOfficialApiModule) {
      void sendReminderViaOfficialApi(item);
      return;
    }
    sendReminderViaManualWhatsApp(item);
  };

  const handleBatchDispatchApi = async () => {
    if (dueTodayItems.length === 0) return;
    setIsBatchDispatching(true);
    let successCount = 0;
    let failCount = 0;
    try {
      for (const item of dueTodayItems) {
        const { order, evaluation } = item;
        if (!order.customer?.phone) {
          failCount += 1;
          continue;
        }
        const message = buildWhatsAppOrderMessage({
          tenantId: currentCompany.id,
          companyName: currentCompany.trade_name,
          order,
          templateKey: 'pickup_reminder',
          daysReady: evaluation.daysReady,
          reminderNumber: evaluation.nextReminderNumber
        });
        const res = await dispatchWhatsAppOfficialOrderNotification({
          tenantId: currentCompany.id,
          companyName: currentCompany.trade_name,
          order,
          eventType: 'PICKUP_REMINDER',
          forceManual: true,
          daysReady: evaluation.daysReady
        });
        if (res.ok) {
          successCount += 1;
          AppStore.addOrderPickupReminder(currentCompany.id, order.id, {
            channel: 'WHATSAPP_API',
            reminder_number: evaluation.nextReminderNumber,
            sent_by: currentUser?.full_name || 'Operador',
            status: 'SENT',
            message_preview: message,
            meta_message_id: res.meta_message_id ?? null
          });
        } else {
          failCount += 1;
        }
      }
      reloadData();
      if (successCount > 0) {
        toast.success(`${successCount} aviso(s) disparado(s) com sucesso via API Oficial!`);
      }
      if (failCount > 0) {
        toast.warning(`${failCount} OS não puderam ser enviadas pela API (verifique telefone ou conexão Meta).`);
      }
    } finally {
      setIsBatchDispatching(false);
    }
  };

  const handleSaveNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntry) return;
    const trimmed = noteInput.trim();
    if (!trimmed && !snoozeDateInput) {
      toast.warning('Escreva uma anotação ou escolha uma data para adiar o próximo alerta.');
      return;
    }

    const snoozeIso = snoozeDateInput
      ? new Date(`${snoozeDateInput}T23:59:59`).toISOString()
      : null;

    AppStore.addOrderPickupReminder(currentCompany.id, selectedEntry.order.id, {
      channel: 'NOTE',
      sent_by: currentUser?.full_name || 'Balcão',
      status: 'NOTE',
      note: trimmed || `Próximo alerta adiado para ${new Date(`${snoozeDateInput}T12:00:00`).toLocaleDateString('pt-BR')}`,
      snooze_until: snoozeIso
    });
    setNoteInput('');
    setSnoozeDateInput('');
    reloadData();
    toast.success('Retorno do cliente registrado no histórico!');
  };

  const renderCard = (entry: PendingPickupOrderItem) => {
    const { order, evaluation } = entry;
    const isSelected = selectedOrderId === order.id;
    const firstItemName = order.items?.[0]?.model?.name || order.items?.[0]?.internal_identifier || 'Itens da OS';
    const extraCount = Math.max(0, (order.items?.length || 0) - 1);

    const agingBadgeClass =
      evaluation.stage === 'CRITICAL'
        ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
        : evaluation.stage === 'ALERT'
          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
          : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';

    let statusText = '';
    if (!config.enabled) {
      statusText = 'Régua pausada';
    } else if (evaluation.isSnoozed && evaluation.activeSnoozeUntil) {
      statusText = `Adiado até ${new Date(evaluation.activeSnoozeUntil).toLocaleDateString('pt-BR')}`;
    } else if (evaluation.reachedMaxReminders) {
      statusText = `${evaluation.sentCount} aviso(s) • Limite atingido`;
    } else if (evaluation.isDueToday) {
      statusText =
        evaluation.sentCount === 0
          ? '0 avisos • 1º aviso vence hoje'
          : `${evaluation.sentCount} aviso(s) • Vence hoje`;
    } else if (evaluation.nextReminderInDays !== null) {
      statusText = `${evaluation.sentCount} aviso(s) • Próx. em ${evaluation.nextReminderInDays}d`;
    }

    return (
      <div
        key={order.id}
        onClick={() => setSelectedOrderId(order.id)}
        className={`p-3.5 rounded-2xl bg-white dark:bg-[#0e1626] border cursor-pointer transition-all space-y-2.5 shadow-xs ${
          isSelected
            ? 'border-emerald-500 ring-2 ring-emerald-500/20'
            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
              OS #{order.order_number} • {order.customer?.name || 'Cliente'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {firstItemName}
              {extraCount > 0 ? ` (+${extraCount})` : ''} • {formatCurrency(order.total_amount)}
            </div>
          </div>
          {evaluation.isDueToday && (
            <span
              className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0 mt-1"
              title="Vence hoje na régua"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10.5px] font-bold ${agingBadgeClass}`}>
            Pronta há {evaluation.daysReady} {evaluation.daysReady === 1 ? 'dia' : 'dias'}
          </span>
          <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">
            {statusText}
          </span>
        </div>

        {evaluation.stage !== 'ON_TIME' && (
          <Button
            type="button"
            size="sm"
            variant={evaluation.stage === 'CRITICAL' ? 'outline' : 'default'}
            disabled={isSendingOrderId === order.id}
            onClick={e => {
              e.stopPropagation();
              setSelectedOrderId(order.id);
              handlePrimaryWhatsAppClick(entry);
            }}
            className={`w-full h-8 rounded-xl text-[11px] font-bold gap-1.5 ${
              evaluation.stage === 'CRITICAL'
                ? 'border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
            }`}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>
              {isSendingOrderId === order.id
                ? 'Enviando...'
                : evaluation.stage === 'CRITICAL'
                  ? 'Último Aviso WhatsApp'
                  : 'Avisar WhatsApp'}
            </span>
          </Button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header Row — NO inline config panel here */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Retiradas Pendentes
            </h1>
            <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-0 text-[11px] font-bold">
              {pendingItems.length} OS aguardando retirada
            </Badge>
            {dueTodayItems.length > 0 && (
              <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-0 text-[11px] font-bold">
                {dueTodayItems.length} para alertar hoje
              </Badge>
            )}
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Controle visual por tempo de prateleira e histórico de avisos ao cliente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-60">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Buscar cliente, OS ou telefone..."
              className="pl-8 h-9 text-xs rounded-xl bg-white dark:bg-[#0e1626]"
            />
          </div>

          <button
            type="button"
            onClick={() => setOnlyDueToday(prev => !prev)}
            className={`px-3 h-9 rounded-xl text-xs font-bold border transition-colors ${
              onlyDueToday
                ? 'bg-amber-500 text-white border-amber-500'
                : 'bg-white dark:bg-[#0e1626] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50'
            }`}
          >
            Só vencendo hoje ({dueTodayItems.length})
          </button>

          {config.dispatch_mode === 'AUTO_WHATSAPP_API' && hasOfficialApiModule && dueTodayItems.length > 0 && (
            <Button
              type="button"
              disabled={isBatchDispatching}
              onClick={handleBatchDispatchApi}
              className="h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5 px-3.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {isBatchDispatching
                  ? 'Disparando...'
                  : `Disparar Pendentes via API (${dueTodayItems.length})`}
              </span>
            </Button>
          )}

          {/* ONLY users with permission see Configurar Régua */}
          {canManageRules && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsRuleModalOpen(true)}
              className="h-9 rounded-xl text-xs font-bold gap-1.5 bg-white dark:bg-[#0e1626]"
            >
              <Settings className="w-3.5 h-3.5 text-slate-500" />
              <span>Configurar Régua</span>
            </Button>
          )}
        </div>
      </div>

      {/* Compact Read-Only Rule Summary Pill */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-[#0e1626] border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
            <span className={`w-2 h-2 rounded-full ${config.enabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />
            {config.enabled ? 'Régua ativa' : 'Régua pausada'}
          </span>
          <span>1º alerta: <strong>{config.first_alert_days} dias</strong></span>
          <span>Recorrência: <strong>a cada {config.recurrence_days} dias</strong></span>
          <span>Limite: <strong>{config.max_reminders === 0 ? 'Ilimitado' : `${config.max_reminders} avisos`}</strong></span>
          <span>Crítico: <strong>+{config.critical_days} dias</strong></span>
          <span>
            Canal:{' '}
            <strong>
              {config.dispatch_mode === 'AUTO_WHATSAPP_API' && hasOfficialApiModule
                ? 'API Automática (Meta)'
                : 'Manual (WhatsApp Web)'}
            </strong>
          </span>
        </div>

        <button
          type="button"
          onClick={reloadData}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-emerald-600"
          title="Atualizar listagem"
        >
          <RefreshCw className="w-3 h-3" />
          <span>Atualizar</span>
        </button>
      </div>

      {/* Workspace Split: 3-Column Aging Kanban (Left) + Detail & History Side Panel (Right) */}
      <div data-tour="pickups-list" className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left 3 Columns */}
        <div className="xl:col-span-8 grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Column 1: On Time */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 overflow-hidden">
            <div className="px-3.5 py-2.5 bg-emerald-50/90 dark:bg-emerald-950/40 border-b border-emerald-200/70 dark:border-emerald-900/50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-900 dark:text-emerald-200">
                <Clock className="w-3.5 h-3.5 text-emerald-600" />
                <span>No Prazo (0–{config.first_alert_days - 1}d)</span>
              </div>
              <Badge className="bg-white/90 dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 border-0 text-[11px] font-extrabold">
                {columns.ON_TIME.length}
              </Badge>
            </div>
            <div className="p-3 space-y-2.5 max-h-[68vh] overflow-y-auto">
              {columns.ON_TIME.length === 0 ? (
                <p className="text-[11px] text-slate-400 text-center py-6">
                  Nenhuma OS nesta faixa.
                </p>
              ) : (
                columns.ON_TIME.map(renderCard)
              )}
            </div>
          </div>

          {/* Column 2: Alert / Recurrence */}
          <div className="rounded-2xl border border-amber-200/80 dark:border-amber-900/50 bg-slate-50/70 dark:bg-slate-950/40 overflow-hidden">
            <div className="px-3.5 py-2.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200/70 dark:border-amber-900/50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900 dark:text-amber-200">
                <BellRing className="w-3.5 h-3.5 text-amber-600" />
                <span>Em Alerta ({config.first_alert_days}–{config.critical_days - 1}d)</span>
              </div>
              <Badge className="bg-white/90 dark:bg-slate-900 text-amber-800 dark:text-amber-300 border-0 text-[11px] font-extrabold">
                {columns.ALERT.length}
              </Badge>
            </div>
            <div className="p-3 space-y-2.5 max-h-[68vh] overflow-y-auto">
              {columns.ALERT.length === 0 ? (
                <p className="text-[11px] text-slate-400 text-center py-6">
                  Nenhuma OS em alerta.
                </p>
              ) : (
                columns.ALERT.map(renderCard)
              )}
            </div>
          </div>

          {/* Column 3: Critical */}
          <div className="rounded-2xl border border-rose-200/80 dark:border-rose-900/50 bg-slate-50/70 dark:bg-slate-950/40 overflow-hidden">
            <div className="px-3.5 py-2.5 bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200/70 dark:border-rose-900/50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-rose-900 dark:text-rose-200">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                <span>Atraso Crítico (+{config.critical_days}d)</span>
              </div>
              <Badge className="bg-white/90 dark:bg-slate-900 text-rose-800 dark:text-rose-300 border-0 text-[11px] font-extrabold">
                {columns.CRITICAL.length}
              </Badge>
            </div>
            <div className="p-3 space-y-2.5 max-h-[68vh] overflow-y-auto">
              {columns.CRITICAL.length === 0 ? (
                <p className="text-[11px] text-slate-400 text-center py-6">
                  Nenhuma OS em atraso crítico.
                </p>
              ) : (
                columns.CRITICAL.map(renderCard)
              )}
            </div>
          </div>
        </div>

        {/* Right Side Panel: Selected Customer Detail & Timeline */}
        <div className="xl:col-span-4 xl:sticky xl:top-4">
          {!selectedEntry ? (
            <Card className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1626] p-8 text-center space-y-2 shadow-sm">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Tudo retirado ou nenhum item selecionado
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Quando houver OS prontas aguardando o cliente, selecione um cartão ao lado para ver o histórico de avisos e disparar lembretes.
              </p>
            </Card>
          ) : (
            <Card className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1626] shadow-sm overflow-hidden">
              {/* Selected Header */}
              <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                      OS #{selectedEntry.order.order_number} — {selectedEntry.order.customer?.name || 'Cliente'}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5" />
                        {selectedEntry.order.customer?.phone || 'Sem telefone'}
                      </span>
                      <span>•</span>
                      <span>Total: <strong className="text-slate-800 dark:text-slate-200">{formatCurrency(selectedEntry.order.total_amount)}</strong></span>
                    </div>
                  </div>
                  <Badge
                    className={`border-0 text-[10.5px] font-extrabold shrink-0 ${
                      selectedEntry.evaluation.stage === 'CRITICAL'
                        ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                        : selectedEntry.evaluation.stage === 'ALERT'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    }`}
                  >
                    Pronta há {selectedEntry.evaluation.daysReady}d
                  </Badge>
                </div>

                {/* Items summary */}
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-100 dark:border-slate-800 space-y-1 text-[11px]">
                  {(selectedEntry.order.items || []).map(it => (
                    <div key={it.id} className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300">
                      <span className="truncate font-medium">
                        • {it.model?.name || 'Item'} ({it.internal_identifier})
                      </span>
                      <span className="font-mono text-slate-500 shrink-0">{formatCurrency(it.total_amount)}</span>
                    </div>
                  ))}
                </div>

                {/* Quick Actions */}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    disabled={isSendingOrderId === selectedEntry.order.id}
                    onClick={() => handlePrimaryWhatsAppClick(selectedEntry)}
                    className="flex-1 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>
                      {isSendingOrderId === selectedEntry.order.id
                        ? 'Enviando...'
                        : config.dispatch_mode === 'AUTO_WHATSAPP_API' && hasOfficialApiModule
                          ? 'Enviar via API Oficial'
                          : 'Enviar WhatsApp Agora'}
                    </span>
                  </Button>

                  {config.dispatch_mode === 'AUTO_WHATSAPP_API' && hasOfficialApiModule && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => sendReminderViaManualWhatsApp(selectedEntry)}
                      className="h-9 rounded-xl text-xs font-bold px-2.5"
                      title="Abrir manualmente no WhatsApp Web"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Button>
                  )}

                  {canDeliver && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setCheckoutOrder(selectedEntry.order)}
                      className="h-9 rounded-xl text-xs font-bold gap-1.5"
                    >
                      <PackageCheck className="w-4 h-4 text-emerald-600" />
                      <span>Dar Baixa</span>
                    </Button>
                  )}
                </div>
              </div>

              {/* Timeline of Reminders & Notes */}
              <div className="p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Histórico de Avisos &amp; Contatos
                  </h3>
                  <span className="text-[11px] font-bold text-slate-400">
                    {selectedEntry.evaluation.sentCount} aviso(s)
                  </span>
                </div>

                <div className="max-h-64 overflow-y-auto pr-1 space-y-3">
                  {(!selectedEntry.order.pickup_reminders || selectedEntry.order.pickup_reminders.length === 0) ? (
                    <div className="py-5 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                      Nenhum aviso ou retorno registrado ainda para esta OS.
                    </div>
                  ) : (
                    [...selectedEntry.order.pickup_reminders]
                      .sort((a, b) => new Date(b.sent_at).getTime() - new Date(a.sent_at).getTime())
                      .map(entry => {
                        const isNote = entry.channel === 'NOTE';
                        return (
                          <div key={entry.id} className="relative pl-5 pb-1 border-l-2 border-slate-200 dark:border-slate-800">
                            <span
                              className={`w-2.5 h-2.5 rounded-full absolute -left-[6px] top-1 ${
                                isNote ? 'bg-sky-500' : 'bg-emerald-500'
                              }`}
                            />
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-slate-900 dark:text-white">
                                {isNote
                                  ? `Anotação (${entry.sent_by})`
                                  : `Aviso #${entry.reminder_number || 1} via ${
                                      entry.channel === 'WHATSAPP_API' ? 'API Meta' : 'WhatsApp Web'
                                    }`}
                              </span>
                              <span className="text-[10.5px] text-slate-400 shrink-0">
                                {formatDateTime(entry.sent_at)}
                              </span>
                            </div>
                            {entry.note && (
                              <p className="text-[11.5px] text-slate-600 dark:text-slate-300 mt-0.5">
                                {entry.note}
                              </p>
                            )}
                            {entry.snooze_until && (
                              <p className="text-[10.5px] font-semibold text-amber-600 dark:text-amber-400 mt-0.5 flex items-center gap-1">
                                <CalendarClock className="w-3 h-3" />
                                <span>Alertas adiados até {new Date(entry.snooze_until).toLocaleDateString('pt-BR')}</span>
                              </p>
                            )}
                            {!isNote && (
                              <p className="text-[10.5px] text-slate-400 mt-0.5">
                                Por {entry.sent_by}
                              </p>
                            )}
                          </div>
                        );
                      })
                  )}
                </div>

                {/* Add Note + Optional Snooze Date */}
                <form onSubmit={handleSaveNote} className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    <StickyNote className="w-3.5 h-3.5 text-sky-500" />
                    <span>Registrar retorno do cliente</span>
                  </div>
                  <Input
                    value={noteInput}
                    onChange={e => setNoteInput(e.target.value)}
                    placeholder="Ex.: Cliente ligou e disse que retira na sexta..."
                    className="h-9 text-xs rounded-xl"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>Adiar alerta até:</span>
                      <input
                        type="date"
                        value={snoozeDateInput}
                        onChange={e => setSnoozeDateInput(e.target.value)}
                        className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-200"
                      />
                    </label>
                    <Button
                      type="submit"
                      size="sm"
                      className="h-8 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 text-white text-xs font-bold gap-1.5 px-3"
                    >
                      <Send className="w-3 h-3" />
                      <span>Salvar Nota</span>
                    </Button>
                  </div>
                </form>
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* Permission-gated Config Modal */}
      {canManageRules && (
        <PickupRuleConfigModal
          isOpen={isRuleModalOpen}
          onClose={() => setIsRuleModalOpen(false)}
          tenantId={currentCompany.id}
          performedByName={currentUser?.full_name}
          initialConfig={config}
          onSaved={saved => {
            setConfig(saved);
            reloadData();
          }}
        />
      )}

      {/* Delivery Checkout Modal directly from Pending Pickups */}
      <DeliveryCheckoutModal
        order={checkoutOrder}
        isOpen={Boolean(checkoutOrder)}
        onClose={() => setCheckoutOrder(null)}
        onSuccess={() => {
          setCheckoutOrder(null);
          reloadData();
        }}
        currentUser={currentUser}
        canAllowZeroValue={canAllowZeroValue}
        canApplyDiscount={canApplyDiscount}
        canAdjustItemServices={canAdjustItemServices}
        autoPrintOnDelivery={settings.auto_print_on_delivery}
        printDeliveryCopies={settings.print_delivery_copies}
        company={currentCompany}
      />
    </div>
  );
}

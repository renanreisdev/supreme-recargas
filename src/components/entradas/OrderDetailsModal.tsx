'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  X,
  Printer,
  MessageCircle,
  QrCode,
  PackageCheck,
  RotateCcw,
  StickyNote,
  Scale,
  Camera,
  CheckCircle2,
  Clock,
  User,
  Wrench,
  Banknote,
  Gift,
  CheckSquare,
  ZoomIn,
  FilePenLine
} from 'lucide-react';
import {
  AuditLog,
  Company,
  CompanySettings,
  ServiceOrder,
  WhatsAppMessageLog,
  WhatsAppOfficialConfigView
} from '@/types';
import { AppStore } from '@/lib/store';
import { dispatchOrderPrint } from '@/lib/direct-print';
import {
  dispatchWhatsAppOfficialOrderNotification,
  fetchWhatsAppOfficialConfig
} from '@/lib/whatsapp-official';
import { buildWhatsAppOrderMessage, buildWhatsAppWebUrl } from '@/lib/whatsapp-messages';
import { toast } from '@/lib/toast';
import { isSafeImageDataUrl } from '@/lib/security';
import { buildDeliveryOrderBreakdown } from '@/lib/delivery-summary';
import {
  buildOrderTimeline,
  collectOrderPayments,
  extractItemWeightMetrics,
  mergeOrderTimelineLogs,
  OrderTimelineTone
} from '@/lib/order-analysis';
import {
  formatCurrency,
  formatDateTime,
  getPaymentMethodLabel,
  getPaymentStatusBadge,
  getStatusBadgeConfig,
  stripLegacyExternalDeliveryTag
} from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ItemModelSwapPanel } from '@/components/ItemModelSwapPanel';

export interface OrderDetailsModalProps {
  order: ServiceOrder | null;
  isOpen: boolean;
  onClose: () => void;
  company?: Company;
  settings?: CompanySettings;
  canReopen?: boolean;
  canEditDelivered?: boolean;
  canChangeItemModel?: boolean;
  currentUserName?: string;
  onOrderUpdated?: (order: ServiceOrder) => void;
  onOpenDelivery?: (order: ServiceOrder) => void;
  onOpenReopen?: (order: ServiceOrder) => void;
  onOpenEditDelivered?: (order: ServiceOrder) => void;
  onSendWhatsApp?: (order: ServiceOrder) => void;
}

const STAGE_PILL_CLASSES: Record<string, string> = {
  emerald: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60',
  rose: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/60',
  amber: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60',
  purple: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800/60',
  blue: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/60',
  teal: 'bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800/60',
  slate: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
};

const TIMELINE_DOT_CLASSES: Record<OrderTimelineTone, string> = {
  blue: 'bg-blue-500 ring-blue-500/20',
  purple: 'bg-purple-500 ring-purple-500/20',
  amber: 'bg-amber-500 ring-amber-500/20',
  emerald: 'bg-emerald-600 ring-emerald-500/20',
  rose: 'bg-rose-500 ring-rose-500/20',
  slate: 'bg-slate-400 ring-slate-400/20'
};

export function OrderDetailsModal({
  order,
  isOpen,
  onClose,
  company,
  settings,
  canReopen = false,
  canEditDelivered = false,
  canChangeItemModel = false,
  currentUserName = 'Operador',
  onOrderUpdated,
  onOpenDelivery,
  onOpenReopen,
  onOpenEditDelivered,
  onSendWhatsApp
}: OrderDetailsModalProps) {
  const [lightboxPhoto, setLightboxPhoto] = useState<{ url: string; caption?: string } | null>(null);
  const [waConfig, setWaConfig] = useState<WhatsAppOfficialConfigView | null>(null);
  const [waLogs, setWaLogs] = useState<WhatsAppMessageLog[]>([]);
  const [isSendingWaApi, setIsSendingWaApi] = useState(false);
  const [remoteTimelineLogs, setRemoteTimelineLogs] = useState<AuditLog[]>([]);
  const [isLoadingTimeline, setIsLoadingTimeline] = useState(false);

  useEffect(() => {
    if (!isOpen || !order?.id) {
      setRemoteTimelineLogs([]);
      setIsLoadingTimeline(false);
      return;
    }
    let cancelled = false;
    setIsLoadingTimeline(true);
    AppStore.fetchServiceOrderTimelineAsync(order.id)
      .then(logs => {
        if (!cancelled) {
          setRemoteTimelineLogs(logs);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          setIsLoadingTimeline(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, order?.id, order?.updated_at, order?.status]);

  useEffect(() => {
    if (!isOpen || !order) {
      setWaConfig(null);
      setWaLogs([]);
      return;
    }
    if (!AppStore.isModuleEnabledForTenant(order.tenant_id, 'whatsapp_api')) {
      return;
    }
    let cancelled = false;
    fetchWhatsAppOfficialConfig(order.tenant_id, order.id)
      .then(res => {
        if (!cancelled) {
          setWaConfig(res.config);
          setWaLogs(res.logs);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, order?.id, order?.tenant_id]);

  useEffect(() => {
    if (!isOpen) {
      setLightboxPhoto(null);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (lightboxPhoto) {
          setLightboxPhoto(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, lightboxPhoto, onClose]);

  if (!isOpen || !order) return null;

  const effectiveSettings = settings || AppStore.getSettings(order.tenant_id);
  const catalogServices = AppStore.getServices(order.tenant_id);
  const workflowStates = AppStore.getWorkflowStates(order.tenant_id);
  const categories = AppStore.getCategories(order.tenant_id);
  const auditLogs = AppStore.getAuditLogs(order.tenant_id);
  const tenantPayments = AppStore.getPayments(order.tenant_id);

  const breakdown = buildDeliveryOrderBreakdown(order, catalogServices, workflowStates);
  const payments = collectOrderPayments(order, tenantPayments);
  const timeline = buildOrderTimeline(order, mergeOrderTimelineLogs(remoteTimelineLogs, auditLogs));

  const statusConfig = getStatusBadgeConfig(order.status);
  const finConfig = getPaymentStatusBadge(order.financial_status);
  const isDelivered = order.status === 'ENTREGUE';
  const grossServicesSubtotal = breakdown.chargedSubtotal + breakdown.waivedTotal;
  const totalAmount = Number(order.total_amount) || 0;
  const paidAmount = Number(order.paid_amount) || 0;
  const remainingAmount = Math.max(0, totalAmount - paidAmount);
  const printDocType = isDelivered ? 'delivery' : 'entry';
  const printCopies = (isDelivered ? (effectiveSettings.print_delivery_copies || 1) : (effectiveSettings.print_entry_copies || 2)) === 2 ? 2 : 1;
  const useDirectPrint = Boolean(
    company &&
    effectiveSettings.print_dispatch_mode === 'HUB_DIRECT' &&
    effectiveSettings.direct_print_on_button_click
  );

  const deliveredAt = order.delivery_info?.delivered_at || order.delivered_at;
  const cleanDeliveryNotes = stripLegacyExternalDeliveryTag(order.delivery_info?.notes);
  const hasAnyObservation = Boolean(
    order.notes?.trim() || order.internal_notes?.trim() || cleanDeliveryNotes
  );

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-6xl max-h-[92vh] shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
      >
        {/* Fixed Top Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 shrink-0">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
                  Análise da OS <span className="font-mono text-emerald-600 dark:text-emerald-400">#{order.order_number}</span>
                </h2>
                <Badge className={`${statusConfig.className} text-xs font-bold px-2.5 py-0.5`}>
                  {statusConfig.label}
                </Badge>
                <Badge className={`${finConfig.className} text-xs font-bold px-2.5 py-0.5`}>
                  {finConfig.label}
                </Badge>
              </div>

              <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 font-medium flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                  <User className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>{order.customer?.name || 'Cliente'}</span>
                </span>
                {order.customer?.phone && (
                  <>
                    <span className="text-slate-400">•</span>
                    <span>{order.customer.phone}</span>
                  </>
                )}
                {order.customer?.document && (
                  <>
                    <span className="text-slate-400">•</span>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">{order.customer.document}</span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  Aberto por: <strong className="text-slate-900 dark:text-white">{order.opened_by_name || 'Atendente'}</strong> em {formatDateTime(order.opened_at)}
                </span>
                {order.assigned_technician_name && (
                  <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 inline-flex items-center gap-1">
                    <Wrench className="w-3 h-3 text-emerald-600 shrink-0" />
                    <span>Técnico: <strong className="text-slate-900 dark:text-white">{order.assigned_technician_name}</strong></span>
                  </span>
                )}
                {deliveredAt && (
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/50 text-emerald-900 dark:text-emerald-200">
                    Entregue em {formatDateTime(deliveredAt)}
                    {order.delivery_info?.receiver_name ? ` — Retirado por: ${order.delivery_info.receiver_name}` : ''}
                  </span>
                )}
              </div>
            </div>

            {/* Quick Header Actions */}
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {!isDelivered && onOpenDelivery && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    onClose();
                    onOpenDelivery(order);
                  }}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs h-8 rounded-xl px-3 gap-1.5"
                >
                  <PackageCheck className="w-3.5 h-3.5" />
                  <span>Baixa / Entrega</span>
                </Button>
              )}

              {isDelivered && canEditDelivered && onOpenEditDelivered && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onClose();
                    onOpenEditDelivered(order);
                  }}
                  className="text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/40 text-xs font-bold h-8 rounded-xl px-2.5 gap-1"
                >
                  <FilePenLine className="w-3.5 h-3.5" />
                  <span>Corrigir Baixa</span>
                </Button>
              )}

              {isDelivered && canReopen && onOpenReopen && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onClose();
                    onOpenReopen(order);
                  }}
                  className="text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-xs font-bold h-8 rounded-xl px-2.5 gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reabrir</span>
                </Button>
              )}

              {useDirectPrint ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void dispatchOrderPrint(order, company!, effectiveSettings, {
                      docType: printDocType,
                      copies: printCopies as 1 | 2,
                      trigger: 'button'
                    });
                  }}
                  className="text-xs font-semibold h-8 rounded-xl px-2.5 gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimir</span>
                </Button>
              ) : (
                <Link href={`/impressao?orderId=${order.id}&type=${printDocType}&copies=${printCopies}`}>
                  <Button type="button" size="sm" variant="outline" className="text-xs font-semibold h-8 rounded-xl px-2.5 gap-1.5">
                    <Printer className="w-3.5 h-3.5" />
                    <span>Imprimir</span>
                  </Button>
                </Link>
              )}

              {order.customer?.phone && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (onSendWhatsApp) {
                      onSendWhatsApp(order);
                      return;
                    }
                    const templateKey =
                      order.status === 'ENTREGUE'
                        ? 'order_delivered'
                        : order.status === 'PRONTA'
                          ? 'order_ready'
                          : 'order_in_progress';
                    const message = buildWhatsAppOrderMessage({
                      tenantId: order.tenant_id,
                      companyName: company?.trade_name || 'Agil OS',
                      order,
                      templateKey
                    });
                    const waUrl = buildWhatsAppWebUrl(order.customer?.phone, message);
                    if (waUrl) {
                      window.open(waUrl, '_blank', 'noopener,noreferrer');
                    }
                  }}
                  className="text-xs font-semibold h-8 rounded-xl px-2.5 gap-1.5 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </Button>
              )}

              {order.tracking_token && (
                <Link href={`/acompanhar/${order.tracking_token}`} target="_blank">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-xs font-semibold h-8 rounded-xl px-2.5 gap-1.5 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-900/50"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Rastreio</span>
                  </Button>
                </Link>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar análise da OS"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors ml-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* 2-Column Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Column: Observations & Items */}
            <div className="lg:col-span-7 space-y-4">
              {hasAnyObservation && (
                <div className="p-3.5 rounded-xl border border-amber-300/80 dark:border-amber-800/70 bg-amber-50/90 dark:bg-amber-950/30 space-y-1.5 text-xs">
                  <div className="font-bold text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                    <StickyNote className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>Observação da OS &amp; Entrega</span>
                  </div>
                  {order.notes?.trim() && (
                    <p className="text-amber-900 dark:text-amber-100 whitespace-pre-line leading-relaxed">
                      {order.notes.trim()}
                    </p>
                  )}
                  {order.internal_notes?.trim() && (
                    <p className="text-[11px] text-amber-800 dark:text-amber-300 whitespace-pre-line">
                      <span className="font-bold">Nota Interna:</span> {order.internal_notes.trim()}
                    </p>
                  )}
                  {cleanDeliveryNotes && (
                    <p className="text-[11px] text-amber-900 dark:text-amber-200 whitespace-pre-line pt-1 border-t border-amber-200/70 dark:border-amber-800/50">
                      <span className="font-bold">Obs. Entrega:</span> {cleanDeliveryNotes}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Itens &amp; O Que Foi Feito ({breakdown.items.length})
                  </h3>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                    {breakdown.chargedCount} cobrado(s) • {breakdown.courtesyCount + breakdown.verdictWaivedCount} cortesia/isento(s)
                  </span>
                </div>

                {breakdown.items.length === 0 ? (
                  <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-400">
                    Nenhum item registrado nesta Ordem de Serviço.
                  </div>
                ) : (
                  breakdown.items.map((itemView, idx) => {
                    const rawItem = (order.items || [])[idx];
                    const itemCat = rawItem
                      ? categories.find(c => c.id === (rawItem.category_id || rawItem.model?.category_id))
                      : undefined;
                    const displayModelName =
                      effectiveSettings.item_description_display_mode === 'FULL'
                        ? (rawItem?.model?.description || rawItem?.model?.name || itemView.modelName)
                        : (rawItem?.model?.name || itemView.modelName);
                    const serialValue = rawItem?.internal_identifier || itemView.identifier;
                    const weightMetrics = rawItem ? extractItemWeightMetrics(rawItem) : null;
                    const photos = rawItem?.quality_review?.photos || [];
                    const checklist = rawItem?.checklist || [];
                    const checkedCount = checklist.filter(c => c.checked).length;
                    const stageClass = STAGE_PILL_CLASSES[itemView.stageColor] || STAGE_PILL_CLASSES.slate;

                    return (
                      <div
                        key={itemView.id || idx}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 overflow-hidden shadow-xs"
                      >
                        {/* Item Header */}
                        <div className="p-3.5 bg-slate-50/70 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="font-extrabold text-sm text-slate-900 dark:text-white">
                              {displayModelName}
                            </span>
                            {serialValue && (
                              <span
                                title={itemCat?.identifier_label || 'Nº de Série'}
                                className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-mono font-bold text-[11px]"
                              >
                                #{serialValue}
                              </span>
                            )}
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold ${stageClass}`}>
                              {itemView.stageLabel}
                            </span>
                          </div>

                          {itemView.verdict && (
                            <Badge className="bg-emerald-100 text-emerald-900 border border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-800 text-[11px] font-bold">
                              Parecer: {itemView.verdict}
                            </Badge>
                          )}
                        </div>

                        <div className="p-3.5 space-y-3">
                          {rawItem && ((canChangeItemModel && !isDelivered && order.status !== 'CANCELADA') || (Array.isArray(rawItem.custom_field_values?.model_change_history) && rawItem.custom_field_values.model_change_history.length > 0)) && (
                            <ItemModelSwapPanel
                              orderId={order.id}
                              item={rawItem}
                              tenantId={order.tenant_id}
                              canChangeModel={Boolean(canChangeItemModel && !isDelivered && order.status !== 'CANCELADA')}
                              currentUserName={currentUserName}
                              displayMode={effectiveSettings.item_description_display_mode || 'BASIC'}
                              onUpdated={({ order: updatedOrder }) => {
                                onOrderUpdated?.(updatedOrder);
                              }}
                            />
                          )}

                          {/* Technical Details (Weighing, Issue, Notes, Checklist, Photos) */}
                          {(weightMetrics ||
                            rawItem?.reported_issue?.trim() ||
                            rawItem?.reception_notes?.trim() ||
                            rawItem?.accessories?.trim() ||
                            rawItem?.technical_notes?.trim() ||
                            checklist.length > 0 ||
                            photos.length > 0 ||
                            rawItem?.quality_review?.decision) && (
                            <div className="space-y-2 text-xs">
                              {weightMetrics && (
                                <div className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 font-medium text-[11px]">
                                  <Scale className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span>
                                    Pesagem:
                                    {weightMetrics.inputWeight !== undefined ? ` Entrada ${weightMetrics.inputWeight}g` : ''}
                                    {weightMetrics.inputWeight !== undefined && weightMetrics.outputWeight !== undefined ? ' →' : ''}
                                    {weightMetrics.outputWeight !== undefined ? ` Saída ${weightMetrics.outputWeight}g` : ''}
                                    {weightMetrics.deltaGrams !== undefined
                                      ? ` (${weightMetrics.deltaGrams >= 0 ? '+' : ''}${weightMetrics.deltaGrams}g)`
                                      : ''}
                                  </span>
                                </div>
                              )}

                              {(rawItem?.reported_issue?.trim() ||
                                rawItem?.reception_notes?.trim() ||
                                rawItem?.accessories?.trim() ||
                                rawItem?.technical_notes?.trim()) && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50/80 dark:bg-slate-900/60 p-2.5 rounded-lg border border-slate-100 dark:border-slate-800">
                                  {rawItem?.reported_issue?.trim() && (
                                    <div>
                                      <span className="font-bold text-slate-800 dark:text-slate-200">Defeito relatado:</span>{' '}
                                      {rawItem.reported_issue.trim()}
                                    </div>
                                  )}
                                  {rawItem?.reception_notes?.trim() && (
                                    <div>
                                      <span className="font-bold text-slate-800 dark:text-slate-200">Obs. balcão:</span>{' '}
                                      {rawItem.reception_notes.trim()}
                                    </div>
                                  )}
                                  {rawItem?.accessories?.trim() && (
                                    <div>
                                      <span className="font-bold text-slate-800 dark:text-slate-200">Acessórios:</span>{' '}
                                      {rawItem.accessories.trim()}
                                    </div>
                                  )}
                                  {rawItem?.technical_notes?.trim() && (
                                    <div className="sm:col-span-2">
                                      <span className="font-bold text-emerald-700 dark:text-emerald-400">Notas técnicas:</span>{' '}
                                      {rawItem.technical_notes.trim()}
                                    </div>
                                  )}
                                </div>
                              )}

                              {checklist.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                  <span className="inline-flex items-center gap-1 font-bold text-slate-600 dark:text-slate-300 mr-1">
                                    <CheckSquare className="w-3.5 h-3.5 text-emerald-600" />
                                    Checklist ({checkedCount}/{checklist.length}):
                                  </span>
                                  {checklist.map((chk, cIdx) => (
                                    <span
                                      key={cIdx}
                                      className={`px-2 py-0.5 rounded-md border text-[10px] font-medium ${
                                        chk.checked
                                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                                          : 'bg-slate-50 border-slate-200 text-slate-500 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-400'
                                      }`}
                                    >
                                      {chk.checked ? '✓ ' : '○ '}
                                      {chk.item}
                                    </span>
                                  ))}
                                </div>
                              )}

                              {rawItem?.quality_review && (rawItem.quality_review.decision !== 'PENDING' || rawItem.quality_review.customer_feedback || photos.length > 0) && (
                                <div className="space-y-1.5">
                                  {(rawItem.quality_review.decision === 'APPROVED' || rawItem.quality_review.decision === 'REJECTED') && (
                                    <div className="text-[11px] flex flex-wrap items-center gap-2">
                                      <Badge
                                        className={
                                          rawItem.quality_review.decision === 'APPROVED'
                                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 text-[10px]'
                                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 text-[10px]'
                                        }
                                      >
                                        {rawItem.quality_review.decision === 'APPROVED'
                                          ? 'Qualidade aprovada pelo cliente'
                                          : 'Qualidade recusada pelo cliente'}
                                      </Badge>
                                      {rawItem.quality_review.customer_feedback && (
                                        <span className="text-slate-600 dark:text-slate-300 italic">
                                          &ldquo;{rawItem.quality_review.customer_feedback}&rdquo;
                                        </span>
                                      )}
                                    </div>
                                  )}

                                  {photos.some(photo => isSafeImageDataUrl(photo?.data_url)) && (
                                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                                        <Camera className="w-3.5 h-3.5 text-slate-400" />
                                        <span>Fotos ({photos.filter(photo => isSafeImageDataUrl(photo?.data_url)).length}):</span>
                                      </span>
                                      {photos.filter(photo => isSafeImageDataUrl(photo?.data_url)).map(photo => (
                                        <button
                                          key={photo.id}
                                          type="button"
                                          onClick={() => setLightboxPhoto({ url: photo.data_url, caption: photo.caption })}
                                          className="relative group w-12 h-12 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 hover:border-emerald-500 transition-colors"
                                          title={photo.caption || 'Ampliar foto'}
                                        >
                                          <img
                                            src={photo.data_url}
                                            alt={photo.caption || 'Foto do item'}
                                            className="w-full h-full object-cover"
                                          />
                                          <span className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                            <ZoomIn className="w-4 h-4 text-white" />
                                          </span>
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Services List */}
                          <div className="divide-y divide-slate-100 dark:divide-slate-800/70 border-t border-slate-100 dark:border-slate-800/80 pt-2">
                            {itemView.services.length === 0 ? (
                              <p className="text-[11px] text-slate-400 py-1.5">Nenhum serviço detalhado neste item.</p>
                            ) : (
                              itemView.services.map(srv => (
                                <div key={srv.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                    <span className={`font-semibold ${srv.kind === 'CANCELLED' ? 'line-through text-slate-400' : 'text-slate-800 dark:text-slate-200'}`}>
                                      {srv.name}
                                    </span>
                                    {srv.quantity > 1 && (
                                      <span className="text-[10px] font-mono text-slate-500">x{srv.quantity}</span>
                                    )}
                                    {srv.kind === 'COURTESY' && (
                                      <Badge className="bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800 text-[10px] font-bold gap-1">
                                        <Gift className="w-2.5 h-2.5" />
                                        Cortesia
                                      </Badge>
                                    )}
                                    {srv.kind === 'VERDICT_WAIVED' && (
                                      <Badge className="bg-blue-100 text-blue-800 border border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800 text-[10px] font-bold">
                                        Isento ({srv.waivedByVerdict})
                                      </Badge>
                                    )}
                                    {srv.kind === 'CANCELLED' && (
                                      <Badge className="bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 text-[10px]">
                                        Cancelado
                                      </Badge>
                                    )}
                                  </div>

                                  <div className="text-right shrink-0 flex items-center gap-2">
                                    {(srv.kind === 'COURTESY' || srv.kind === 'VERDICT_WAIVED') && srv.grossAmount > 0 && (
                                      <span className="text-[11px] text-slate-400 line-through">
                                        {formatCurrency(srv.grossAmount)}
                                      </span>
                                    )}
                                    <span className={`font-bold ${srv.kind === 'COURTESY' || srv.kind === 'VERDICT_WAIVED' ? 'text-slate-500 dark:text-slate-400' : 'text-slate-900 dark:text-white'}`}>
                                      {formatCurrency(srv.finalAmount)}
                                    </span>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Column: Financial Summary & Order Timeline */}
            <div className="lg:col-span-5 space-y-4">
              {/* Financial Card */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 p-4 space-y-3 shadow-xs">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Banknote className="w-4 h-4 text-emerald-600" />
                  <span>Resumo Financeiro</span>
                </h3>

                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>Subtotal dos Serviços:</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {formatCurrency(grossServicesSubtotal)}
                    </span>
                  </div>
                  {breakdown.waivedTotal > 0 && (
                    <div className="flex justify-between text-amber-700 dark:text-amber-300">
                      <span>Cortesias / Isenções:</span>
                      <span className="font-semibold">- {formatCurrency(breakdown.waivedTotal)}</span>
                    </div>
                  )}
                  {(order.discount_amount || 0) > 0 && (
                    <div className="flex justify-between text-rose-600 dark:text-rose-400">
                      <span>Desconto Geral:</span>
                      <span className="font-semibold">- {formatCurrency(order.discount_amount)}</span>
                    </div>
                  )}
                  {(order.surcharge_amount || 0) > 0 && (
                    <div className="flex justify-between text-amber-700 dark:text-amber-300">
                      <span>Acréscimo / Taxa:</span>
                      <span className="font-semibold">+ {formatCurrency(order.surcharge_amount)}</span>
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-baseline justify-between">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {remainingAmount === 0 && paidAmount > 0 ? 'Total Pago:' : 'Total da OS:'}
                    </span>
                    <span className="text-lg font-black text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(totalAmount)}
                    </span>
                  </div>

                  {remainingAmount > 0 && (
                    <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 flex justify-between text-amber-900 dark:text-amber-200 font-bold">
                      <span>Saldo Pendente:</span>
                      <span>{formatCurrency(remainingAmount)}</span>
                    </div>
                  )}
                </div>

                {/* Registered Payments */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 space-y-2">
                  <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    Pagamentos Registrados
                  </div>
                  {payments.length > 0 ? (
                    <div className="space-y-1.5">
                      {payments.map(pay => {
                        const isExternalRecorded = Boolean(pay.notes?.toLowerCase().includes('baixa externa'));
                        return (
                          <div key={pay.id} className="text-xs flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-slate-800 dark:text-slate-100 flex flex-wrap items-center gap-1.5">
                                <span>{getPaymentMethodLabel(pay.payment_method)}</span>
                                {isExternalRecorded && (
                                  <Badge className="bg-sky-100 text-sky-800 border border-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-800 text-[9.5px] font-bold px-1.5 py-0">
                                    Outro PDV
                                  </Badge>
                                )}
                              </div>
                              <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                                {formatDateTime(pay.paid_at || pay.created_at)}
                                {pay.received_by_name ? ` (${pay.received_by_name})` : ''}
                              </div>
                            </div>
                            <span className="font-extrabold text-emerald-600 dark:text-emerald-400 shrink-0">
                              {formatCurrency(pay.amount)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : effectiveSettings.external_payment_mode ? (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      Pagamento controlado externamente no outro sistema / PDV da loja.
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-400">Nenhum pagamento registrado até o momento.</p>
                  )}
                </div>

                {/* Delivery Info */}
                {isDelivered && order.delivery_info && (
                  <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-900/50 space-y-1 text-[11px] text-emerald-950 dark:text-emerald-200">
                    <div className="font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Dados da Retirada</span>
                    </div>
                    <div>
                      Retirado por: <strong>{order.delivery_info.receiver_name}</strong>
                      {order.delivery_info.receiver_relation ? ` (${order.delivery_info.receiver_relation})` : ''}
                    </div>
                    {order.delivery_info.receiver_document && (
                      <div>Documento: {order.delivery_info.receiver_document}</div>
                    )}
                    {order.delivery_info.nfce_number && (
                      <div className="flex items-center gap-1.5 pt-0.5">
                        <span className="font-semibold">NFC-e:</span>
                        <Badge className="bg-sky-100 text-sky-800 border border-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-800 font-mono text-[10px]">
                          #{order.delivery_info.nfce_number}
                        </Badge>
                      </div>
                    )}
                    <div>
                      Entregue por: {order.delivery_info.delivered_by_name || 'Atendente'} em{' '}
                      {formatDateTime(order.delivery_info.delivered_at)}
                    </div>
                  </div>
                )}
              </div>

              {/* Order Timeline Card */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 p-4 space-y-3 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-emerald-600" />
                    <span>Linha do Tempo da OS ({timeline.length})</span>
                  </h3>
                  {isLoadingTimeline && (
                    <span className="text-[11px] font-medium text-slate-400">
                      Carregando histórico...
                    </span>
                  )}
                </div>

                {timeline.length === 0 ? (
                  <p className="text-xs text-slate-400">Nenhum evento registrado para esta OS.</p>
                ) : (
                  <div className="relative pl-4 space-y-3.5 before:content-[''] before:absolute before:left-[5px] before:top-1.5 before:bottom-1.5 before:w-px before:bg-slate-200 dark:before:bg-slate-800">
                    {timeline.map(ev => (
                      <div key={ev.id} className="relative text-xs">
                        <span
                          className={`absolute -left-4 top-1.5 w-2.5 h-2.5 rounded-full ring-4 ${TIMELINE_DOT_CLASSES[ev.tone]}`}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-bold text-slate-900 dark:text-white">{ev.title}</span>
                          <span className="text-[10.5px] font-mono text-slate-400">
                            {formatDateTime(ev.timestamp)}
                          </span>
                        </div>
                        {ev.actor && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Por: {ev.actor}
                          </div>
                        )}
                        {ev.details && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-snug break-words">
                            {ev.details}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Official WhatsApp API Dispatch History */}
              {(waConfig?.enabled || waLogs.length > 0) && (
                <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-2.5 shadow-xs">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-extrabold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                      <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Disparos WhatsApp API Oficial ({waLogs.length})</span>
                    </h3>
                    {waConfig?.enabled && order.customer?.phone && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isSendingWaApi}
                        onClick={async () => {
                          setIsSendingWaApi(true);
                          try {
                            const evType =
                              order.status === 'ENTREGUE'
                                ? 'ORDER_DELIVERED'
                                : order.status === 'PRONTA'
                                  ? 'ORDER_READY'
                                  : 'ORDER_OPENED';
                            const res = await dispatchWhatsAppOfficialOrderNotification({
                              tenantId: order.tenant_id,
                              companyName: company?.trade_name || 'Agil OS',
                              order,
                              eventType: evType,
                              forceManual: true,
                              throwOnError: true
                            });
                            if (res.ok) {
                              toast.success('Notificação oficial enviada pelo WhatsApp API!');
                            } else {
                              toast.error(res.error || res.reason || 'Não foi possível enviar via API.');
                            }
                            const refreshed = await fetchWhatsAppOfficialConfig(order.tenant_id, order.id);
                            setWaLogs(refreshed.logs);
                          } catch (err: any) {
                            toast.error(err?.message || 'Erro ao enviar pela API Oficial.');
                          } finally {
                            setIsSendingWaApi(false);
                          }
                        }}
                        className="h-7 px-2 text-[10px] font-bold rounded-lg border-emerald-300 text-emerald-800 dark:border-emerald-800 dark:text-emerald-200"
                      >
                        {isSendingWaApi ? 'Enviando...' : 'Disparar API Agora'}
                      </Button>
                    )}
                  </div>

                  {waLogs.length === 0 ? (
                    <p className="text-[11px] text-slate-500">Nenhum envio automático registrado nesta OS.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {waLogs.map(log => (
                        <div
                          key={log.id}
                          className="p-2 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-emerald-200/60 dark:border-slate-800 text-[11px] flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-slate-800 dark:text-slate-100">{log.event_type}</span>
                            <span className="text-[10px] text-slate-400 ml-1.5 font-mono">
                              {formatDateTime(log.created_at)}
                            </span>
                            {log.error_message && (
                              <div className="text-[10px] text-rose-600 dark:text-rose-400 truncate">
                                {log.error_message}
                              </div>
                            )}
                          </div>
                          <Badge className="text-[9.5px] font-bold shrink-0">
                            {log.status}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Photo Lightbox */}
      {lightboxPhoto && isSafeImageDataUrl(lightboxPhoto.url) && (
        <div
          onClick={e => {
            e.stopPropagation();
            setLightboxPhoto(null);
          }}
          className="fixed inset-0 z-[60] bg-black/85 flex flex-col items-center justify-center p-4 animate-in fade-in duration-150"
        >
          <button
            type="button"
            onClick={() => setLightboxPhoto(null)}
            aria-label="Fechar foto"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxPhoto.url}
            alt={lightboxPhoto.caption || 'Foto ampliada'}
            onClick={e => e.stopPropagation()}
            className="max-w-full max-h-[82vh] rounded-xl object-contain shadow-2xl"
          />
          {lightboxPhoto.caption && (
            <p className="mt-3 text-xs text-slate-200 font-medium">{lightboxPhoto.caption}</p>
          )}
        </div>
      )}
    </div>
  );
}

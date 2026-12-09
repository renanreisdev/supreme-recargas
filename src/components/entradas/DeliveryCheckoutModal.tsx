'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  CheckCircle,
  X,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Gift,
  Wrench,
  Banknote,
  PlusCircle,
  StickyNote,
  Package,
  Check
} from 'lucide-react';
import { ServiceOrder, PaymentMethod, Profile, Company } from '@/types';
import { AppStore } from '@/lib/store';
import { dispatchOrderPrint } from '@/lib/direct-print';
import { dispatchWhatsAppOfficialOrderNotification } from '@/lib/whatsapp-official';
import { formatCurrency, getStatusBadgeConfig } from '@/lib/utils';
import { buildDeliveryOrderBreakdown, extractShortVerdictLabel } from '@/lib/delivery-summary';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { DialogModal, DialogModalProps } from '@/components/ui/dialog-modal';
import { ItemServicesPanel } from '@/components/os/ItemServicesPanel';
import { toast } from '@/lib/toast';
import { useEscapeKey } from '@/lib/use-escape-key';
import { useUserUiPreferences } from '@/lib/use-user-shortcuts';
import { formatShortcutForDisplay } from '@/lib/user-ui-preferences';

export interface DeliveryCheckoutModalProps {
  order: ServiceOrder | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  currentUser: Profile | null;
  canAllowZeroValue: boolean;
  canApplyDiscount: boolean;
  canAdjustItemServices?: boolean;
  autoPrintOnDelivery?: boolean;
  printDeliveryCopies?: number;
  company?: Company;
}

const EXTERNAL_PAYMENT_METHOD_OPTIONS: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'PIX', label: 'PIX' },
  { value: 'DINHEIRO', label: 'Dinheiro' },
  { value: 'CARTAO_DEBITO', label: 'Débito' },
  { value: 'CARTAO_CREDITO', label: 'Crédito' },
  { value: 'A_PRAZO', label: 'A Prazo' },
  { value: 'ISENTO', label: 'Isento' }
];

const STAGE_PILL_CLASSES: Record<string, string> = {
  emerald: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60',
  rose: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/60',
  amber: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60',
  purple: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800/60',
  blue: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/60',
  teal: 'bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800/60',
  slate: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
};

export function DeliveryCheckoutModal({
  order,
  isOpen,
  onClose,
  onSuccess,
  currentUser,
  canAllowZeroValue,
  canApplyDiscount,
  canAdjustItemServices = false,
  autoPrintOnDelivery = false,
  printDeliveryCopies = 1,
  company
}: DeliveryCheckoutModalProps) {
  const [activeOrder, setActiveOrder] = useState<ServiceOrder | null>(order);
  const [receiverName, setReceiverName] = useState('');
  const [receiverDoc, setReceiverDoc] = useState('');
  const [receiverRelation, setReceiverRelation] = useState('Próprio Cliente');
  const [payments, setPayments] = useState<Array<{ id: string; method: PaymentMethod; amount: number }>>([]);
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [extraSurcharge, setExtraSurcharge] = useState<number>(0);
  const [extraSurchargeLabel, setExtraSurchargeLabel] = useState('');
  const [showExtraSurchargeBox, setShowExtraSurchargeBox] = useState(false);
  const [useExternalPayment, setUseExternalPayment] = useState(false);
  const [externalPaymentMethod, setExternalPaymentMethod] = useState<PaymentMethod | ''>('');
  const [externalSplitMode, setExternalSplitMode] = useState(false);
  const [externalSplitPayments, setExternalSplitPayments] = useState<Array<{ id: string; method: PaymentMethod; amount: number }>>([]);
  const [externalPaymentError, setExternalPaymentError] = useState('');
  const [nfceNumber, setNfceNumber] = useState('');
  const [showServicesAdjuster, setShowServicesAdjuster] = useState(false);
  const [customPriceDrafts, setCustomPriceDrafts] = useState<Record<string, string>>({});
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('DINHEIRO');
  const formRef = useRef<HTMLFormElement | null>(null);
  const nfceInputRef = useRef<HTMLInputElement | null>(null);
  const { uiPrefs } = useUserUiPreferences();

  // Zero Value Delivery Justification State
  const [showZeroValueModal, setShowZeroValueModal] = useState(false);
  const [zeroValueReason, setZeroValueReason] = useState('');

  // Dialog Modal for warnings and confirmations
  const [dialogModal, setDialogModal] = useState<DialogModalProps | null>(null);

  useEscapeKey(isOpen, () => {
    if (dialogModal?.isOpen) {
      setDialogModal(null);
    } else if (showZeroValueModal) {
      setShowZeroValueModal(false);
    } else {
      onClose();
    }
  });

  useEffect(() => {
    if (order && isOpen) {
      setActiveOrder(order);
      setReceiverName(order.customer?.name || '');
      setReceiverDoc(order.customer?.document || '');
      setReceiverRelation('Próprio Cliente');
      setDeliveryNotes('');
      setExtraSurcharge(0);
      setExtraSurchargeLabel('');
      setShowExtraSurchargeBox(false);
      setUseExternalPayment(Boolean(AppStore.getSettings(order.tenant_id).external_payment_mode));
      setExternalPaymentMethod('');
      setExternalSplitMode(false);
      setExternalSplitPayments([]);
      setExternalPaymentError('');
      setNfceNumber('');
      setShowServicesAdjuster(false);
      setCustomPriceDrafts({});
      setRefundMethod('DINHEIRO');
      setShowZeroValueModal(false);
      setZeroValueReason('');

      const remainingToPay = Math.max(0, order.total_amount - (order.paid_amount || 0));
      setPayments([
        {
          id: `pay-${Date.now()}-1`,
          method: 'PIX',
          amount: remainingToPay > 0 ? remainingToPay : 0
        }
      ]);
    }
  }, [order?.id, isOpen]);

  const currentOrder = activeOrder || order;
  if (!isOpen || !currentOrder) return null;

  const companySettings = AppStore.getSettings(currentOrder.tenant_id);
  const externalPaymentEnabled = Boolean(companySettings.external_payment_mode);
  const requireNfceOnExternalDelivery = Boolean(companySettings.require_nfce_on_external_delivery);
  const externalPaymentMethodMode = companySettings.external_payment_method_mode || 'NONE';

  const catalogServices = AppStore.getServices(currentOrder.tenant_id);
  const workflowStates = AppStore.getWorkflowStates(currentOrder.tenant_id);
  const breakdown = buildDeliveryOrderBreakdown(currentOrder, catalogServices, workflowStates);

  const orderStatusBadge = getStatusBadgeConfig(currentOrder.status);
  const safeExtraSurcharge = Math.max(0, Number(extraSurcharge) || 0);
  const effectiveTotal = Math.max(0, (Number(currentOrder.total_amount) || 0) + safeExtraSurcharge);
  const paidAlready = Number(currentOrder.paid_amount) || 0;
  const overpaymentAmount = Math.max(0, paidAlready - effectiveTotal);
  const modalRemainingToPay = Math.max(0, effectiveTotal - paidAlready);
  const isFullyPaid = modalRemainingToPay <= 0;
  const totalPaidSum = payments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
  const diff = totalPaidSum - modalRemainingToPay;
  const liveChange = diff > 0 ? diff : 0;
  const liveRemaining = diff < 0 ? Math.abs(diff) : 0;

  const handleExtraSurchargeChange = (rawValue: string) => {
    const nextVal = Math.max(0, parseFloat(rawValue) || 0);
    setExtraSurcharge(nextVal);
    const nextRemaining = Math.max(0, (Number(currentOrder.total_amount) || 0) + nextVal - paidAlready);
    setPayments(prev => {
      if (prev.length === 1) {
        return [{ ...prev[0], amount: nextRemaining }];
      }
      if (prev.length === 0 && nextRemaining > 0) {
        return [{ id: `pay-${Date.now()}-1`, method: 'PIX', amount: nextRemaining }];
      }
      return prev;
    });
  };

  const handleOrderAdjustedInModal = (updated: ServiceOrder) => {
    setActiveOrder({ ...updated, items: [...(updated.items || [])] });
    const newRemaining = Math.max(0, updated.total_amount + safeExtraSurcharge - (updated.paid_amount || 0));
    setPayments(prev =>
      prev.length === 1
        ? [{ ...prev[0], amount: newRemaining }]
        : prev
    );
    onSuccess();
  };

  const handleRegisterOverpaymentRefund = () => {
    if (overpaymentAmount <= 0) return;
    try {
      const updated = AppStore.registerOrderOverpaymentRefund(
        currentOrder.id,
        overpaymentAmount,
        refundMethod,
        currentUser?.full_name || 'Atendente',
        currentUser?.id
      );
      handleOrderAdjustedInModal(updated);
      toast.success(`Devolução de ${formatCurrency(overpaymentAmount)} registrada no caixa (${refundMethod})!`);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao registrar devolução no caixa.');
    }
  };

  const handleCommitCustomServicePrice = (itemServiceId: string, rawVal: string) => {
    const normalized = rawVal.replace(',', '.').trim();
    const parsed = normalized === '' ? 0 : parseFloat(normalized);
    if (!Number.isFinite(parsed) || parsed < 0) {
      toast.warning('Informe um valor válido igual ou maior que zero.');
      return;
    }

    try {
      const updated = AppStore.updateOrderItemServicePrice(
        currentOrder.id,
        itemServiceId,
        parsed,
        currentUser?.full_name || 'Atendente'
      );
      handleOrderAdjustedInModal(updated);
      setCustomPriceDrafts(prev => {
        const next = { ...prev };
        delete next[itemServiceId];
        return next;
      });
      toast.success(`Valor do serviço atualizado para ${formatCurrency(parsed)}!`);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao atualizar valor do serviço.');
    }
  };

  const handleToggleCourtesyInModal = (itemServiceId: string, nextCourtesy: boolean) => {
    try {
      const updated = AppStore.toggleOrderItemServiceCourtesy(
        currentOrder.id,
        itemServiceId,
        nextCourtesy,
        currentUser?.full_name || 'Atendente'
      );
      setActiveOrder({ ...updated, items: [...(updated.items || [])] });
      const newRemaining = Math.max(0, updated.total_amount + safeExtraSurcharge - (updated.paid_amount || 0));
      setPayments(prev =>
        prev.length === 1
          ? [{ ...prev[0], amount: newRemaining }]
          : prev
      );
      toast.success(nextCourtesy ? 'Cortesia aplicada ao serviço (R$ 0,00).' : 'Cortesia removida; valor padrão restaurado.');
      onSuccess();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao atualizar cortesia do serviço.');
    }
  };

  const handleAddPaymentLine = () => {
    const currentPaidSum = payments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
    const orderRemaining = Math.max(0, currentOrder.total_amount + safeExtraSurcharge - (currentOrder.paid_amount || 0));
    const stillDue = Math.max(0, orderRemaining - currentPaidSum);

    setPayments([
      ...payments,
      {
        id: `pay-${Date.now()}-${payments.length + 1}`,
        method: 'DINHEIRO',
        amount: stillDue
      }
    ]);
  };

  const handleRemovePaymentLine = (id: string) => {
    if (payments.length <= 1) return;
    setPayments(payments.filter(p => p.id !== id));
  };

  const handleUpdatePaymentLine = (id: string, field: 'method' | 'amount', value: any) => {
    setPayments(payments.map(p => {
      if (p.id === id) {
        return {
          ...p,
          [field]: field === 'amount' ? (Number(value) || 0) : value
        };
      }
      return p;
    }));
  };

  const handleToggleExternalSplitMode = () => {
    setExternalPaymentError('');
    if (!externalSplitMode) {
      setExternalSplitMode(true);
      setExternalSplitPayments([
        {
          id: `ext-pay-${Date.now()}-1`,
          method: externalPaymentMethod || 'PIX',
          amount: modalRemainingToPay > 0 ? modalRemainingToPay : 0
        }
      ]);
    } else {
      setExternalSplitMode(false);
    }
  };

  const handleAddExternalSplitLine = () => {
    setExternalPaymentError('');
    const currentSum = externalSplitPayments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
    const stillDue = Math.max(0, modalRemainingToPay - currentSum);
    setExternalSplitPayments(prev => [
      ...prev,
      {
        id: `ext-pay-${Date.now()}-${prev.length + 1}`,
        method: 'DINHEIRO',
        amount: stillDue
      }
    ]);
  };

  const handleRemoveExternalSplitLine = (id: string) => {
    if (externalSplitPayments.length <= 1) return;
    setExternalPaymentError('');
    setExternalSplitPayments(prev => prev.filter(p => p.id !== id));
  };

  const handleUpdateExternalSplitLine = (id: string, field: 'method' | 'amount', value: string) => {
    setExternalPaymentError('');
    setExternalSplitPayments(prev =>
      prev.map(p =>
        p.id === id
          ? { ...p, [field]: field === 'amount' ? (Number(value) || 0) : (value as PaymentMethod) }
          : p
      )
    );
  };

  const executeDelivery = (options: {
    applyDiscount: number;
    isZeroValue?: boolean;
    externalPaymentConfirmed?: boolean;
    externalRecordedPayments?: Array<{ payment_method: PaymentMethod; amount: number }>;
    customNotes?: string;
  }) => {
    try {
      const deliveredId = currentOrder.id;
      const orderNum = currentOrder.order_number;

      const deliveredOrder = AppStore.deliverServiceOrder(deliveredId, {
        receiver_name: receiverName.trim(),
        receiver_document: receiverDoc.trim(),
        receiver_relation: receiverRelation,
        notes: options.customNotes || deliveryNotes,
        payments: (options.isZeroValue || modalRemainingToPay <= 0)
          ? []
          : options.externalPaymentConfirmed
            ? (options.externalRecordedPayments || [])
            : payments.filter(p => Number(p.amount) > 0).map(p => ({ payment_method: p.method, amount: Number(p.amount) })),
        apply_discount: options.applyDiscount,
        apply_surcharge: safeExtraSurcharge > 0 ? safeExtraSurcharge : undefined,
        surcharge_label: extraSurchargeLabel.trim() || undefined,
        is_zero_value: options.isZeroValue,
        external_payment_confirmed: options.externalPaymentConfirmed,
        nfce_number: nfceNumber.trim() || undefined
      }, currentUser?.full_name || 'Atendente', currentUser?.id);

      toast.success(`Baixa e entrega da OS #${orderNum} concluída com sucesso!`);
      onSuccess();
      onClose();

      const resolvedCompany =
        company ||
        AppStore.getCompany(currentOrder.tenant_id) ||
        ({ id: currentOrder.tenant_id, trade_name: 'Agil OS', corporate_name: 'Agil OS', cnpj: '', phone: '', email: '', is_active: true, created_at: '', updated_at: '' } as Company);

      void dispatchWhatsAppOfficialOrderNotification({
        tenantId: currentOrder.tenant_id,
        companyName: resolvedCompany.trade_name || 'Agil OS',
        order: deliveredOrder,
        eventType: 'ORDER_DELIVERED'
      });

      if (autoPrintOnDelivery && printDeliveryCopies !== 0) {
        const latestSettings = AppStore.getSettings(currentOrder.tenant_id);
        const copies = (printDeliveryCopies === 2 ? 2 : 1) as 1 | 2;
        void dispatchOrderPrint(deliveredOrder, resolvedCompany, latestSettings, {
          docType: 'delivery',
          copies,
          trigger: 'auto'
        });
      }
    } catch (err: any) {
      toast.error(err?.message || 'Ocorreu um erro inesperado ao salvar a entrega.');
    }
  };

  const handleRegisterDelivery = (e: React.FormEvent) => {
    e.preventDefault();

    if (externalPaymentEnabled && useExternalPayment && modalRemainingToPay > 0) {
      if (requireNfceOnExternalDelivery && !nfceNumber.trim()) {
        toast.warning('Informe o número da NFC-e para concluir a baixa desta OS.');
        nfceInputRef.current?.focus();
        return;
      }

      let recordedExternalPayments: Array<{ payment_method: PaymentMethod; amount: number }> = [];
      if (externalPaymentMethodMode !== 'NONE') {
        if (externalSplitMode) {
          const validLines = externalSplitPayments.filter(p => Number(p.amount) > 0);
          if (externalPaymentMethodMode === 'REQUIRED' && validLines.length === 0) {
            const msg = 'Selecione ao menos uma forma de pagamento para concluir a baixa.';
            setExternalPaymentError(msg);
            toast.warning(msg);
            return;
          }
          if (validLines.length > 0) {
            const splitSum = validLines.reduce((acc, p) => acc + Number(p.amount), 0);
            if (Math.abs(splitSum - modalRemainingToPay) > 0.01) {
              const msg = `A soma das formas anotadas deve corresponder ao saldo de ${formatCurrency(modalRemainingToPay)}.`;
              setExternalPaymentError(msg);
              toast.warning(msg);
              return;
            }
            recordedExternalPayments = validLines.map(p => ({
              payment_method: p.method,
              amount: Number(p.amount)
            }));
          }
        } else if (externalPaymentMethod) {
          recordedExternalPayments = [
            { payment_method: externalPaymentMethod, amount: modalRemainingToPay }
          ];
        } else if (externalPaymentMethodMode === 'REQUIRED') {
          const msg = 'Selecione a forma de pagamento para concluir a baixa desta OS.';
          setExternalPaymentError(msg);
          toast.warning(msg);
          return;
        }
      }

      executeDelivery({
        applyDiscount: 0,
        externalPaymentConfirmed: true,
        externalRecordedPayments: recordedExternalPayments,
        customNotes: deliveryNotes
      });
      return;
    }

    // Cenário 1: Valor Zerado (totalPaidSum === 0) e ainda existe saldo a pagar
    if (modalRemainingToPay > 0 && totalPaidSum === 0) {
      if (!canAllowZeroValue) {
        setDialogModal({
          isOpen: true,
          type: 'warning',
          title: 'Permissão Insuficiente',
          subtitle: 'Baixa com valor zerado não autorizada',
          message: 'Seu perfil de usuário não possui a permissão "Dar Baixa com Valor Zerado" (cortesia/isenção total). Solicite autorização a um administrador do sistema.',
          isAlertOnly: true,
          confirmLabel: 'Entendido',
          onConfirm: () => setDialogModal(null)
        });
        return;
      }

      setZeroValueReason('');
      setShowZeroValueModal(true);
      return;
    }

    // Cenário 2: Valor Pago Menor que o Total (0 < totalPaidSum < modalRemainingToPay)
    if (modalRemainingToPay > 0 && totalPaidSum > 0 && totalPaidSum < modalRemainingToPay) {
      const discountAmount = modalRemainingToPay - totalPaidSum;
      const discountPercent = (discountAmount / modalRemainingToPay) * 100;
      const userMaxDiscountPercent = currentUser ? AppStore.getUserMaxDiscountPercent(currentUser.id) : 0;

      if (!canApplyDiscount) {
        setDialogModal({
          isOpen: true,
          type: 'warning',
          title: 'Permissão Insuficiente',
          subtitle: 'Concessão de desconto não autorizada',
          message: `O valor pago (${formatCurrency(totalPaidSum)}) é menor que o saldo (${formatCurrency(modalRemainingToPay)}). Seu perfil não possui permissão para conceder descontos na baixa.`,
          isAlertOnly: true,
          confirmLabel: 'Entendido',
          onConfirm: () => setDialogModal(null)
        });
        return;
      }

      if (discountPercent > userMaxDiscountPercent) {
        setDialogModal({
          isOpen: true,
          type: 'warning',
          title: 'Limite de Desconto Excedido',
          subtitle: `Limite autorizado: ${userMaxDiscountPercent}% • Solicitado: ${discountPercent.toFixed(1)}%`,
          message: `O desconto de ${formatCurrency(discountAmount)} (${discountPercent.toFixed(1)}%) ultrapassa o limite máximo permitido de ${userMaxDiscountPercent}% para o seu usuário. Solicite autorização de um administrador.`,
          isAlertOnly: true,
          confirmLabel: 'Entendido',
          onConfirm: () => setDialogModal(null)
        });
        return;
      }

      setDialogModal({
        isOpen: true,
        type: 'warning',
        title: `Conceder Desconto de ${formatCurrency(discountAmount)}?`,
        subtitle: `Valor pago: ${formatCurrency(totalPaidSum)} • Saldo: ${formatCurrency(modalRemainingToPay)} (${discountPercent.toFixed(1)}% de desconto)`,
        message: `O valor pago (${formatCurrency(totalPaidSum)}) é menor que o total da comanda (${formatCurrency(modalRemainingToPay)}). Deseja aplicar a diferença de ${formatCurrency(discountAmount)} como desconto financeiro e liquidar a comanda?`,
        confirmLabel: 'Sim, Conceder Desconto e Liquidar',
        cancelLabel: 'Cancelar',
        onCancel: () => setDialogModal(null),
        onConfirm: () => {
          setDialogModal(null);
          executeDelivery({
            applyDiscount: discountAmount,
            customNotes: deliveryNotes
          });
        }
      });
      return;
    }

    // Cenário 3: Pagamento integral ou superior
    executeDelivery({
      applyDiscount: 0,
      customNotes: deliveryNotes
    });
  };

  const handleConfirmZeroValueDelivery = (e: React.FormEvent) => {
    e.preventDefault();

    if (zeroValueReason.trim().length < 10) {
      setDialogModal({
        isOpen: true,
        type: 'warning',
        title: 'Motivo Insuficiente',
        subtitle: 'Mínimo de 10 caracteres obrigatório',
        message: 'Por favor, escreva uma justificativa com no mínimo 10 caracteres explicando o motivo da baixa com valor zerado.',
        isAlertOnly: true,
        confirmLabel: 'Entendido',
        onConfirm: () => setDialogModal(null)
      });
      return;
    }

    const combinedNotes = `[BAIXA ZERADA / CORTESIA]: ${zeroValueReason.trim()}${deliveryNotes.trim() ? ` | ${deliveryNotes.trim()}` : ''}`;
    executeDelivery({
      applyDiscount: modalRemainingToPay,
      isZeroValue: true,
      customNotes: combinedNotes
    });
  };

  const existingSurcharge = Number(currentOrder.surcharge_amount) || 0;
  const totalSurchargeCombined = existingSurcharge + safeExtraSurcharge;

  return (
    <>
      {dialogModal && <DialogModal {...dialogModal} />}

      {/* Main Delivery Modal — Version 1 Two-Column Split Checkout */}
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/65 backdrop-blur-sm animate-in fade-in-0 duration-150">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
          {/* Fixed Header */}
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
                <h3 className="font-extrabold text-base sm:text-lg text-slate-900 dark:text-white tracking-tight">
                  Entrega &amp; Baixa da OS #{currentOrder.order_number}
                </h3>
                <Badge className={`${orderStatusBadge.className} text-[10px] font-bold px-2 py-0.5`}>
                  {orderStatusBadge.label}
                </Badge>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                Cliente: <strong className="text-slate-700 dark:text-slate-200">{currentOrder.customer?.name || 'Cliente'}</strong>
                {currentOrder.customer?.phone ? ` • ${currentOrder.customer.phone}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar janela de baixa"
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form ref={formRef} onSubmit={handleRegisterDelivery} className="flex flex-col flex-1 min-h-0">
            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Prominent Order Observations Banner */}
              {currentOrder.notes?.trim() && (
                <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300/80 dark:border-amber-800/70 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2.5">
                  <StickyNote className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <p className="whitespace-pre-line break-words leading-snug">
                    <strong className="font-bold text-amber-900 dark:text-amber-300">Obs. da Comanda:</strong>{' '}
                    {currentOrder.notes.trim()}
                  </p>
                </div>
              )}

              {/* Overpayment Refund Box (when customer prepaid more than new OS total) */}
              {overpaymentAmount > 0 && (
                <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-2.5">
                  <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-extrabold">
                        Devolução / Crédito ao Cliente: {formatCurrency(overpaymentAmount)}
                      </div>
                      <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90">
                        O cliente já pagou {formatCurrency(currentOrder.paid_amount)} adiantado, mas após os ajustes o total ficou em {formatCurrency(currentOrder.total_amount)}.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={refundMethod}
                      onChange={e => setRefundMethod(e.target.value as PaymentMethod)}
                      className="h-8 text-xs rounded-xl w-36 bg-white dark:bg-slate-900"
                    >
                      <option value="DINHEIRO">Dinheiro</option>
                      <option value="PIX">PIX</option>
                    </Select>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleRegisterOverpaymentRefund}
                      className="h-8 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs gap-1.5"
                    >
                      <Banknote className="w-3.5 h-3.5" />
                      <span>Registrar Devolução no Caixa ({formatCurrency(overpaymentAmount)})</span>
                    </Button>
                  </div>
                </div>
              )}

              {/* Two-Column Split Layout */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* LEFT COLUMN: Items, Status, Verdicts & Services Breakdown */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Package className="w-4 h-4 text-emerald-600" />
                      <span>
                        Itens &amp; Serviços da OS ({breakdown.items.length} {breakdown.items.length === 1 ? 'item' : 'itens'})
                      </span>
                    </h4>

                    {canAdjustItemServices && breakdown.items.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowServicesAdjuster(v => !v)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
                      >
                        <Wrench className="w-3 h-3 text-emerald-600" />
                        <span>{showServicesAdjuster ? 'Concluir ajustes' : 'Ajustar serviços'}</span>
                      </button>
                    )}
                  </div>

                  {breakdown.items.length === 0 ? (
                    <div className="p-4 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 text-center">
                      Nenhum item vinculado a esta Ordem de Serviço.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {breakdown.items.map((itemView, idx) => {
                        const rawItem = (currentOrder.items || [])[idx];
                        const pillStyle = STAGE_PILL_CLASSES[itemView.stageColor] || STAGE_PILL_CLASSES.slate;
                        return (
                          <div
                            key={itemView.id}
                            className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-950/60 overflow-hidden shadow-xs"
                          >
                            {/* Item Header */}
                            <div className="px-3.5 py-2.5 bg-slate-50/70 dark:bg-slate-900/70 border-b border-slate-100 dark:border-slate-800/80">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                  <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
                                    {itemView.modelName}
                                  </span>
                                  {itemView.identifier && (
                                    <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                      #{itemView.identifier}
                                    </span>
                                  )}
                                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${pillStyle}`}>
                                    {itemView.stageLabel}
                                  </span>
                                </div>
                              </div>
                              {itemView.verdict && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  Parecer: <span className="font-semibold text-slate-700 dark:text-slate-300">{itemView.verdict}</span>
                                </p>
                              )}
                            </div>

                            {/* Services List or Inline Adjuster */}
                            {showServicesAdjuster && canAdjustItemServices && rawItem ? (
                              <div className="p-2.5">
                                <ItemServicesPanel
                                  orderId={currentOrder.id}
                                  item={rawItem}
                                  tenantId={currentOrder.tenant_id}
                                  canAdjust={canAdjustItemServices}
                                  currentUserName={currentUser?.full_name || 'Atendente'}
                                  technicianId={rawItem.assigned_technician_id}
                                  onUpdated={({ order: updatedOrder }) => handleOrderAdjustedInModal(updatedOrder)}
                                />
                              </div>
                            ) : (
                              <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                                {itemView.services.length === 0 ? (
                                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                                    <span className="text-slate-700 dark:text-slate-300 font-medium">Serviço / Atendimento</span>
                                    <span className="font-bold text-slate-900 dark:text-white">
                                      {formatCurrency(itemView.itemChargedTotal)}
                                    </span>
                                  </div>
                                ) : (
                                  itemView.services.map(srv => (
                                    <div
                                      key={srv.id}
                                      className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                                    >
                                      <span
                                        className={`min-w-0 truncate font-medium ${
                                          srv.kind === 'CANCELLED'
                                            ? 'line-through text-slate-400'
                                            : 'text-slate-700 dark:text-slate-200'
                                        }`}
                                      >
                                        {srv.name}
                                        {srv.quantity > 1 ? ` (x${srv.quantity})` : ''}
                                      </span>

                                      <div className="flex items-center gap-2 shrink-0">
                                        {srv.kind === 'VERDICT_WAIVED' && (
                                          <>
                                            <span className="text-[11px] text-slate-400 line-through">
                                              {formatCurrency(srv.grossAmount)}
                                            </span>
                                            <span
                                              title={`Isento pelo parecer técnico: ${srv.waivedByVerdict}`}
                                              className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/60"
                                            >
                                              ISENTO ({extractShortVerdictLabel(srv.waivedByVerdict)}) • R$ 0,00
                                            </span>
                                          </>
                                        )}

                                        {srv.kind === 'COURTESY' && (
                                          <>
                                            <span className="text-[11px] text-slate-400 line-through">
                                              {formatCurrency(srv.grossAmount)}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => handleToggleCourtesyInModal(srv.id, false)}
                                              title="Clique para remover cortesia e cobrar valor padrão"
                                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200/80 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800 transition-colors"
                                            >
                                              <Gift className="w-3 h-3" />
                                              <span>CORTESIA • R$ 0,00</span>
                                            </button>
                                          </>
                                        )}

                                        {srv.kind === 'CANCELLED' && (
                                          <>
                                            <span className="text-[11px] text-slate-400 line-through">
                                              {formatCurrency(srv.grossAmount)}
                                            </span>
                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700">
                                              CANCELADO • R$ 0,00
                                            </span>
                                          </>
                                        )}

                                        {srv.kind === 'CHARGED' && (
                                          <>
                                            {srv.allowCustomPriceEdit ? (
                                              <div className="flex items-center gap-1.5">
                                                {srv.finalAmount === 0 && (
                                                  <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[9px] font-bold">
                                                    Definir valor
                                                  </span>
                                                )}
                                                <div className="relative flex items-center">
                                                  <span className="absolute left-2 text-[10px] font-bold text-slate-400 pointer-events-none">
                                                    R$
                                                  </span>
                                                  <input
                                                    type="number"
                                                    min="0"
                                                    step="0.50"
                                                    value={customPriceDrafts[srv.id] ?? srv.unitPrice.toFixed(2)}
                                                    onChange={e =>
                                                      setCustomPriceDrafts(prev => ({
                                                        ...prev,
                                                        [srv.id]: e.target.value
                                                      }))
                                                    }
                                                    onKeyDown={e => {
                                                      if (e.key === 'Enter') {
                                                        e.preventDefault();
                                                        e.stopPropagation();
                                                        handleCommitCustomServicePrice(
                                                          srv.id,
                                                          customPriceDrafts[srv.id] ?? srv.unitPrice.toFixed(2)
                                                        );
                                                      }
                                                    }}
                                                    onBlur={() => {
                                                      const draft = customPriceDrafts[srv.id];
                                                      if (draft !== undefined) {
                                                        const parsed = parseFloat(draft.replace(',', '.'));
                                                        if (Number.isFinite(parsed) && Math.abs(parsed - srv.unitPrice) >= 0.005) {
                                                          handleCommitCustomServicePrice(srv.id, draft);
                                                        } else {
                                                          setCustomPriceDrafts(prev => {
                                                            const next = { ...prev };
                                                            delete next[srv.id];
                                                            return next;
                                                          });
                                                        }
                                                      }
                                                    }}
                                                    aria-label={`Valor de ${srv.name}`}
                                                    className="w-24 h-7 pl-6 pr-2 text-xs font-mono font-bold text-right rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500/30"
                                                  />
                                                </div>
                                                {customPriceDrafts[srv.id] !== undefined && (
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      handleCommitCustomServicePrice(srv.id, customPriceDrafts[srv.id])
                                                    }
                                                    title="Aplicar novo valor do serviço"
                                                    className="h-7 px-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-bold inline-flex items-center gap-0.5 transition-colors"
                                                  >
                                                    <Check className="w-3 h-3" />
                                                    <span>OK</span>
                                                  </button>
                                                )}
                                              </div>
                                            ) : (
                                              <span className="font-bold text-slate-900 dark:text-white">
                                                {formatCurrency(srv.finalAmount)}
                                              </span>
                                            )}
                                            {srv.allowCourtesyToggle && (
                                              <button
                                                type="button"
                                                onClick={() => handleToggleCourtesyInModal(srv.id, true)}
                                                title="Conceder cortesia (zerar valor deste serviço)"
                                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 hover:border-amber-400 hover:text-amber-700 dark:hover:text-amber-300 transition-colors"
                                              >
                                                <Gift className="w-3 h-3 text-amber-600" />
                                                <span>Cortesia</span>
                                              </button>
                                            )}
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* RIGHT COLUMN: Summary, Receiver Info & Payment */}
                <div className="lg:col-span-5 space-y-3.5">
                  <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                    Retirada &amp; Pagamento
                  </h4>

                  {/* Highlight Financial Summary Card */}
                  <div className="p-3.5 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
                      <span className="font-semibold">Total da OS:</span>
                      <span className="font-bold text-slate-900 dark:text-white">{formatCurrency(effectiveTotal)}</span>
                    </div>
                    {totalSurchargeCombined > 0 && (
                      <div className="text-[10px] text-amber-700 dark:text-amber-300 font-semibold text-right">
                        (inclui +{formatCurrency(totalSurchargeCombined)} de taxa extra)
                      </div>
                    )}
                    <div className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
                      <span className="font-semibold">Já pago:</span>
                      <span className="font-bold text-slate-900 dark:text-white">{formatCurrency(paidAlready)}</span>
                    </div>
                    <div className="pt-2 mt-1 border-t border-emerald-200/80 dark:border-emerald-800/60 flex items-center justify-between">
                      <span className="text-xs sm:text-sm font-extrabold text-emerald-900 dark:text-emerald-200">
                        A Receber:
                      </span>
                      <span className="text-lg font-black text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(modalRemainingToPay)}
                      </span>
                    </div>
                  </div>

                  {/* Receiver Info */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center mb-1">
                        <span>Nome do Recebedor</span>
                        <span className="text-red-500 font-bold ml-1">*</span>
                      </label>
                      <Input
                        required
                        placeholder="Quem está retirando..."
                        value={receiverName}
                        onChange={e => setReceiverName(e.target.value)}
                        className="h-9 text-xs rounded-xl"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                        Relação
                      </label>
                      <Select
                        value={receiverRelation}
                        onChange={e => setReceiverRelation(e.target.value)}
                        className="h-9 text-xs rounded-xl"
                      >
                        <option value="Próprio Cliente">Próprio Cliente</option>
                        <option value="Funcionário / Portador">Funcionário / Portador</option>
                        <option value="Familiar">Familiar</option>
                        <option value="Outro">Outro</option>
                      </Select>
                    </div>
                  </div>

                  {/* Payment Area */}
                  {isFullyPaid ? (
                    <div className="p-3.5 bg-emerald-50/70 dark:bg-emerald-950/25 rounded-2xl border border-emerald-200 dark:border-emerald-900/60 space-y-1">
                      <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-200">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>
                          {effectiveTotal === 0
                            ? 'OS Isenta / Cortesia (R$ 0,00)'
                            : 'OS já quitada — nenhum pagamento pendente'}
                        </span>
                      </div>
                      <p className="text-[11px] text-emerald-700/85 dark:text-emerald-300/85">
                        Confira o recebedor e clique em &quot;Confirmar Baixa &amp; Entregar&quot;.
                      </p>
                    </div>
                  ) : externalPaymentEnabled && useExternalPayment ? (
                    <div className="p-3.5 bg-sky-50/90 dark:bg-sky-950/30 rounded-2xl border border-sky-200 dark:border-sky-900/60 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-sky-900 dark:text-sky-200">
                          <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0" />
                          <span>Baixa Operacional (Outro PDV)</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setUseExternalPayment(false)}
                          className="text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:underline shrink-0"
                        >
                          Informar pagamento aqui
                        </button>
                      </div>
                      <p className="text-[11px] text-sky-800/85 dark:text-sky-300/85">
                        Recebimento de {formatCurrency(effectiveTotal)} controlado fora do AgilOS.
                      </p>

                      {externalPaymentMethodMode !== 'NONE' && (
                        <div className="pt-2 border-t border-sky-200/80 dark:border-sky-800/60 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] font-bold text-sky-950 dark:text-sky-100">
                                Forma de Pagamento (Relatórios)
                                {externalPaymentMethodMode === 'REQUIRED' && (
                                  <span className="text-red-500 font-bold ml-1">*</span>
                                )}
                              </span>
                              <span
                                className={`text-[9.5px] px-1.5 py-0.5 rounded font-bold ${
                                  externalPaymentMethodMode === 'REQUIRED'
                                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                    : 'bg-sky-100 text-sky-700 dark:bg-sky-900/60 dark:text-sky-300'
                                }`}
                              >
                                {externalPaymentMethodMode === 'REQUIRED' ? 'Obrigatório' : 'Opcional'}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={handleToggleExternalSplitMode}
                              className="text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:underline shrink-0"
                            >
                              {externalSplitMode ? 'Forma única' : '+ Dividir pagamento'}
                            </button>
                          </div>

                          {externalSplitMode ? (
                            <div className="space-y-2">
                              {externalSplitPayments.map(p => (
                                <div key={p.id} className="flex items-center gap-2">
                                  <Select
                                    value={p.method}
                                    onChange={e => handleUpdateExternalSplitLine(p.id, 'method', e.target.value)}
                                    className="h-8 text-xs rounded-xl flex-1 bg-white dark:bg-slate-900 border-sky-300 dark:border-sky-800"
                                  >
                                    {EXTERNAL_PAYMENT_METHOD_OPTIONS.map(opt => (
                                      <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </Select>
                                  <Input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder="Valor"
                                    value={p.amount || ''}
                                    onChange={e => handleUpdateExternalSplitLine(p.id, 'amount', e.target.value)}
                                    className="h-8 text-xs rounded-xl w-24 text-right font-bold bg-white dark:bg-slate-900 border-sky-300 dark:border-sky-800"
                                  />
                                  {externalSplitPayments.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveExternalSplitLine(p.id)}
                                      className="text-rose-500 hover:text-rose-700 p-1"
                                      title="Remover linha"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              ))}
                              <div className="flex items-center justify-between text-[11px]">
                                <button
                                  type="button"
                                  onClick={handleAddExternalSplitLine}
                                  className="font-bold text-sky-700 dark:text-sky-300 hover:underline"
                                >
                                  + Adicionar forma
                                </button>
                                <span className="font-bold text-sky-900 dark:text-sky-200">
                                  Total anotado:{' '}
                                  {formatCurrency(
                                    externalSplitPayments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0)
                                  )}{' '}
                                  / {formatCurrency(modalRemainingToPay)}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                              {EXTERNAL_PAYMENT_METHOD_OPTIONS.map(opt => {
                                const isSelected = externalPaymentMethod === opt.value;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => {
                                      setExternalPaymentError('');
                                      setExternalPaymentMethod(prev =>
                                        prev === opt.value && externalPaymentMethodMode === 'OPTIONAL'
                                          ? ''
                                          : opt.value
                                      );
                                    }}
                                    className={`h-8 px-2.5 rounded-xl text-[11px] font-bold border transition-all ${
                                      isSelected
                                        ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-sky-200 dark:border-sky-800/80 hover:border-sky-400'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <p className="text-[10.5px] text-sky-800/75 dark:text-sky-300/75 leading-snug">
                            Anotação apenas para controle nos Relatórios Financeiros (não abre nem movimenta o caixa no AgilOS).
                          </p>

                          {externalPaymentError && (
                            <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                              {externalPaymentError}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="pt-1 border-t border-sky-200/80 dark:border-sky-800/60 space-y-1">
                        <label className="text-[11px] font-bold text-sky-950 dark:text-sky-100 flex items-center justify-between gap-2">
                          <span className="flex items-center">
                            <span>Número da NFC-e</span>
                            {requireNfceOnExternalDelivery && (
                              <span className="text-red-500 font-bold ml-1">*</span>
                            )}
                          </span>
                          <span
                            className={`text-[9.5px] px-1.5 py-0.5 rounded font-bold ${
                              requireNfceOnExternalDelivery
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                : 'bg-sky-100 text-sky-700 dark:bg-sky-900/60 dark:text-sky-300'
                            }`}
                          >
                            {requireNfceOnExternalDelivery ? 'Obrigatório' : 'Opcional'}
                          </span>
                        </label>
                        <Input
                          ref={nfceInputRef}
                          type="text"
                          required={requireNfceOnExternalDelivery}
                          placeholder="Ex.: 12539 ou chave/série da NFC-e..."
                          value={nfceNumber}
                          onChange={e => setNfceNumber(e.target.value)}
                          className="h-9 text-xs rounded-xl font-mono bg-white dark:bg-slate-900 border-sky-300 dark:border-sky-800"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="p-3.5 bg-slate-50 dark:bg-slate-950/70 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                          Pagamento
                        </span>
                        {externalPaymentEnabled && (
                          <button
                            type="button"
                            onClick={() => setUseExternalPayment(true)}
                            className="text-[11px] font-bold text-sky-600 hover:underline"
                          >
                            Receber em outro PDV
                          </button>
                        )}
                      </div>

                      <div className="space-y-2">
                        {payments.map(p => (
                          <div key={p.id} className="flex items-center gap-2">
                            <Select
                              value={p.method}
                              onChange={e => handleUpdatePaymentLine(p.id, 'method', e.target.value)}
                              className="h-9 text-xs rounded-xl flex-1 bg-white dark:bg-slate-900"
                            >
                              <option value="PIX">PIX</option>
                              <option value="DINHEIRO">Dinheiro</option>
                              <option value="CARTAO_DEBITO">Cartão de Débito</option>
                              <option value="CARTAO_CREDITO">Cartão de Crédito</option>
                              <option value="A_PRAZO">A Prazo / Faturado</option>
                              <option value="ISENTO">Isento / Garantia</option>
                            </Select>

                            <Input
                              type="number"
                              step="0.01"
                              placeholder="Valor"
                              value={p.amount || ''}
                              onChange={e => handleUpdatePaymentLine(p.id, 'amount', e.target.value)}
                              className="h-9 text-xs rounded-xl w-28 text-right font-bold bg-white dark:bg-slate-900"
                            />

                            {payments.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemovePaymentLine(p.id)}
                                className="text-rose-500 hover:text-rose-700 p-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/80 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={handleAddPaymentLine}
                          className="text-[11px] font-bold text-emerald-600 hover:underline"
                        >
                          + Dividir pagamento
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowExtraSurchargeBox(v => !v)}
                          className="text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-amber-600 hover:underline inline-flex items-center gap-1"
                        >
                          <PlusCircle className="w-3 h-3 text-amber-600" />
                          <span>{showExtraSurchargeBox || safeExtraSurcharge > 0 ? 'Ocultar taxa extra' : 'Adicionar taxa extra'}</span>
                        </button>
                      </div>

                      {(liveChange > 0 || liveRemaining > 0) && (
                        <div className="text-right text-[11px] font-bold">
                          {liveChange > 0 && <span className="text-emerald-600">Troco: {formatCurrency(liveChange)}</span>}
                          {liveRemaining > 0 && <span className="text-amber-600">Faltante (desconto): {formatCurrency(liveRemaining)}</span>}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Expandable Extra Surcharge Box */}
                  {(showExtraSurchargeBox || safeExtraSurcharge > 0) && (
                    <div className="p-3 bg-slate-50/90 dark:bg-slate-950/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          Valor Extra / Taxa (R$)
                        </span>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0,00"
                          value={extraSurcharge || ''}
                          onChange={e => handleExtraSurchargeChange(e.target.value)}
                          className="h-8 text-xs rounded-xl w-28 text-right font-bold bg-white dark:bg-slate-900"
                        />
                      </div>
                      <Input
                        placeholder="Descrição (ex: Taxa de entrega, motoboy...)"
                        value={extraSurchargeLabel}
                        onChange={e => setExtraSurchargeLabel(e.target.value)}
                        className="h-8 text-xs rounded-xl bg-white dark:bg-slate-900"
                      />
                    </div>
                  )}

                  {/* Delivery Notes */}
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      Observações de Entrega (Opcional)
                    </label>
                    <Input
                      placeholder="Ex: Entregue testado na frente do cliente..."
                      value={deliveryNotes}
                      onChange={e => setDeliveryNotes(e.target.value)}
                      className="h-9 text-xs rounded-xl"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Sticky Bottom Bar */}
            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
              <div className="flex flex-wrap items-center justify-between sm:justify-start gap-3 text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">
                  {breakdown.chargedCount} {breakdown.chargedCount === 1 ? 'cobrado' : 'cobrados'}
                  {breakdown.courtesyCount > 0 ? ` • ${breakdown.courtesyCount} ${breakdown.courtesyCount === 1 ? 'cortesia' : 'cortesias'}` : ''}
                  {breakdown.verdictWaivedCount > 0 ? ` • ${breakdown.verdictWaivedCount} ${breakdown.verdictWaivedCount === 1 ? 'isento' : 'isentos'}` : ''}
                </span>
                <span className="font-extrabold text-slate-900 dark:text-white">
                  Subtotal: {formatCurrency(effectiveTotal)}
                </span>
              </div>

              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onClose}
                  className="rounded-xl text-xs h-9 px-4"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  data-save-shortcut="true"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs h-9 px-5 shadow-sm shadow-emerald-600/20 gap-2"
                >
                  <span>Confirmar Baixa &amp; Entregar</span>
                  {uiPrefs.shortcuts.global_save && (
                    <kbd className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-emerald-700/80 text-emerald-50 font-mono text-[10px]">
                      {formatShortcutForDisplay(uiPrefs.shortcuts.global_save)}
                    </kbd>
                  )}
                </Button>
              </div>
            </div>
          </form>
        </div>
      </div>

      {/* Zero Value Justification Modal */}
      {showZeroValueModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in-0 duration-150">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4 animate-in zoom-in-95">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-extrabold text-base text-slate-900 dark:text-white">
                  Baixa com Valor Zerado
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ordem nº <strong className="font-mono">{currentOrder.order_number}</strong> • Saldo a liquidar: <strong className="text-amber-600">{formatCurrency(modalRemainingToPay)}</strong>
                </p>
              </div>
            </div>

            <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-2xl text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
              Você está concluindo a entrega sem nenhum pagamento informado. É obrigatório registrar o motivo formal (cortesia, garantia de serviço, retrabalho ou acordo comercial).
            </div>

            <form onSubmit={handleConfirmZeroValueDelivery} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Motivo da Baixa Sem Cobrança *
                  </label>
                  <span className={`text-[10px] font-bold ${
                    zeroValueReason.trim().length >= 10 ? 'text-emerald-600' : 'text-rose-500'
                  }`}>
                    {zeroValueReason.trim().length}/10 caracteres (mínimo 10)
                  </span>
                </div>
                <textarea
                  required
                  rows={3}
                  placeholder="Descreva detalhadamente o motivo (ex: Cortesia concedida pela gerência, retrabalho em garantia...)"
                  value={zeroValueReason}
                  onChange={e => setZeroValueReason(e.target.value)}
                  className="w-full text-xs p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 resize-none font-medium"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowZeroValueModal(false)}
                  className="rounded-xl text-xs h-9"
                >
                  Voltar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={zeroValueReason.trim().length < 10}
                  className="bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold rounded-xl text-xs h-9 px-4 gap-1.5 shadow-md shadow-amber-600/20"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Confirmar Baixa Zerada</span>
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

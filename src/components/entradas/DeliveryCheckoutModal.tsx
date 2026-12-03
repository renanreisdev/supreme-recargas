'use client';

import React, { useState, useEffect } from 'react';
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
  StickyNote
} from 'lucide-react';
import { ServiceOrder, PaymentMethod, Profile, Company } from '@/types';
import { AppStore } from '@/lib/store';
import { dispatchOrderPrint } from '@/lib/direct-print';
import { formatCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { DialogModal, DialogModalProps } from '@/components/ui/dialog-modal';
import { ItemServicesPanel } from '@/components/os/ItemServicesPanel';
import { toast } from '@/lib/toast';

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
  const [useExternalPayment, setUseExternalPayment] = useState(false);
  const [showServicesAdjuster, setShowServicesAdjuster] = useState(false);
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('DINHEIRO');

  // Zero Value Delivery Justification State
  const [showZeroValueModal, setShowZeroValueModal] = useState(false);
  const [zeroValueReason, setZeroValueReason] = useState('');

  // Dialog Modal for warnings and confirmations
  const [dialogModal, setDialogModal] = useState<DialogModalProps | null>(null);

  useEffect(() => {
    if (order && isOpen) {
      setActiveOrder(order);
      setReceiverName(order.customer?.name || '');
      setReceiverDoc(order.customer?.document || '');
      setReceiverRelation('Próprio Cliente');
      setDeliveryNotes('');
      setExtraSurcharge(0);
      setExtraSurchargeLabel('');
      setUseExternalPayment(Boolean(AppStore.getSettings(order.tenant_id).external_payment_mode));
      setShowServicesAdjuster(false);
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

  const catalogServices = AppStore.getServices(currentOrder.tenant_id);
  const courtesyEligibleServices = (currentOrder.items || []).flatMap(item =>
    (item.services || [])
      .filter(srv => srv.status !== 'CANCELADO')
      .map(srv => {
        const srvDef = catalogServices.find(c => c.id === srv.service_id);
        const isCourtesy = Boolean(srv.is_courtesy || srv.field_data?.is_courtesy);
        const isEligible = Boolean(srvDef?.allow_courtesy) || isCourtesy;
        return isEligible
          ? {
              itemName: item.model?.name || item.internal_identifier || 'Item',
              service: srv,
              isCourtesy
            }
          : null;
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
  );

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

  const executeDelivery = (options: {
    applyDiscount: number;
    isZeroValue?: boolean;
    externalPaymentConfirmed?: boolean;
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
        payments: (options.isZeroValue || options.externalPaymentConfirmed || modalRemainingToPay <= 0)
          ? []
          : payments.filter(p => Number(p.amount) > 0).map(p => ({ payment_method: p.method, amount: Number(p.amount) })),
        apply_discount: options.applyDiscount,
        apply_surcharge: safeExtraSurcharge > 0 ? safeExtraSurcharge : undefined,
        surcharge_label: extraSurchargeLabel.trim() || undefined,
        is_zero_value: options.isZeroValue,
        external_payment_confirmed: options.externalPaymentConfirmed
      }, currentUser?.full_name || 'Atendente', currentUser?.id);

      toast.success(`Baixa e entrega da OS #${orderNum} concluída com sucesso!`);
      onSuccess();
      onClose();

      if (autoPrintOnDelivery && printDeliveryCopies !== 0) {
        const latestSettings = AppStore.getSettings(currentOrder.tenant_id);
        const resolvedCompany =
          company ||
          AppStore.getCompany(currentOrder.tenant_id) ||
          ({ id: currentOrder.tenant_id, trade_name: 'Agil OS', corporate_name: 'Agil OS', cnpj: '', phone: '', email: '', is_active: true, created_at: '', updated_at: '' } as Company);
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
      executeDelivery({
        applyDiscount: 0,
        externalPaymentConfirmed: true,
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

  return (
    <>
      {dialogModal && <DialogModal {...dialogModal} />}

      {/* Main Delivery Modal */}
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in-0 duration-150">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-lg w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h3 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
                <CheckCircle className="w-5 h-5 text-emerald-600" />
                <span>Entrega & Baixa de Ordem de Serviço</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                OS #{currentOrder.order_number} • Cliente: {currentOrder.customer?.name}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleRegisterDelivery} className="space-y-4">
            {/* Order Observations (e.g. delivery address, urgency) */}
            {currentOrder.notes?.trim() && (
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2">
                <StickyNote className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="font-bold text-[11px] uppercase tracking-wide text-amber-800 dark:text-amber-300">
                    Observações da Comanda
                  </div>
                  <p className="text-xs whitespace-pre-line break-words mt-0.5 leading-snug">
                    {currentOrder.notes.trim()}
                  </p>
                </div>
              </div>
            )}

            {/* Adjust Item Services Section (configurable by permission) */}
            {canAdjustItemServices && (currentOrder.items || []).length > 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <Wrench className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Ajustar Serviços dos Itens (Recarga ↔ Verificação)</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowServicesAdjuster(v => !v)}
                    className="text-[11px] font-bold text-emerald-600 hover:underline"
                  >
                    {showServicesAdjuster ? 'Ocultar' : 'Editar Serviços'}
                  </button>
                </div>

                {showServicesAdjuster && (
                  <div className="space-y-2.5">
                    {(currentOrder.items || []).map(item => (
                      <div key={item.id} className="space-y-1">
                        <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 px-1">
                          {item.model?.name || 'Item'} {item.internal_identifier ? `(${item.internal_identifier})` : ''}
                        </div>
                        <ItemServicesPanel
                          orderId={currentOrder.id}
                          item={item}
                          tenantId={currentOrder.tenant_id}
                          canAdjust={canAdjustItemServices}
                          currentUserName={currentUser?.full_name || 'Atendente'}
                          technicianId={item.assigned_technician_id}
                          onUpdated={({ order: updatedOrder }) => handleOrderAdjustedInModal(updatedOrder)}
                        />
                      </div>
                    ))}
                  </div>
                )}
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

            {/* Courtesy Toggle Box (only when order contains services with allow_courtesy enabled) */}
            {courtesyEligibleServices.length > 0 && (
              <div className="p-3.5 bg-amber-50/70 dark:bg-amber-950/25 rounded-2xl border border-amber-200/80 dark:border-amber-900/50 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                    <Gift className="w-4 h-4 text-amber-600" />
                    <span>Cortesia de Serviços na Venda</span>
                  </span>
                  <span className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold">
                    Habilitado no cadastro do serviço
                  </span>
                </div>
                <div className="space-y-1.5">
                  {courtesyEligibleServices.map(({ itemName, service, isCourtesy }) => (
                    <div
                      key={service.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-amber-200/60 dark:border-amber-800/40 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                          {service.service_name || 'Serviço'}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">
                          Item: {itemName} • Padrão: {formatCurrency(service.unit_price)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleCourtesyInModal(service.id, !isCourtesy)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border shrink-0 transition-colors flex items-center gap-1 ${
                          isCourtesy
                            ? 'bg-amber-600 text-white border-amber-600 hover:bg-amber-700'
                            : 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                        }`}
                      >
                        <Gift className="w-3 h-3" />
                        <span>{isCourtesy ? 'Cortesia (R$ 0,00)' : 'Aplicar Cortesia'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {/* Receiver Info */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center mb-1">
                  <span>Nome do Recebedor</span>
                  <span className="text-red-500 font-bold ml-1">*</span>
                </label>
                <Input
                  required
                  placeholder="Quem está retirando..."
                  value={receiverName}
                  onChange={e => setReceiverName(e.target.value)}
                  className="h-10 text-xs rounded-xl"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Relação c/ Cliente:
                </label>
                <Select
                  value={receiverRelation}
                  onChange={e => setReceiverRelation(e.target.value)}
                  className="h-10 text-xs rounded-xl"
                >
                  <option value="Próprio Cliente">Próprio Cliente</option>
                  <option value="Funcionário / Portador">Funcionário / Portador</option>
                  <option value="Familiar">Familiar</option>
                  <option value="Outro">Outro</option>
                </Select>
              </div>
            </div>

            {/* Extra Charge / Surcharge Box */}
            <div className="p-3.5 bg-slate-50/80 dark:bg-slate-950/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                    <PlusCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Valor Extra / Taxa (Opcional)</span>
                  </div>
                  {(currentOrder.surcharge_amount || 0) > 0 && (
                    <span className="inline-block mt-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                      Já incluso na OS: + {formatCurrency(currentOrder.surcharge_amount)}
                    </span>
                  )}
                </div>
                <div className="w-28 shrink-0">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="R$ 0,00"
                    value={extraSurcharge || ''}
                    onChange={e => handleExtraSurchargeChange(e.target.value)}
                    className="h-9 text-xs rounded-xl text-right font-bold bg-white dark:bg-slate-900"
                  />
                </div>
              </div>

              {safeExtraSurcharge > 0 && (
                <div className="space-y-1.5 pt-1">
                  <Input
                    placeholder="Descrição (ex: Taxa de entrega, motoboy...)"
                    value={extraSurchargeLabel}
                    onChange={e => setExtraSurchargeLabel(e.target.value)}
                    className="h-9 text-xs rounded-xl bg-white dark:bg-slate-900"
                  />
                  <div className="flex justify-between items-center text-[11px] font-bold text-slate-700 dark:text-slate-300 px-0.5">
                    <span>Total atualizado:</span>
                    <span className="text-emerald-600 dark:text-emerald-400">{formatCurrency(effectiveTotal)}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Payments Split Box or Paid/External Confirmation */}
            {isFullyPaid ? (
              <div className="p-4 bg-emerald-50/90 dark:bg-emerald-950/30 rounded-2xl border border-emerald-200 dark:border-emerald-900/60 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {effectiveTotal === 0
                      ? 'OS Isenta / Cortesia (R$ 0,00)'
                      : 'OS já quitada — nenhum pagamento pendente'}
                  </span>
                </div>
                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  Total: {formatCurrency(effectiveTotal)} • Já pago: {formatCurrency(paidAlready)} • Saldo: R$ 0,00
                </p>
                <p className="text-[11px] text-emerald-700/85 dark:text-emerald-300/85">
                  Não há valor restante a cobrar. Confira o recebedor e clique em &quot;Confirmar Baixa &amp; Entregar&quot;.
                </p>
              </div>
            ) : externalPaymentEnabled && useExternalPayment ? (
              <div className="p-4 bg-sky-50/90 dark:bg-sky-950/30 rounded-2xl border border-sky-200 dark:border-sky-900/60 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-sky-900 dark:text-sky-200">
                    <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0" />
                    <span>Baixa Operacional (Pagamento em Outro Sistema)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUseExternalPayment(false)}
                    className="text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:underline shrink-0"
                  >
                    Informar pagamento aqui
                  </button>
                </div>
                <p className="text-[11px] font-semibold text-sky-800 dark:text-sky-300">
                  Valor da OS: {formatCurrency(effectiveTotal)} • Recebimento controlado fora do AgilOS
                </p>
                <p className="text-[11px] text-sky-800/80 dark:text-sky-300/80">
                  A comanda será marcada como entregue e quitada sem exigir seleção de PIX/Dinheiro neste modal.
                </p>
              </div>
            ) : (
              <div className="p-4 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="space-y-0.5">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">Pagamentos &amp; Baixa Financeira</span>
                    <span className="font-bold text-emerald-600">Saldo a Pagar: {formatCurrency(modalRemainingToPay)}</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {(paidAlready > 0 || safeExtraSurcharge > 0) && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Total: {formatCurrency(effectiveTotal)} • Já pago: {formatCurrency(paidAlready)}
                      </div>
                    )}
                    {externalPaymentEnabled && (
                      <button
                        type="button"
                        onClick={() => setUseExternalPayment(true)}
                        className="text-[11px] font-bold text-sky-600 hover:underline ml-auto"
                      >
                        Baixar sem lançar pagamento (outro PDV)
                      </button>
                    )}
                  </div>
                </div>

                {payments.map((p) => (
                  <div key={p.id} className="flex items-center gap-2">
                    <Select
                      value={p.method}
                      onChange={e => handleUpdatePaymentLine(p.id, 'method', e.target.value)}
                      className="h-10 text-xs rounded-xl flex-1"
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
                      className="h-10 text-xs rounded-xl w-28 text-right font-bold"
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

                <div className="flex justify-between items-center pt-2 border-t border-slate-200 dark:border-slate-800">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleAddPaymentLine}
                    className="text-xs text-emerald-600 h-7 px-2"
                  >
                    + Dividir em Outra Forma (Split)
                  </Button>

                  <div className="text-right text-xs">
                    {liveChange > 0 && <span className="text-emerald-600 font-bold">Troco: {formatCurrency(liveChange)}</span>}
                    {liveRemaining > 0 && <span className="text-amber-600 font-bold">Faltante: {formatCurrency(liveRemaining)}</span>}
                  </div>
                </div>
              </div>
            )}

            {/* Delivery Notes */}
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Observações de Entrega (Opcional)
              </label>
              <Input
                placeholder="Ex: Entregue testado na frente do cliente..."
                value={deliveryNotes}
                onChange={e => setDeliveryNotes(e.target.value)}
                className="h-9 text-xs rounded-xl"
              />
            </div>

            {/* Actions */}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
                className="rounded-xl text-xs h-9"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs h-9 px-4"
              >
                Confirmar Baixa & Entregar
              </Button>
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

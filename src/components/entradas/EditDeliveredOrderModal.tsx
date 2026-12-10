'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Check,
  FilePenLine,
  FileText,
  Lock,
  ShieldAlert,
  UserCheck,
  X
} from 'lucide-react';
import { Payment, PaymentMethod, ServiceOrder } from '@/types';
import { AppStore } from '@/lib/store';
import { useEscapeKey } from '@/lib/use-escape-key';
import {
  formatCurrency,
  formatDateTime,
  normalizeSingleSpaceText,
  sanitizeSingleSpaceInput,
  stripLegacyExternalDeliveryTag
} from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/lib/toast';

export interface EditDeliveredOrderModalProps {
  order: ServiceOrder | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (updatedOrder: ServiceOrder) => void;
  tenantId: string;
  userName?: string;
  userId?: string;
}

const PAYMENT_METHOD_OPTIONS: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'PIX', label: 'PIX Instantâneo' },
  { value: 'DINHEIRO', label: 'Dinheiro em Espécie' },
  { value: 'CARTAO_DEBITO', label: 'Cartão de Débito' },
  { value: 'CARTAO_CREDITO', label: 'Cartão de Crédito' },
  { value: 'A_PRAZO', label: 'A Prazo / Faturado' },
  { value: 'ISENTO', label: 'Isento / Garantia' }
];

const RECEIVER_RELATION_OPTIONS = [
  'Próprio Cliente',
  'Funcionário',
  'Familiar',
  'Portaria / Recepção',
  'Outro'
];

export function EditDeliveredOrderModal({
  order,
  isOpen,
  onClose,
  onSuccess,
  tenantId,
  userName = 'Administrador',
  userId
}: EditDeliveredOrderModalProps) {
  const [orderPayments, setOrderPayments] = useState<Payment[]>([]);
  const [paymentMethodsById, setPaymentMethodsById] = useState<Record<string, PaymentMethod>>({});
  const [retroactiveMethod, setRetroactiveMethod] = useState<string>('');
  const [hasClosedCash, setHasClosedCash] = useState(false);

  const [nfceNumber, setNfceNumber] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [receiverDocument, setReceiverDocument] = useState('');
  const [receiverRelation, setReceiverRelation] = useState('Próprio Cliente');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [notes, setNotes] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (isOpen && order) {
      const pays = AppStore.getPaymentsByOrder(order.id);
      setOrderPayments(pays);
      const map: Record<string, PaymentMethod> = {};
      for (const p of pays) {
        map[p.id] = p.payment_method;
      }
      setPaymentMethodsById(map);
      setRetroactiveMethod('');
      setHasClosedCash(AppStore.hasClosedCashRegisterMovementForOrder(tenantId, order.id));

      setNfceNumber(order.delivery_info?.nfce_number || '');
      setReceiverName(order.delivery_info?.receiver_name || order.customer?.name || '');
      setReceiverDocument(order.delivery_info?.receiver_document || '');
      setReceiverRelation(order.delivery_info?.receiver_relation || 'Próprio Cliente');
      setDeliveryNotes(stripLegacyExternalDeliveryTag(order.delivery_info?.notes));
      setNotes(order.notes || '');
      setInternalNotes(order.internal_notes || '');
      setReason('');
    }
  }, [isOpen, order?.id, tenantId]);

  useEscapeKey(isOpen, onClose);

  if (!isOpen || !order) return null;

  const paidAmount = Number(order.paid_amount) || 0;
  const totalAmount = Number(order.total_amount) || 0;
  const closedAtDate = order.delivery_info?.delivered_at || order.delivered_at || order.closed_at;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanReason = normalizeSingleSpaceText(reason);
    if (cleanReason.length < 5) {
      toast.warning('Informe o motivo da correção (mínimo 5 caracteres).');
      return;
    }

    try {
      const paymentUpdates = orderPayments.map(p => ({
        payment_id: p.id,
        payment_method: paymentMethodsById[p.id] || p.payment_method
      }));

      const result = AppStore.updateDeliveredServiceOrder(
        order.id,
        {
          payment_updates: paymentUpdates,
          retroactive_payment_method: retroactiveMethod
            ? (retroactiveMethod as PaymentMethod)
            : undefined,
          nfce_number: nfceNumber,
          receiver_name: receiverName,
          receiver_document: receiverDocument,
          receiver_relation: receiverRelation,
          delivery_notes: deliveryNotes,
          notes,
          internal_notes: internalNotes,
          reason: cleanReason
        },
        userName,
        userId
      );

      if (result.openCashMovementsUpdated > 0) {
        toast.success(
          `OS #${order.order_number} corrigida e movimentação do caixa aberto sincronizada!`
        );
      } else {
        toast.success(`OS #${order.order_number} corrigida e registrada na auditoria!`);
      }
      onSuccess(result.order);
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível salvar a correção pós-baixa.');
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[60] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl p-5 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto animate-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-start gap-2.5">
            <div className="p-2 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 shrink-0">
              <FilePenLine className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                <span>Corrigir OS Já Baixada #{order.order_number}</span>
                <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px]">
                  Entregue
                </Badge>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Ajuste forma de pagamento, NF/NFC-e, dados de retirada ou observações sem reabrir a OS.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar correção"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Locked Financial & Closing Date Notice */}
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
            <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>
              Valores, descontos e data de encerramento permanecem bloqueados (use Reabrir OS se precisar alterá-los).
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-[11px] pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
            <div>
              <span className="text-slate-500 block">Total da OS</span>
              <span className="font-bold font-mono text-slate-900 dark:text-slate-100">
                {formatCurrency(totalAmount)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Valor Baixado</span>
              <span className="font-bold font-mono text-emerald-700 dark:text-emerald-400">
                {formatCurrency(paidAmount)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Encerramento</span>
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {closedAtDate ? formatDateTime(closedAtDate) : '--'}
              </span>
            </div>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          {/* Payment Methods Section */}
          <div className="space-y-2.5 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-100">
              <Banknote className="w-4 h-4 text-emerald-600" />
              <span>Forma(s) de Pagamento</span>
            </div>

            {orderPayments.length > 0 ? (
              <div className="space-y-2">
                {orderPayments.map((pay, idx) => (
                  <div
                    key={pay.id}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2 rounded-xl bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800"
                  >
                    <div className="sm:col-span-5 text-xs">
                      <span className="text-[10px] text-slate-500 block">
                        Parcela {idx + 1} (valor fixo)
                      </span>
                      <span className="font-bold font-mono text-slate-900 dark:text-slate-100">
                        {formatCurrency(Number(pay.amount) || 0)}
                      </span>
                    </div>
                    <div className="sm:col-span-7">
                      <Select
                        value={paymentMethodsById[pay.id] || pay.payment_method}
                        onChange={e =>
                          setPaymentMethodsById(prev => ({
                            ...prev,
                            [pay.id]: e.target.value as PaymentMethod
                          }))
                        }
                        className="h-9 text-xs rounded-xl"
                      >
                        {PAYMENT_METHOD_OPTIONS.map(opt => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                ))}

                {hasClosedCash && (
                  <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 text-[11px] text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      O caixa desta venda já está fechado — a forma de pagamento será atualizada na OS e nos relatórios sem alterar o fechamento histórico do caixa.
                    </span>
                  </div>
                )}
              </div>
            ) : paidAmount > 0 ? (
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block">
                  Anotar forma de pagamento retroativa (baixada em outro PDV sem forma registrada)
                </label>
                <Select
                  value={retroactiveMethod}
                  onChange={e => setRetroactiveMethod(e.target.value)}
                  className="h-9 text-xs rounded-xl"
                >
                  <option value="">Manter sem forma anotada</option>
                  {PAYMENT_METHOD_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label} ({formatCurrency(paidAmount)})
                    </option>
                  ))}
                </Select>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                Baixa com valor zerado (cortesia / isenção) — sem forma de pagamento associada.
              </p>
            )}
          </div>

          {/* NF-e & Delivery Receiver Info */}
          <div className="space-y-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-100">
              <UserCheck className="w-4 h-4 text-sky-600" />
              <span>Nota Fiscal &amp; Dados da Retirada</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Número da NF / NFC-e
                </label>
                <Input
                  value={nfceNumber}
                  onChange={e => setNfceNumber(e.target.value)}
                  placeholder="Ex: 001425 (opcional)"
                  className="h-9 text-xs rounded-xl font-mono"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Quem Retirou (Recebedor)
                </label>
                <Input
                  value={receiverName}
                  onChange={e => setReceiverName(sanitizeSingleSpaceInput(e.target.value))}
                  onBlur={() => setReceiverName(prev => normalizeSingleSpaceText(prev))}
                  placeholder="Nome de quem retirou"
                  className="h-9 text-xs rounded-xl"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Documento (RG / CPF)
                </label>
                <Input
                  value={receiverDocument}
                  onChange={e => setReceiverDocument(e.target.value)}
                  placeholder="Opcional"
                  className="h-9 text-xs rounded-xl"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Vínculo / Parentesco
                </label>
                <Select
                  value={receiverRelation}
                  onChange={e => setReceiverRelation(e.target.value)}
                  className="h-9 text-xs rounded-xl"
                >
                  {RECEIVER_RELATION_OPTIONS.map(rel => (
                    <option key={rel} value={rel}>
                      {rel}
                    </option>
                  ))}
                  {!RECEIVER_RELATION_OPTIONS.includes(receiverRelation) && receiverRelation && (
                    <option value={receiverRelation}>{receiverRelation}</option>
                  )}
                </Select>
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Observação da Entrega
              </label>
              <Input
                value={deliveryNotes}
                onChange={e => setDeliveryNotes(sanitizeSingleSpaceInput(e.target.value))}
                onBlur={() => setDeliveryNotes(prev => normalizeSingleSpaceText(prev))}
                placeholder="Ex: Entregue via motoboy..."
                className="h-9 text-xs rounded-xl"
              />
            </div>
          </div>

          {/* Order Notes */}
          <div className="space-y-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-100">
              <FileText className="w-4 h-4 text-slate-500" />
              <span>Observações da Comanda</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Observações (visível ao cliente)
                </label>
                <textarea
                  value={notes}
                  onChange={e => setNotes(sanitizeSingleSpaceInput(e.target.value))}
                  onBlur={() => setNotes(prev => normalizeSingleSpaceText(prev))}
                  className="w-full h-16 p-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none focus:border-emerald-500 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Nota Interna (somente equipe)
                </label>
                <textarea
                  value={internalNotes}
                  onChange={e => setInternalNotes(sanitizeSingleSpaceInput(e.target.value))}
                  onBlur={() => setInternalNotes(prev => normalizeSingleSpaceText(prev))}
                  className="w-full h-16 p-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none focus:border-emerald-500 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </div>

          {/* Mandatory Reason */}
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1 mb-1">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
              <span>Motivo da Correção (registrado na auditoria)</span>
              <span className="text-red-500 font-bold">*</span>
            </label>
            <Input
              required
              minLength={5}
              value={reason}
              onChange={e => setReason(sanitizeSingleSpaceInput(e.target.value))}
              onBlur={() => setReason(prev => normalizeSingleSpaceText(prev))}
              placeholder="Ex: Cliente pagou no PIX mas foi lançado como Dinheiro; NF digitada errada..."
              className="h-9 text-xs rounded-xl"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              className="rounded-xl text-xs h-10 px-4"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              size="sm"
              className="bg-sky-600 hover:bg-sky-700 text-white font-bold rounded-xl text-xs h-10 px-4 gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Salvar Correção</span>
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

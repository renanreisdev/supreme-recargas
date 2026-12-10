'use client';

import React, { useState, useEffect } from 'react';
import { RotateCcw } from 'lucide-react';
import { ServiceOrder } from '@/types';
import { AppStore } from '@/lib/store';
import { formatCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/lib/toast';
import { useEscapeKey } from '@/lib/use-escape-key';

export interface ReopenOrderModalProps {
  order: ServiceOrder | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  userName?: string;
  userId?: string;
}

export function ReopenOrderModal({
  order,
  isOpen,
  onClose,
  onSuccess,
  userName = 'Atendente',
  userId
}: ReopenOrderModalProps) {
  const [reopenReason, setReopenReason] = useState('Cliente solicitou reteste/retrabalho na bancada');
  const [reversePayments, setReversePayments] = useState(true);

  useEffect(() => {
    if (isOpen) {
      setReopenReason('Cliente solicitou reteste/retrabalho na bancada');
      setReversePayments(true);
    }
  }, [isOpen]);

  useEscapeKey(isOpen, onClose);

  if (!isOpen || !order) return null;

  const paidAmount = Number(order.paid_amount) || 0;
  const hasFinancialSettlement =
    paidAmount > 0 ||
    order.financial_status === 'PAGO' ||
    order.financial_status === 'PAGO_PARCIAL';

  const handleConfirmReopen = (e: React.FormEvent) => {
    e.preventDefault();

    try {
      const orderNum = order.order_number;
      const shouldReverse = hasFinancialSettlement ? reversePayments : false;
      AppStore.reopenServiceOrder(order.id, reopenReason, userName, {
        reversePayments: shouldReverse,
        performedById: userId
      });
      toast.info(
        shouldReverse
          ? `Ordem de serviço #${orderNum} reaberta com estorno da baixa financeira anterior!`
          : `Ordem de serviço #${orderNum} reaberta e enviada à bancada!`
      );
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível reabrir a ordem de serviço.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in-0 duration-150">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4">
        <h3 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
          <RotateCcw className="w-5 h-5 text-amber-600" />
          Reabertura de Ordem de Serviço
        </h3>
        <p className="text-xs text-slate-500">
          A ordem <strong>{order.order_number}</strong> voltará ao status &ldquo;Em Andamento&rdquo;, os dados de entrega anterior serão limpos e seus itens retornarão à bancada técnica.
        </p>

        <form onSubmit={handleConfirmReopen} className="space-y-3">
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
              Motivo da Reabertura *
            </label>
            <Input
              required
              value={reopenReason}
              onChange={e => setReopenReason(e.target.value)}
              className="h-9 text-xs rounded-xl"
            />
          </div>

          {hasFinancialSettlement && (
            <label className="flex items-start gap-2.5 p-3 rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 cursor-pointer">
              <input
                type="checkbox"
                checked={reversePayments}
                onChange={e => setReversePayments(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded accent-amber-600 cursor-pointer"
              />
              <div className="space-y-1 text-xs">
                <div className="font-bold text-slate-900 dark:text-slate-100">
                  Estornar pagamento / baixa financeira anterior
                  {paidAmount > 0 ? ` (${formatCurrency(paidAmount)})` : ''}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                  {reversePayments
                    ? 'Zera o valor pago, remove os lançamentos de pagamento vinculados (e estorna do caixa aberto se recebido em dinheiro), voltando para Pendente — ideal para encerramento equivocado.'
                    : 'Mantém o pagamento já registrado pelo cliente — ideal para reteste ou garantia sem nova cobrança.'}
                </p>
              </div>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button 
              type="button" 
              variant="outline" 
              size="sm" 
              onClick={onClose} 
              className="rounded-xl text-xs"
            >
              Cancelar
            </Button>
            <Button 
              type="submit" 
              size="sm" 
              className="bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs"
            >
              Confirmar Reabertura
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

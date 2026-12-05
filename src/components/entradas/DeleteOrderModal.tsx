'use client';

import React, { useState, useEffect } from 'react';
import { Trash2, AlertTriangle } from 'lucide-react';
import { ServiceOrder } from '@/types';
import { AppStore } from '@/lib/store';
import { formatCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { toast } from '@/lib/toast';
import { useEscapeKey } from '@/lib/use-escape-key';

export interface DeleteOrderModalProps {
  order: ServiceOrder | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  userName?: string;
}

export function DeleteOrderModal({
  order,
  isOpen,
  onClose,
  onSuccess,
  userName = 'Atendente'
}: DeleteOrderModalProps) {
  const [deleteReason, setDeleteReason] = useState('');

  useEffect(() => {
    if (isOpen) {
      setDeleteReason('');
    }
  }, [isOpen, order?.id]);

  useEscapeKey(isOpen, onClose);

  if (!isOpen || !order) return null;

  const trimmedReason = deleteReason.trim();
  const isReasonValid = trimmedReason.length >= 5;

  const handleConfirmDelete = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isReasonValid) {
      toast.warning('Informe o motivo da exclusão com no mínimo 5 caracteres.');
      return;
    }

    try {
      const orderNum = order.order_number;
      AppStore.deleteServiceOrder(order.id, userName, trimmedReason);
      toast.info(`Ordem de serviço #${orderNum} excluída com sucesso.`);
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível excluir a ordem de serviço.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in-0 duration-150">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center mx-auto">
            <Trash2 className="w-6 h-6" />
          </div>
          <h3 className="font-bold text-base text-slate-900 dark:text-white">
            Excluir Ordem de Serviço #{order.order_number}?
          </h3>
          <p className="text-xs text-slate-500">
            Cliente: <strong className="text-slate-700 dark:text-slate-200">{order.customer?.name || 'Cliente'}</strong> • Esta ação removerá permanentemente a comanda e todos os itens vinculados.
          </p>
        </div>

        {(order.paid_amount || 0) > 0 && (
          <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Atenção: esta OS possui pagamento registrado de <strong>{formatCurrency(order.paid_amount)}</strong>. A exclusão também removerá os lançamentos de pagamento vinculados.
            </span>
          </div>
        )}

        <form onSubmit={handleConfirmDelete} className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Motivo da Exclusão <span className="text-rose-500">*</span>
              </label>
              <span className={`text-[10px] font-bold ${isReasonValid ? 'text-emerald-600' : 'text-rose-500'}`}>
                {trimmedReason.length}/5 caracteres (mínimo 5)
              </span>
            </div>
            <textarea
              required
              rows={3}
              autoFocus
              placeholder="Ex: OS criada para teste, cadastro duplicado por engano..."
              value={deleteReason}
              onChange={e => setDeleteReason(e.target.value)}
              className="w-full text-xs p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 resize-none font-medium"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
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
              disabled={!isReasonValid}
              className="bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold rounded-xl text-xs h-9 px-4"
            >
              Sim, Excluir Permanentemente
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

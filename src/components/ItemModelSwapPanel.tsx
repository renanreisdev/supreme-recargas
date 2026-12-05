'use client';

import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Check, History, AlertTriangle, X } from 'lucide-react';
import { ItemModel, ItemModelChangeRecord, ServiceOrder, ServiceOrderItem } from '@/types';
import { AppStore } from '@/lib/store';
import { formatCurrency, sanitizeSingleSpaceInput } from '@/lib/utils';
import { ModelCombobox } from '@/components/ModelCombobox';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/lib/toast';

export interface ItemModelSwapPanelProps {
  orderId: string;
  item: ServiceOrderItem;
  tenantId: string;
  canChangeModel: boolean;
  currentUserName: string;
  displayMode?: 'BASIC' | 'FULL';
  onUpdated: (result: {
    order: ServiceOrder;
    item: ServiceOrderItem;
    changeRecord: ItemModelChangeRecord;
    overpaymentAmount: number;
  }) => void;
}

export function ItemModelSwapPanel({
  orderId,
  item,
  tenantId,
  canChangeModel,
  currentUserName,
  displayMode = 'BASIC',
  onUpdated
}: ItemModelSwapPanelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [sameCategoryOnly, setSameCategoryOnly] = useState(true);
  const [targetModelId, setTargetModelId] = useState('');
  const [reason, setReason] = useState('');
  const [recalculatePrices, setRecalculatePrices] = useState(true);

  const history: ItemModelChangeRecord[] = useMemo(() => {
    const raw = item.custom_field_values?.model_change_history;
    return Array.isArray(raw) ? raw : [];
  }, [item.custom_field_values?.model_change_history]);

  const currentCategoryId = item.category_id || item.model?.category_id;

  const allActiveModels = useMemo<ItemModel[]>(() => {
    return AppStore.getModels(tenantId).filter(
      m => m.is_active !== false && m.id !== item.model_id
    );
  }, [tenantId, item.model_id, isOpen]);

  const sameCategoryModels = useMemo(() => {
    if (!currentCategoryId) return allActiveModels;
    return allActiveModels.filter(m => m.category_id === currentCategoryId);
  }, [allActiveModels, currentCategoryId]);

  const candidateModels =
    sameCategoryOnly && sameCategoryModels.length > 0 ? sameCategoryModels : allActiveModels;

  const selectedTargetModel = useMemo(
    () => allActiveModels.find(m => m.id === targetModelId),
    [allActiveModels, targetModelId]
  );

  const estimatedNewItemTotal = useMemo(() => {
    if (!selectedTargetModel) return Number(item.total_amount) || 0;
    if (!recalculatePrices) return Number(item.total_amount) || 0;

    const catalogServices = AppStore.getServices(tenantId);
    const services = Array.isArray(item.services) ? item.services : [];
    if (services.length === 0) return Number(item.total_amount) || 0;

    const subtotal = services
      .filter(s => s.status !== 'CANCELADO')
      .reduce((sum, srv) => {
        if (srv.is_courtesy || srv.field_data?.verdict_waived) {
          return sum;
        }
        const catDef = catalogServices.find(c => c.id === srv.service_id);
        const unitPrice = catDef?.allow_custom_price
          ? Number(srv.unit_price) || 0
          : AppStore.getServicePriceForModel(srv.service_id, selectedTargetModel.id);
        const qty = Math.max(1, Number(srv.quantity) || 1);
        const gross = unitPrice * qty;
        const discount = Math.min(Number(srv.discount_amount) || 0, gross);
        const surcharge = Number(srv.surcharge_amount) || 0;
        return sum + Math.max(0, gross - discount + surcharge);
      }, 0);

    return Math.max(0, subtotal - (Number(item.discount_amount) || 0));
  }, [selectedTargetModel, recalculatePrices, item, tenantId]);

  if (!canChangeModel && history.length === 0) {
    return null;
  }

  const handleOpenPanel = () => {
    setSameCategoryOnly(sameCategoryModels.length > 0);
    setTargetModelId('');
    setReason('');
    setRecalculatePrices(true);
    setIsOpen(true);
  };

  const handleConfirmSwap = () => {
    if (!targetModelId) {
      toast.warning('Selecione o novo modelo para substituir o atual.');
      return;
    }

    try {
      const result = AppStore.changeServiceOrderItemModel(orderId, item.id, {
        newModelId: targetModelId,
        reason,
        recalculatePrices,
        performedByName: currentUserName
      });

      toast.success(
        `Item alterado de "${result.changeRecord.from_model_name}" para "${result.changeRecord.to_model_name}".`
      );
      if (result.overpaymentAmount > 0) {
        toast.warning(
          `Atenção: o novo total gerou excedente pago de ${formatCurrency(result.overpaymentAmount)} para conferir na entrega.`
        );
      }
      setIsOpen(false);
      setTargetModelId('');
      setReason('');
      onUpdated(result);
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível trocar o modelo deste item.');
    }
  };

  const currentItemTotal = Number(item.total_amount) || 0;
  const priceDiffers =
    Boolean(selectedTargetModel) &&
    Math.abs(estimatedNewItemTotal - currentItemTotal) >= 0.005;

  return (
    <div className="space-y-2">
      {/* Recorded Model Swap History */}
      {history.length > 0 && (
        <div className="p-2.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
            <History className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              Histórico de Troca de Modelo ({history.length})
            </span>
          </div>
          <div className="space-y-1">
            {history.map(entry => {
              const dt = entry.changed_at
                ? new Date(entry.changed_at).toLocaleString('pt-BR', {
                    day: '2-digit',
                    month: '2-digit',
                    year: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit'
                  })
                : '';
              const itemPriceChanged = Math.abs(entry.new_item_total - entry.old_item_total) >= 0.005;
              return (
                <div
                  key={entry.id}
                  className="text-[11px] text-amber-950 dark:text-amber-100 bg-white/70 dark:bg-slate-900/50 rounded-lg px-2.5 py-1.5 border border-amber-200/70 dark:border-amber-800/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-semibold">
                      <span className="line-through text-slate-500 dark:text-slate-400 mr-1">
                        {entry.from_model_name}
                      </span>
                      <span className="text-amber-700 dark:text-amber-300 font-extrabold">
                        → {entry.to_model_name}
                      </span>
                    </span>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                      por <strong>{entry.changed_by}</strong>{dt ? ` • ${dt}` : ''}
                    </span>
                  </div>
                  {(entry.reason || itemPriceChanged) && (
                    <div className="text-[10px] text-slate-600 dark:text-slate-300 mt-0.5 flex flex-wrap items-center gap-2">
                      {entry.reason && <span>Motivo: {entry.reason}</span>}
                      {itemPriceChanged && (
                        <span className="font-semibold text-amber-800 dark:text-amber-300">
                          Valor item: {formatCurrency(entry.old_item_total)} → {formatCurrency(entry.new_item_total)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Action / Swap Form */}
      {canChangeModel && !isOpen && (
        <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <ArrowLeftRight className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="truncate">
                Modelo cadastrado: {item.model?.name || 'Item'}
              </span>
            </div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Identificou outro modelo na bancada (ex.: Normal vs XL)? Substitua com registro em auditoria.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleOpenPanel}
            className="text-xs font-bold h-8 rounded-lg px-2.5 shrink-0 border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 gap-1"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>Trocar Modelo</span>
          </Button>
        </div>
      )}

      {canChangeModel && isOpen && (
        <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-300 dark:border-amber-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <ArrowLeftRight className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span className="text-xs font-extrabold text-amber-950 dark:text-amber-100">
                Substituir Modelo / Item Cadastrado
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              aria-label="Fechar troca de modelo"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-600 dark:text-slate-300">
              Atual: <strong className="text-slate-900 dark:text-white">{item.model?.name || 'Item'}</strong>
            </span>
            {sameCategoryModels.length > 0 && sameCategoryModels.length < allActiveModels.length && (
              <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setSameCategoryOnly(true)}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                    sameCategoryOnly
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Mesma categoria
                </button>
                <button
                  type="button"
                  onClick={() => setSameCategoryOnly(false)}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                    !sameCategoryOnly
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Todas
                </button>
              </div>
            )}
          </div>

          {allActiveModels.length === 0 ? (
            <div className="text-xs text-slate-500 flex items-center gap-1.5 p-2 rounded-lg bg-white/80 dark:bg-slate-900/60">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Não há outros modelos ativos cadastrados no catálogo.</span>
            </div>
          ) : (
            <>
              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Novo Modelo / Item Correto *
                </label>
                <ModelCombobox
                  models={candidateModels}
                  selectedModelId={targetModelId}
                  onSelect={setTargetModelId}
                  displayMode={displayMode}
                  placeholder="Buscar modelo correto (ex.: 667 Preto normal)..."
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Motivo / Observação da Troca (opcional)
                </label>
                <Input
                  value={reason}
                  onChange={e => setReason(sanitizeSingleSpaceInput(e.target.value))}
                  placeholder="Ex.: Verificado na pesagem — cartucho 667 normal e não XL"
                  className="text-xs h-9 bg-white dark:bg-slate-900"
                />
              </div>

              <label className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={recalculatePrices}
                  onChange={e => setRecalculatePrices(e.target.checked)}
                  className="mt-0.5 w-3.5 h-3.5 rounded text-amber-600 focus:ring-amber-500"
                />
                <span>
                  Atualizar preços dos serviços para a tabela do novo modelo (mantém cortesias, isenções e serviços de valor livre)
                </span>
              </label>

              {selectedTargetModel && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-amber-200 dark:border-amber-800/60 text-[11px]">
                  <span className="text-slate-600 dark:text-slate-300">
                    Resumo do item:
                  </span>
                  <div className="flex items-center gap-2 font-bold">
                    <span className={priceDiffers ? 'line-through text-slate-400' : 'text-slate-800 dark:text-slate-100'}>
                      {formatCurrency(currentItemTotal)}
                    </span>
                    {priceDiffers && (
                      <>
                        <span className="text-amber-600">→</span>
                        <Badge className="bg-amber-600 text-white text-[10px]">
                          {formatCurrency(estimatedNewItemTotal)}
                        </Badge>
                      </>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setIsOpen(false)}
                  className="h-8 text-xs rounded-lg px-3"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleConfirmSwap}
                  disabled={!targetModelId}
                  className="h-8 text-xs font-bold rounded-lg px-3 bg-amber-600 hover:bg-amber-700 text-white gap-1"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Confirmar Troca</span>
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

'use client';

import React, { useState, useMemo } from 'react';
import {
  Wrench,
  ArrowLeftRight,
  Plus,
  Trash2,
  Gift,
  Check,
  X,
  AlertTriangle,
  Lock
} from 'lucide-react';
import { ServiceOrder, ServiceOrderItem, Service } from '@/types';
import { AppStore } from '@/lib/store';
import { formatCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/lib/toast';

export interface ItemServicesPanelProps {
  orderId: string;
  item: ServiceOrderItem;
  tenantId: string;
  canAdjust: boolean;
  currentUserName: string;
  technicianId?: string;
  onUpdated: (result: { order: ServiceOrder; overpaymentAmount: number }) => void;
}

export function ItemServicesPanel({
  orderId,
  item,
  tenantId,
  canAdjust,
  currentUserName,
  technicianId,
  onUpdated
}: ItemServicesPanelProps) {
  const settings = AppStore.getSettings(tenantId);
  const catalogServices = useMemo<Service[]>(() => {
    const all = AppStore.getServices(tenantId).filter(s => s.is_active !== false);
    const catId = item.category_id || item.model?.category_id;
    const filtered = catId
      ? all.filter(s => !s.category_ids || s.category_ids.length === 0 || s.category_ids.includes(catId))
      : all;
    return filtered.length > 0 ? filtered : all;
  }, [tenantId, item.category_id, item.model?.category_id]);

  const activeServices = (item.services || []).filter(s => s.status !== 'CANCELADO');
  const cancelledServices = (item.services || []).filter(s => s.status === 'CANCELADO');

  // Inline Replace State
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [replaceServiceId, setReplaceServiceId] = useState('');
  const [replacePrice, setReplacePrice] = useState('');
  const [replaceCourtesy, setReplaceCourtesy] = useState(false);
  const [replaceReason, setReplaceReason] = useState('');

  // Inline Add State
  const [showAddForm, setShowAddForm] = useState(false);
  const [addServiceId, setAddServiceId] = useState('');
  const [addPrice, setAddPrice] = useState('');
  const [addCourtesy, setAddCourtesy] = useState(false);
  const [addWaiveVerification, setAddWaiveVerification] = useState<boolean>(
    settings.waive_verification_if_refilled ?? true
  );
  const [addReason, setAddReason] = useState('');

  // Overpayment banner after last adjustment
  const [lastOverpayment, setLastOverpayment] = useState(0);

  const hasActiveVerification = activeServices.some(s =>
    /verific|diagnost|teste/i.test(s.service_name || '')
  );

  const startReplace = (srvId: string, currentServiceId: string) => {
    const fallbackNext =
      catalogServices.find(s => s.id !== currentServiceId) || catalogServices[0];
    const nextId = fallbackNext?.id || '';
    const nextPrice = nextId ? AppStore.getServicePriceForModel(nextId, item.model_id) : 0;
    setReplacingId(srvId);
    setReplaceServiceId(nextId);
    setReplacePrice(String(nextPrice));
    setReplaceCourtesy(false);
    setReplaceReason('');
    setShowAddForm(false);
  };

  const handleSelectReplaceService = (nextId: string) => {
    setReplaceServiceId(nextId);
    if (nextId) {
      const p = AppStore.getServicePriceForModel(nextId, item.model_id);
      setReplacePrice(String(p));
    }
  };

  const startAdd = () => {
    const firstAvailable =
      catalogServices.find(c => !activeServices.some(a => a.service_id === c.id)) ||
      catalogServices[0];
    const nextId = firstAvailable?.id || '';
    const nextPrice = nextId ? AppStore.getServicePriceForModel(nextId, item.model_id) : 0;
    setAddServiceId(nextId);
    setAddPrice(String(nextPrice));
    setAddCourtesy(false);
    setAddWaiveVerification(settings.waive_verification_if_refilled ?? true);
    setAddReason('');
    setShowAddForm(true);
    setReplacingId(null);
  };

  const handleSelectAddService = (nextId: string) => {
    setAddServiceId(nextId);
    if (nextId) {
      const p = AppStore.getServicePriceForModel(nextId, item.model_id);
      setAddPrice(String(p));
    }
  };

  const executeAdjustment = (
    params: Parameters<typeof AppStore.adjustOrderItemServices>[0],
    successMsg: string
  ) => {
    try {
      const res = AppStore.adjustOrderItemServices(params);
      setLastOverpayment(res.overpaymentAmount);
      toast.success(successMsg);
      onUpdated(res);
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível ajustar o serviço do item.');
    }
  };

  const handleConfirmReplace = () => {
    if (!replacingId || !replaceServiceId) return;
    const parsedPrice = parseFloat(replacePrice.replace(',', '.'));
    executeAdjustment(
      {
        orderId,
        itemId: item.id,
        action: 'REPLACE',
        targetItemServiceId: replacingId,
        newServiceId: replaceServiceId,
        customUnitPrice: !isNaN(parsedPrice) ? parsedPrice : undefined,
        isCourtesy: replaceCourtesy,
        reason: replaceReason,
        performedByName: currentUserName,
        technicianId
      },
      'Serviço substituído e valor da OS recalculado!'
    );
    setReplacingId(null);
  };

  const handleConfirmAdd = () => {
    if (!addServiceId) return;
    const parsedPrice = parseFloat(addPrice.replace(',', '.'));
    executeAdjustment(
      {
        orderId,
        itemId: item.id,
        action: 'ADD',
        newServiceId: addServiceId,
        customUnitPrice: !isNaN(parsedPrice) ? parsedPrice : undefined,
        isCourtesy: addCourtesy,
        applyWaiveVerification: addWaiveVerification,
        reason: addReason,
        performedByName: currentUserName,
        technicianId
      },
      'Serviço adicionado e valor da OS recalculado!'
    );
    setShowAddForm(false);
  };

  const selectedAddDef = catalogServices.find(c => c.id === addServiceId);
  const addLooksLikeRefill = Boolean(
    selectedAddDef && /recarga|refill/i.test(`${selectedAddDef.name} ${selectedAddDef.code || ''}`)
  );

  return (
    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Wrench className="w-3.5 h-3.5 text-emerald-600" />
          <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
            Serviços deste Item ({formatCurrency(item.total_amount)})
          </span>
        </div>

        {canAdjust ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={startAdd}
            className="h-7 px-2.5 text-[11px] font-bold rounded-lg border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 gap-1"
          >
            <Plus className="w-3 h-3" />
            <span>Adicionar Serviço</span>
          </Button>
        ) : (
          <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
            <Lock className="w-3 h-3" />
            <span>Troca restrita (solicite ao Admin)</span>
          </span>
        )}
      </div>

      {/* Active Services */}
      <div className="space-y-1.5">
        {activeServices.map(srv => {
          const isCourtesy = Boolean(srv.is_courtesy || srv.field_data?.is_courtesy);
          const isReplacingThis = replacingId === srv.id;

          return (
            <div
              key={srv.id}
              className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2.5 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-slate-100">
                    <span className="truncate">{srv.service_name || 'Serviço'}</span>
                    {isCourtesy && (
                      <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[9px] gap-0.5">
                        <Gift className="w-2.5 h-2.5" />
                        CORTESIA
                      </Badge>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {isCourtesy ? 'Cortesia (R$ 0,00)' : formatCurrency(srv.total_amount)}
                    {srv.field_data?.change_reason && (
                      <span className="ml-1.5 italic text-slate-400">
                        • {srv.field_data.change_reason}
                      </span>
                    )}
                  </div>
                </div>

                {canAdjust && !isReplacingThis && (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => startReplace(srv.id, srv.service_id)}
                      className="h-7 px-2 text-[10px] font-bold rounded-lg gap-1"
                      title="Trocar este serviço por outro (ex.: Recarga ↔ Verificação)"
                    >
                      <ArrowLeftRight className="w-3 h-3 text-blue-600" />
                      <span>Trocar</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        executeAdjustment(
                          {
                            orderId,
                            itemId: item.id,
                            action: 'TOGGLE_COURTESY',
                            targetItemServiceId: srv.id,
                            isCourtesy: !isCourtesy,
                            performedByName: currentUserName
                          },
                          !isCourtesy
                            ? 'Cortesia aplicada ao serviço (R$ 0,00).'
                            : 'Cortesia removida; valor padrão restaurado.'
                        )
                      }
                      className={`h-7 px-2 text-[10px] font-bold rounded-lg gap-1 ${
                        isCourtesy ? 'border-amber-400 text-amber-700 dark:text-amber-300' : ''
                      }`}
                      title={isCourtesy ? 'Remover Cortesia' : 'Marcar como Cortesia'}
                    >
                      <Gift className="w-3 h-3" />
                      <span>{isCourtesy ? 'Cobrar' : 'Cortesia'}</span>
                    </Button>
                    {activeServices.length > 1 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          executeAdjustment(
                            {
                              orderId,
                              itemId: item.id,
                              action: 'REMOVE',
                              targetItemServiceId: srv.id,
                              performedByName: currentUserName
                            },
                            'Serviço removido e total recalculado.'
                          )
                        }
                        className="h-7 px-1.5 text-rose-500 hover:text-rose-700"
                        title="Remover serviço"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {/* Inline Replace Form */}
              {isReplacingThis && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2 bg-slate-50/70 dark:bg-slate-800/40 p-2.5 rounded-lg">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-2">
                      <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mb-0.5">
                        Novo Serviço
                      </label>
                      <Select
                        value={replaceServiceId}
                        onChange={e => handleSelectReplaceService(e.target.value)}
                        className="h-8 text-xs"
                      >
                        {catalogServices.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({formatCurrency(AppStore.getServicePriceForModel(c.id, item.model_id))})
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mb-0.5">
                        Valor (R$)
                      </label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={replacePrice}
                        onChange={e => setReplacePrice(e.target.value)}
                        disabled={replaceCourtesy}
                        className="h-8 text-xs font-mono font-bold text-right"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                    <Input
                      value={replaceReason}
                      onChange={e => setReplaceReason(e.target.value)}
                      placeholder="Motivo (ex.: Cartucho já estava cheio)"
                      className="h-8 text-[11px]"
                    />
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={replaceCourtesy}
                        onChange={e => setReplaceCourtesy(e.target.checked)}
                        className="w-3.5 h-3.5 rounded text-amber-600"
                      />
                      <span>Aplicar Cortesia (R$ 0,00)</span>
                    </label>
                  </div>

                  <div className="flex justify-end gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setReplacingId(null)}
                      className="h-7 px-2 text-[11px]"
                    >
                      <X className="w-3 h-3 mr-1" />
                      Cancelar
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleConfirmReplace}
                      className="h-7 px-2.5 text-[11px] bg-blue-600 hover:bg-blue-700 text-white font-bold"
                    >
                      <Check className="w-3 h-3 mr-1" />
                      Confirmar Troca
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* Cancelled Services (when KEEP_CANCELLED mode is used) */}
        {cancelledServices.length > 0 && (
          <div className="space-y-1 pt-1">
            {cancelledServices.map(srv => (
              <div
                key={srv.id}
                className="flex items-center justify-between text-[10px] px-2.5 py-1 rounded-lg bg-slate-100/80 dark:bg-slate-900/50 text-slate-400 border border-dashed border-slate-200 dark:border-slate-800"
              >
                <span className="line-through">
                  {srv.service_name || 'Serviço'} (CANCELADO)
                  {srv.field_data?.cancelled_reason ? ` — ${srv.field_data.cancelled_reason}` : ''}
                </span>
                <span className="font-mono">R$ 0,00</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Inline Add Service Form */}
      {showAddForm && canAdjust && (
        <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="sm:col-span-2">
              <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mb-0.5">
                Serviço a Adicionar
              </label>
              <Select
                value={addServiceId}
                onChange={e => handleSelectAddService(e.target.value)}
                className="h-8 text-xs"
              >
                {catalogServices.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({formatCurrency(AppStore.getServicePriceForModel(c.id, item.model_id))})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mb-0.5">
                Valor (R$)
              </label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={addPrice}
                onChange={e => setAddPrice(e.target.value)}
                disabled={addCourtesy}
                className="h-8 text-xs font-mono font-bold text-right"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
            <Input
              value={addReason}
              onChange={e => setAddReason(e.target.value)}
              placeholder="Motivo (ex.: Autorizado recarga após teste)"
              className="h-8 text-[11px]"
            />
            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={addCourtesy}
                onChange={e => setAddCourtesy(e.target.checked)}
                className="w-3.5 h-3.5 rounded text-amber-600"
              />
              <span>Cortesia (R$ 0,00)</span>
            </label>
          </div>

          {hasActiveVerification && addLooksLikeRefill && (
            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer">
              <input
                type="checkbox"
                checked={addWaiveVerification}
                onChange={e => setAddWaiveVerification(e.target.checked)}
                className="w-3.5 h-3.5 rounded text-emerald-600"
              />
              <span>Isentar/substituir Verificação ao adicionar Recarga</span>
            </label>
          )}

          <div className="flex justify-end gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setShowAddForm(false)}
              className="h-7 px-2 text-[11px]"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleConfirmAdd}
              className="h-7 px-2.5 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
            >
              <Check className="w-3 h-3 mr-1" />
              Adicionar
            </Button>
          </div>
        </div>
      )}

      {lastOverpayment > 0 && (
        <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-1.5 font-semibold">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>
            Cliente já pagou adiantado e há <strong>{formatCurrency(lastOverpayment)}</strong> de diferença a devolver na tela de Entrega/Baixa.
          </span>
        </div>
      )}
    </div>
  );
}

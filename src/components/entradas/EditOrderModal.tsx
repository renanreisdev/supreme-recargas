'use client';

import React, { useEffect, useState } from 'react';
import { Edit3, X, Check } from 'lucide-react';
import { Customer, Profile, ServiceOrder } from '@/types';
import { AppStore } from '@/lib/store';
import { useEscapeKey } from '@/lib/use-escape-key';
import { normalizeSingleSpaceText, sanitizeSingleSpaceInput } from '@/lib/utils';
import { CustomerCombobox } from '@/components/CustomerCombobox';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { toast } from '@/lib/toast';

export interface EditOrderModalProps {
  order: ServiceOrder | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  tenantId: string;
  userName?: string;
}

export function EditOrderModal({
  order,
  isOpen,
  onClose,
  onSuccess,
  tenantId,
  userName = 'Atendente'
}: EditOrderModalProps) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [technicians, setTechnicians] = useState<Profile[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [technicianId, setTechnicianId] = useState('');
  const [fallbackTechOption, setFallbackTechOption] = useState<{ id: string; name: string } | null>(null);
  const [notes, setNotes] = useState('');
  const [internalNotes, setInternalNotes] = useState('');

  useEffect(() => {
    if (isOpen && order) {
      setCustomers(AppStore.getCustomers(tenantId));
      const eligibleTechs = AppStore.getEligibleTechnicians(tenantId);
      setTechnicians(eligibleTechs);
      setCustomerId(order.customer_id || '');

      const itemWithTech = (order.items || []).find(it => Boolean(it.assigned_technician_id));
      const resolvedTechId = order.assigned_technician_id || itemWithTech?.assigned_technician_id || '';
      const resolvedTechName =
        order.assigned_technician_name || itemWithTech?.assigned_technician_name || '';

      setTechnicianId(resolvedTechId);
      if (resolvedTechId && !eligibleTechs.some(t => t.id === resolvedTechId)) {
        setFallbackTechOption({
          id: resolvedTechId,
          name: resolvedTechName || 'Técnico atribuído'
        });
      } else {
        setFallbackTechOption(null);
      }

      setNotes(order.notes || '');
      setInternalNotes(order.internal_notes || '');
    }
  }, [isOpen, order?.id, tenantId]);

  useEscapeKey(isOpen, onClose);

  if (!isOpen || !order) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) {
      toast.warning('Selecione um cliente para a OS.');
      return;
    }

    const tech = technicians.find(t => t.id === technicianId);
    const resolvedTechName =
      tech?.full_name ||
      (fallbackTechOption?.id === technicianId ? fallbackTechOption.name : undefined);
    try {
      AppStore.updateServiceOrderDetails(
        order.id,
        {
          customer_id: customerId,
          assigned_technician_id: technicianId,
          assigned_technician_name: resolvedTechName || undefined,
          notes: normalizeSingleSpaceText(notes),
          internal_notes: normalizeSingleSpaceText(internalNotes)
        },
        userName
      );
      toast.success(`OS #${order.order_number} atualizada com sucesso!`);
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível atualizar a Ordem de Serviço.');
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-150"
      >
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
              <Edit3 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                Editar OS #{order.order_number}
              </h3>
              <p className="text-[11px] text-slate-500">
                Atualize cliente, técnico responsável ou observações da comanda.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar edição"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center mb-1.5">
              <span>Cliente Solicitante</span>
              <span className="text-red-500 font-bold ml-1">*</span>
            </label>
            <CustomerCombobox
              customers={customers}
              selectedCustomerId={customerId}
              onSelect={setCustomerId}
              placeholder="Buscar cliente..."
              required
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
              Técnico Responsável
            </label>
            <Select
              value={technicianId}
              onChange={e => setTechnicianId(e.target.value)}
              className="text-xs rounded-xl h-10"
            >
              <option value="">Nenhum / Atribuir na Oficina</option>
              {fallbackTechOption && (
                <option value={fallbackTechOption.id}>
                  {fallbackTechOption.name} (Atual)
                </option>
              )}
              {technicians.map(tech => (
                <option key={tech.id} value={tech.id}>
                  {tech.full_name} ({tech.group_name || tech.role})
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
              Observações da Comanda (visível ao cliente/bancada)
            </label>
            <textarea
              value={notes}
              onChange={e => setNotes(sanitizeSingleSpaceInput(e.target.value))}
              onBlur={() => setNotes(prev => normalizeSingleSpaceText(prev))}
              placeholder="Ex: Avisar cliente no WhatsApp, prioridade de entrega..."
              className="w-full h-20 p-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none focus:border-emerald-500 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
              Nota Interna (somente equipe)
            </label>
            <textarea
              value={internalNotes}
              onChange={e => setInternalNotes(sanitizeSingleSpaceInput(e.target.value))}
              onBlur={() => setInternalNotes(prev => normalizeSingleSpaceText(prev))}
              placeholder="Observações internas para a equipe..."
              className="w-full h-16 p-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none focus:border-emerald-500 text-slate-900 dark:text-slate-100"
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
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs h-10 px-4 gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Salvar Alterações</span>
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

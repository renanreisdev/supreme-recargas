'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  X,
  PlusCircle,
  ClipboardList,
  Phone,
  Eye,
  User
} from 'lucide-react';
import { Company, CompanySettings, Customer, ServiceOrder } from '@/types';
import { AppStore } from '@/lib/store';
import { useEscapeKey } from '@/lib/use-escape-key';
import {
  formatCurrency,
  formatDateTime,
  getPaymentStatusBadge,
  getStatusBadgeConfig
} from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { OrderDetailsModal } from '@/components/entradas/OrderDetailsModal';

export interface CustomerHistoryModalProps {
  customer: Customer | null;
  isOpen: boolean;
  onClose: () => void;
  company?: Company;
  settings?: CompanySettings;
}

export function CustomerHistoryModal({
  customer,
  isOpen,
  onClose,
  company,
  settings
}: CustomerHistoryModalProps) {
  const [selectedOrderForDetails, setSelectedOrderForDetails] = useState<ServiceOrder | null>(null);

  useEscapeKey(isOpen && !selectedOrderForDetails, onClose);

  const customerOrders = useMemo(() => {
    if (!isOpen || !customer) return [];
    return AppStore.getServiceOrders(customer.tenant_id)
      .filter(o => o.customer_id === customer.id)
      .sort((a, b) => new Date(b.opened_at || b.created_at).getTime() - new Date(a.opened_at || a.created_at).getTime());
  }, [isOpen, customer]);

  if (!isOpen || !customer) return null;

  const activeOrders = customerOrders.filter(o => o.status !== 'CANCELADA');
  const totalSpent = activeOrders.reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);
  const totalPaid = activeOrders.reduce((sum, o) => sum + (Number(o.paid_amount) || 0), 0);
  const totalPending = Math.max(0, totalSpent - totalPaid);

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150"
      >
        <div
          onClick={e => e.stopPropagation()}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-3xl max-h-[90vh] shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
        >
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge className="bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-mono text-[11px]">
                  #{customer.internal_code}
                </Badge>
                <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
                  <User className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="truncate">{customer.name}</span>
                </h3>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                {customer.phone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3 h-3 text-emerald-600" />
                    <span>{customer.phone}</span>
                  </span>
                )}
                {customer.document && <span className="font-mono">• {customer.document}</span>}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Link href={`/entradas/nova?customerId=${customer.id}`}>
                <Button
                  type="button"
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs h-9 rounded-xl px-3 gap-1.5"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>+ Nova OS</span>
                </Button>
              </Link>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar histórico"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-3 gap-3 p-4 border-b border-slate-100 dark:border-slate-800/80 bg-white dark:bg-slate-900 shrink-0">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
              <span className="text-[11px] font-bold text-slate-500 block">Total de OS</span>
              <span className="text-lg font-black text-slate-900 dark:text-white">{customerOrders.length}</span>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-900/50">
              <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 block">Total em Serviços</span>
              <span className="text-lg font-black text-emerald-700 dark:text-emerald-400">{formatCurrency(totalSpent)}</span>
            </div>
            <div className="p-3 rounded-xl bg-amber-50/60 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/50">
              <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300 block">Saldo Pendente</span>
              <span className="text-lg font-black text-amber-700 dark:text-amber-400">{formatCurrency(totalPending)}</span>
            </div>
          </div>

          {/* Orders List */}
          <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
            {customerOrders.length === 0 ? (
              <div className="py-12 text-center space-y-2 text-slate-400 text-xs">
                <ClipboardList className="w-8 h-8 mx-auto opacity-50" />
                <p>Nenhuma Ordem de Serviço registrada para este cliente ainda.</p>
              </div>
            ) : (
              customerOrders.map(order => {
                const statusCfg = getStatusBadgeConfig(order.status);
                const finCfg = getPaymentStatusBadge(order.financial_status);
                const itemsSummary = (order.items || [])
                  .map(it => `${it.model?.name || 'Item'}${it.internal_identifier ? ` (${it.internal_identifier})` : ''}`)
                  .join(', ');

                return (
                  <div
                    key={order.id}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 hover:border-emerald-400/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-xs text-emerald-600 dark:text-emerald-400">
                          #{order.order_number}
                        </span>
                        <Badge className={`${statusCfg.className} text-[10px] font-bold`}>
                          {statusCfg.label}
                        </Badge>
                        <Badge className={`${finCfg.className} text-[10px]`}>
                          {finCfg.label}
                        </Badge>
                        <span className="text-[11px] text-slate-400">
                          {formatDateTime(order.opened_at || order.created_at)}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                        {itemsSummary || `${order.items?.length || 0} item(ns)`}
                      </p>
                      {order.notes?.trim() && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300 truncate">
                          Obs.: {order.notes.trim()}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      <span className="font-black text-sm text-slate-900 dark:text-white">
                        {formatCurrency(order.total_amount)}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setSelectedOrderForDetails(order)}
                        className="h-8 text-xs rounded-xl px-2.5 gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Analisar</span>
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      <OrderDetailsModal
        isOpen={!!selectedOrderForDetails}
        order={selectedOrderForDetails}
        onClose={() => setSelectedOrderForDetails(null)}
        company={company}
        settings={settings}
      />
    </>
  );
}

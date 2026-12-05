'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  X,
  Save,
  BellRing,
  Clock,
  Repeat,
  AlertTriangle,
  MessageCircle,
  Sparkles,
  ExternalLink
} from 'lucide-react';
import { PickupReminderConfig, PickupReminderDispatchMode } from '@/types';
import {
  DEFAULT_PICKUP_REMINDER_CONFIG,
  normalizePickupReminderConfig
} from '@/lib/pickup-reminders';
import { AppStore } from '@/lib/store';
import { useEscapeKey } from '@/lib/use-escape-key';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/lib/toast';

export interface PickupRuleConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  tenantId: string;
  performedByName?: string;
  initialConfig?: PickupReminderConfig | null;
  onSaved: (saved: PickupReminderConfig) => void;
}

export function PickupRuleConfigModal({
  isOpen,
  onClose,
  tenantId,
  performedByName,
  initialConfig,
  onSaved
}: PickupRuleConfigModalProps) {
  useEscapeKey(isOpen, onClose);

  const hasOfficialApiModule = AppStore.isModuleEnabledForTenant(tenantId, 'whatsapp_api');

  const [enabled, setEnabled] = useState(true);
  const [firstAlertDays, setFirstAlertDays] = useState(7);
  const [recurrenceDays, setRecurrenceDays] = useState(5);
  const [maxReminders, setMaxReminders] = useState(4);
  const [criticalDays, setCriticalDays] = useState(30);
  const [dispatchMode, setDispatchMode] = useState<PickupReminderDispatchMode>('MANUAL_WHATSAPP_WEB');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const cfg = normalizePickupReminderConfig(initialConfig);
    setEnabled(cfg.enabled);
    setFirstAlertDays(cfg.first_alert_days);
    setRecurrenceDays(cfg.recurrence_days);
    setMaxReminders(cfg.max_reminders);
    setCriticalDays(cfg.critical_days);
    setDispatchMode(cfg.dispatch_mode);
  }, [isOpen, initialConfig]);

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const normalized = normalizePickupReminderConfig({
        enabled,
        first_alert_days: firstAlertDays,
        recurrence_days: recurrenceDays,
        max_reminders: maxReminders,
        critical_days: criticalDays,
        dispatch_mode: dispatchMode
      });

      AppStore.updateSettings(
        tenantId,
        { pickup_reminder_config: normalized },
        performedByName
      );
      toast.success('Régua de avisos para OS não retiradas salva com sucesso!');
      onSaved(normalized);
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível salvar a configuração da régua.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRestoreDefaults = () => {
    setEnabled(DEFAULT_PICKUP_REMINDER_CONFIG.enabled);
    setFirstAlertDays(DEFAULT_PICKUP_REMINDER_CONFIG.first_alert_days);
    setRecurrenceDays(DEFAULT_PICKUP_REMINDER_CONFIG.recurrence_days);
    setMaxReminders(DEFAULT_PICKUP_REMINDER_CONFIG.max_reminders);
    setCriticalDays(DEFAULT_PICKUP_REMINDER_CONFIG.critical_days);
    setDispatchMode(DEFAULT_PICKUP_REMINDER_CONFIG.dispatch_mode);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pickup-rule-modal-title"
    >
      <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#0e1626] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
              <BellRing className="w-5 h-5" />
            </div>
            <div>
              <h2 id="pickup-rule-modal-title" className="text-base font-extrabold text-slate-900 dark:text-white">
                Configurar Régua de OS Não Retiradas
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Defina prazos, recorrência e canal de disparo dos lembretes desta loja.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title="Fechar (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Enable Switch */}
          <label className="flex items-start gap-3 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 cursor-pointer hover:border-emerald-400 transition-colors">
            <input
              type="checkbox"
              checked={enabled}
              onChange={e => setEnabled(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
            />
            <div>
              <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white block">
                Ativar monitoramento e alertas de retirada pendente
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Quando desativado, o painel continua listando as OS prontas, mas nenhum alerta é marcado como vencido ou disparado automaticamente.
              </span>
            </div>
          </label>

          {/* Numeric Inputs Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-emerald-600" />
                <span>1º Alerta após (dias pronta)</span>
              </label>
              <Input
                type="number"
                min={1}
                max={365}
                value={firstAlertDays}
                onChange={e => setFirstAlertDays(Math.max(1, Number(e.target.value) || 1))}
                className="h-10 text-sm font-bold rounded-xl"
              />
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                Ex.: 7 dias após a conclusão técnica sem retirada.
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Repeat className="w-3.5 h-3.5 text-amber-600" />
                <span>Recorrência (a cada X dias)</span>
              </label>
              <Input
                type="number"
                min={1}
                max={365}
                value={recurrenceDays}
                onChange={e => setRecurrenceDays(Math.max(1, Number(e.target.value) || 1))}
                className="h-10 text-sm font-bold rounded-xl"
              />
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                Intervalo entre o 1º aviso e os lembretes seguintes.
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <MessageCircle className="w-3.5 h-3.5 text-sky-600" />
                <span>Limite de avisos por OS</span>
              </label>
              <Input
                type="number"
                min={0}
                max={50}
                value={maxReminders}
                onChange={e => setMaxReminders(Math.max(0, Number(e.target.value) || 0))}
                className="h-10 text-sm font-bold rounded-xl"
              />
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                Use <strong>0</strong> para continuar alertando sem limite.
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                <span>Atraso Crítico / Prazo (dias)</span>
              </label>
              <Input
                type="number"
                min={2}
                max={365}
                value={criticalDays}
                onChange={e => setCriticalDays(Math.max(2, Number(e.target.value) || 2))}
                className="h-10 text-sm font-bold rounded-xl"
              />
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                Destaca a OS na coluna vermelha (+{Math.max(firstAlertDays + 1, criticalDays)} dias).
              </p>
            </div>
          </div>

          {/* Dispatch Mode Selector */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
              Modo de Disparo dos Lembretes
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setDispatchMode('MANUAL_WHATSAPP_WEB')}
                className={`p-3.5 rounded-xl border text-left transition-all ${
                  dispatchMode === 'MANUAL_WHATSAPP_WEB'
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 ring-2 ring-emerald-500/20'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                  Manual (WhatsApp Web / App)
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Gratuito e 100% no seu controle: o sistema destaca quem venceu hoje e você clica para abrir a conversa pronta.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setDispatchMode('AUTO_WHATSAPP_API')}
                className={`p-3.5 rounded-xl border text-left transition-all ${
                  dispatchMode === 'AUTO_WHATSAPP_API'
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 ring-2 ring-emerald-500/20'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    Automático (API Oficial Meta)
                  </span>
                  {!hasOfficialApiModule && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      PRO
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Dispara automaticamente pela Cloud API da Meta ao atingir o prazo/recorrência (ou em lote com 1 clique).
                </p>
              </button>
            </div>

            {dispatchMode === 'AUTO_WHATSAPP_API' && !hasOfficialApiModule && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    O módulo <strong>API Oficial do WhatsApp</strong> não está ativo no plano atual. Enquanto isso, o botão manual continua funcionando normalmente.
                  </span>
                </div>
                <Link
                  href="/empresa?tab=assinatura"
                  className="font-bold underline shrink-0"
                >
                  Ver plano
                </Link>
              </div>
            )}
          </div>

          {/* Link to customize WhatsApp text */}
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
            <span className="text-slate-600 dark:text-slate-300">
              Deseja personalizar o texto da mensagem de cobrança?
            </span>
            <Link
              href="/empresa?tab=whatsapp"
              className="inline-flex items-center gap-1 font-bold text-emerald-600 dark:text-emerald-400 hover:underline shrink-0"
            >
              <span>Editar Mensagem</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleRestoreDefaults}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              Restaurar padrão (7d / 5d)
            </Button>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                className="h-9 rounded-xl text-xs font-bold"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={isSaving}
                className="h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5 px-4"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSaving ? 'Salvando...' : 'Salvar Régua'}</span>
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

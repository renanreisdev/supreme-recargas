'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  ExternalLink,
  RefreshCw,
  Server,
  ShieldCheck,
  X
} from 'lucide-react';
import { CompanySettings, LanHubHealthStatus, SyncOperationMode } from '@/types';
import {
  lanHubClient,
  resolveHubReconnectState,
  testLanHubConnection
} from '@/lib/lan-hub-client';
import { AppStore } from '@/lib/store';
import { useEscapeKey } from '@/lib/use-escape-key';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';

export interface HubConnectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  syncState: {
    isOnline: boolean;
    pendingCount: number;
    conflictCount: number;
    isSyncing: boolean;
    mode: SyncOperationMode;
    lanHubConnected: boolean;
    lanHubClients: number;
  };
  companyId: string;
  companySettings: CompanySettings | null;
  onSyncCloudNow: () => Promise<void>;
  isSyncingCloud: boolean;
}

export function HubConnectionModal({
  isOpen,
  onClose,
  syncState,
  companyId,
  companySettings,
  onSyncCloudNow,
  isSyncingCloud
}: HubConnectionModalProps) {
  const [isTesting, setIsTesting] = useState(false);
  const [awaitingCertReturn, setAwaitingCertReturn] = useState(false);
  const [lastHealth, setLastHealth] = useState<LanHubHealthStatus | null>(null);

  useEscapeKey(isOpen, onClose);

  const hubState = resolveHubReconnectState({
    syncMode: syncState.mode,
    printDispatchMode: companySettings?.print_dispatch_mode,
    companyHubUrl: companySettings?.lan_hub_url,
    lanHubConnected: syncState.lanHubConnected
  });

  const handleTestAndReconnect = useCallback(async () => {
    if (!hubState.effectiveHubUrl) return;
    setIsTesting(true);
    try {
      const health = await testLanHubConnection(
        hubState.effectiveHubUrl,
        companySettings?.lan_hub_token,
        companySettings?.lan_hub_port || 4321
      );
      setLastHealth(health);

      if (health.ok) {
        if (companyId) {
          AppStore.syncLanHubConnection(companyId);
        }
        lanHubClient.reconnectNow();
        toast.success('Hub Local conectado com sucesso neste computador!');
      } else {
        toast.warning(
          health.needsCertTrust
            ? 'Abra o endereço do Hub, clique em Avançado → Ir para o endereço, e depois clique em Testar.'
            : health.error || 'Não foi possível conectar ao Hub Local neste momento.'
        );
      }
    } finally {
      setIsTesting(false);
    }
  }, [
    hubState.effectiveHubUrl,
    companySettings?.lan_hub_token,
    companySettings?.lan_hub_port,
    companyId
  ]);

  useEffect(() => {
    if (!isOpen) {
      setAwaitingCertReturn(false);
      setLastHealth(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !awaitingCertReturn) return;

    const triggerOnReturn = () => {
      if (document.visibilityState === 'hidden') return;
      setAwaitingCertReturn(false);
      void handleTestAndReconnect();
    };

    window.addEventListener('focus', triggerOnReturn);
    document.addEventListener('visibilitychange', triggerOnReturn);
    return () => {
      window.removeEventListener('focus', triggerOnReturn);
      document.removeEventListener('visibilitychange', triggerOnReturn);
    };
  }, [isOpen, awaitingCertReturn, handleTestAndReconnect]);

  if (!isOpen) return null;

  const isConnected = syncState.lanHubConnected || Boolean(lastHealth?.ok);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-[#0e1626] border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl animate-in zoom-in-95 duration-150"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 ${
                isConnected
                  ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20'
                  : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
              }`}
            >
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                Conexão com o Hub Local
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Libere o acesso do navegador e reconecte este computador ao servidor local.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Status Pills */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                  Nuvem (Internet)
                </span>
                {syncState.isOnline ? (
                  <Cloud className="w-4 h-4 text-emerald-500" />
                ) : (
                  <CloudOff className="w-4 h-4 text-amber-500" />
                )}
              </div>
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                {syncState.isOnline ? 'Online' : 'Offline'}
              </div>
              <button
                type="button"
                disabled={isSyncingCloud}
                onClick={() => void onSyncCloudNow()}
                className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 pt-0.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${isSyncingCloud ? 'animate-spin' : ''}`} />
                <span>{isSyncingCloud ? 'Sincronizando...' : 'Sincronizar Nuvem Agora'}</span>
              </button>
            </div>

            <div
              className={`p-3 rounded-2xl border space-y-1 ${
                isConnected
                  ? 'border-purple-300/70 dark:border-purple-800/70 bg-purple-50/60 dark:bg-purple-950/20'
                  : 'border-amber-300/80 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  Hub Local (este PC)
                </span>
                {isConnected ? (
                  <CheckCircle2 className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                )}
              </div>
              <div
                className={`text-xs font-extrabold ${
                  isConnected
                    ? 'text-purple-700 dark:text-purple-300'
                    : 'text-amber-800 dark:text-amber-300'
                }`}
              >
                {isConnected
                  ? `Conectado (${syncState.lanHubClients || 1} PC${(syncState.lanHubClients || 1) > 1 ? 's' : ''})`
                  : 'Desconectado neste navegador'}
              </div>
              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                {hubState.effectiveHubUrl || 'Endereço não configurado'}
              </div>
            </div>
          </div>

          {/* 2-Step Reconnect Card (always accessible, highlighted when disconnected) */}
          {!isConnected ? (
            <div className="p-4 rounded-2xl border border-amber-300/70 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/20 space-y-3">
              <div className="text-xs font-black text-slate-900 dark:text-white">
                Como reconectar este computador em 2 passos simples:
              </div>

              {hubState.certUrl && (
                <div className="p-3 rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Passo 1: Liberar o certificado de segurança local
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Clique abaixo. Na aba que abrir, clique em <strong>Avançado</strong> →{' '}
                    <strong>Ir para o endereço (não seguro)</strong> e volte para esta janela.
                  </p>
                  <a
                    href={hubState.certUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setAwaitingCertReturn(true)}
                    className="w-full inline-flex items-center justify-center gap-2 h-9 px-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-extrabold transition-colors shadow-xs"
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>1. Abrir e Liberar Certificado do Hub</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                  {awaitingCertReturn && (
                    <div className="text-[10.5px] font-semibold text-purple-700 dark:text-purple-300">
                      Aguardando você aceitar o certificado na outra aba — reconexão automática ao voltar...
                    </div>
                  )}
                </div>
              )}

              <div className="p-3 rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  {hubState.certUrl ? 'Passo 2: Reconectar agora' : 'Reconectar ao Hub Local'}
                </div>
                <Button
                  type="button"
                  onClick={() => void handleTestAndReconnect()}
                  disabled={isTesting || !hubState.effectiveHubUrl}
                  className="w-full h-9 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold gap-2 rounded-xl"
                >
                  <RefreshCw className={`w-4 h-4 ${isTesting ? 'animate-spin' : ''}`} />
                  <span>
                    {isTesting
                      ? 'Testando conexão com o Hub...'
                      : hubState.certUrl
                        ? '2. Testar e Reconectar Agora'
                        : 'Testar e Reconectar Agora'}
                  </span>
                </Button>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-2xl border border-emerald-300/70 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/25 space-y-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-black text-emerald-900 dark:text-emerald-200">
                    Hub Local conectado e funcionando normalmente!
                  </div>
                  <p className="text-[11px] text-emerald-800/90 dark:text-emerald-300/90 mt-0.5">
                    Este computador está sincronizando em tempo real pela rede local e pronto para impressão direta.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleTestAndReconnect()}
                  disabled={isTesting}
                  className="h-8 text-xs font-bold gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isTesting ? 'animate-spin' : ''}`} />
                  <span>{isTesting ? 'Testando...' : 'Testar Conexão'}</span>
                </Button>
                {hubState.certUrl && (
                  <a
                    href={hubState.certUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Abrir Certificado</span>
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Feedback message if last test failed */}
          {lastHealth && !lastHealth.ok && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-[11px] text-rose-800 dark:text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <div className="space-y-1">
                <div className="font-bold">O Hub ainda não respondeu neste navegador</div>
                <div>{lastHealth.error}</div>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex justify-end">
          <Button type="button" variant="outline" size="sm" onClick={onClose} className="h-8 text-xs font-bold">
            Fechar
          </Button>
        </div>
      </div>
    </div>
  );
}

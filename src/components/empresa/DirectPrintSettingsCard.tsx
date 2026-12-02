'use client';

import React, { useState, useEffect } from 'react';
import {
  Printer,
  Wifi,
  Monitor,
  Server,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Download,
  Scissors,
  Zap
} from 'lucide-react';
import {
  CompanySettings,
  DirectPrinterMode,
  HubPrinterInfo,
  PrintDispatchMode,
  TerminalPrinterConfig
} from '@/types';
import { testLanHubConnection } from '@/lib/lan-hub-client';
import {
  fetchHubPrinters,
  getTerminalPrinterConfig,
  resolvePrintHubConnection,
  saveTerminalPrinterConfig,
  sendTestPrintToHub
} from '@/lib/direct-print';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/lib/toast';

export interface DirectPrintSettingsCardProps {
  settings: CompanySettings;
  printerPaperWidth: '58mm' | '80mm';
  printDispatchMode: PrintDispatchMode;
  onChangePrintDispatchMode: (v: PrintDispatchMode) => void;
  directPrintOnButtonClick: boolean;
  onChangeDirectPrintOnButtonClick: (v: boolean) => void;
  allowPerTerminalPrinter: boolean;
  onChangeAllowPerTerminalPrinter: (v: boolean) => void;
  defaultPrinterMode: DirectPrinterMode;
  onChangeDefaultPrinterMode: (v: DirectPrinterMode) => void;
  defaultPrinterName: string;
  onChangeDefaultPrinterName: (v: string) => void;
  defaultPrinterHost: string;
  onChangeDefaultPrinterHost: (v: string) => void;
  defaultPrinterPort: string;
  onChangeDefaultPrinterPort: (v: string) => void;
  printerAutoCut: boolean;
  onChangePrinterAutoCut: (v: boolean) => void;
}

export function DirectPrintSettingsCard({
  settings,
  printerPaperWidth,
  printDispatchMode,
  onChangePrintDispatchMode,
  directPrintOnButtonClick,
  onChangeDirectPrintOnButtonClick,
  allowPerTerminalPrinter,
  onChangeAllowPerTerminalPrinter,
  defaultPrinterMode,
  onChangeDefaultPrinterMode,
  defaultPrinterName,
  onChangeDefaultPrinterName,
  defaultPrinterHost,
  onChangeDefaultPrinterHost,
  defaultPrinterPort,
  onChangeDefaultPrinterPort,
  printerAutoCut,
  onChangePrinterAutoCut
}: DirectPrintSettingsCardProps) {
  const [hubStatus, setHubStatus] = useState<{
    checked: boolean;
    ok: boolean;
    version?: string;
    printingSupported?: boolean;
    error?: string;
  }>({ checked: false, ok: false });
  const [printers, setPrinters] = useState<HubPrinterInfo[]>([]);
  const [defaultWinPrinter, setDefaultWinPrinter] = useState('');
  const [isLoadingPrinters, setIsLoadingPrinters] = useState(false);
  const [isTestingCompany, setIsTestingCompany] = useState(false);
  const [isTestingLocal, setIsTestingLocal] = useState(false);

  const [localCfg, setLocalCfg] = useState<TerminalPrinterConfig>(() => getTerminalPrinterConfig());

  const paperMm: 58 | 80 = printerPaperWidth === '58mm' ? 58 : 80;

  const checkHubAndPrinters = async (showFeedback = false) => {
    setIsLoadingPrinters(true);
    try {
      const { hubUrl, token } = resolvePrintHubConnection(settings);
      const health = await testLanHubConnection(hubUrl, token, settings.lan_hub_port || 4321);
      setHubStatus({
        checked: true,
        ok: health.ok,
        version: health.version,
        printingSupported: health.printingSupported,
        error: health.error
      });

      if (health.ok && health.printingSupported) {
        const res = await fetchHubPrinters(settings);
        if (res.ok) {
          setPrinters(res.printers);
          setDefaultWinPrinter(res.defaultPrinter || '');
          if (showFeedback) {
            toast.success(`${res.printers.length} impressora(s) detectada(s) no AgilOS-Hub!`);
          }
        } else if (showFeedback && res.error) {
          toast.warning(res.error);
        }
      } else if (showFeedback) {
        if (health.ok && !health.printingSupported) {
          toast.warning(`AgilOS-Hub v${health.version || '1.1'} conectado, mas a Impressão Direta requer o Hub v1.2.0.`);
        } else {
          toast.warning(health.error || 'AgilOS-Hub não encontrado neste PC ou na rede.');
        }
      }
    } finally {
      setIsLoadingPrinters(false);
    }
  };

  useEffect(() => {
    setLocalCfg(getTerminalPrinterConfig());
    if (printDispatchMode === 'HUB_DIRECT') {
      void checkHubAndPrinters(false);
    }
  }, [printDispatchMode, settings.lan_hub_url, settings.lan_hub_token]);

  const handleTestCompanyPrinter = async () => {
    setIsTestingCompany(true);
    try {
      const res = await sendTestPrintToHub(settings, {
        mode: defaultPrinterMode,
        printerName: defaultPrinterName,
        networkHost: defaultPrinterHost,
        networkPort: Number(defaultPrinterPort) || 9100,
        paperWidthMm: paperMm,
        autoCut: printerAutoCut
      });
      if (res.ok) {
        toast.success(`Página de teste enviada para ${res.target || 'impressora padrão'}!`);
      } else {
        toast.error(res.error || 'Falha ao testar impressora padrão.');
      }
    } finally {
      setIsTestingCompany(false);
    }
  };

  const handleUpdateLocalCfg = (patch: Partial<TerminalPrinterConfig>) => {
    const updated = saveTerminalPrinterConfig(patch);
    setLocalCfg(updated);
  };

  const handleTestLocalPrinter = async () => {
    setIsTestingLocal(true);
    try {
      const res = await sendTestPrintToHub(settings, {
        mode: localCfg.mode,
        printerName: localCfg.printerName,
        networkHost: localCfg.networkHost,
        networkPort: Number(localCfg.networkPort) || 9100,
        paperWidthMm: localCfg.paperWidthMm || paperMm,
        autoCut: localCfg.autoCut !== false
      });
      if (res.ok) {
        toast.success(`Teste deste computador enviado para ${res.target}!`);
      } else {
        toast.error(res.error || 'Falha ao testar impressora deste computador.');
      }
    } finally {
      setIsTestingLocal(false);
    }
  };

  const renderPrinterTargetFields = (
    modeValue: DirectPrinterMode,
    onModeChange: (m: DirectPrinterMode) => void,
    hostValue: string,
    onHostChange: (h: string) => void,
    portValue: string,
    onPortChange: (p: string) => void,
    nameValue: string,
    onNameChange: (n: string) => void,
    cutValue: boolean,
    onCutChange: (c: boolean) => void
  ) => (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
            Tipo / Conexão da Impressora
          </label>
          <Select
            value={modeValue}
            onChange={e => onModeChange(e.target.value as DirectPrinterMode)}
            className="text-xs rounded-xl font-semibold"
          >
            <option value="ESC_POS_NETWORK">Térmica ESC/POS na Rede (IP:9100 — 80mm / 58mm)</option>
            <option value="ESC_POS_WINDOWS">Térmica ESC/POS no Windows (USB / Compartilhada)</option>
            <option value="WINDOWS_GDI">Qualquer Impressora do Windows (A4 / Laser / Jato de Tinta)</option>
          </Select>
        </div>

        {modeValue === 'ESC_POS_NETWORK' ? (
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                IP / Endereço na Rede
              </label>
              <Input
                value={hostValue}
                onChange={e => onHostChange(e.target.value)}
                placeholder="Ex: 192.168.1.50"
                className="text-xs rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Porta TCP
              </label>
              <Input
                type="number"
                value={portValue}
                onChange={e => onPortChange(e.target.value)}
                placeholder="9100"
                className="text-xs rounded-xl font-mono"
              />
            </div>
          </div>
        ) : (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                Impressora Instalada no Windows
              </label>
              <button
                type="button"
                onClick={() => void checkHubAndPrinters(true)}
                className="text-[10px] font-bold text-emerald-600 hover:underline flex items-center gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${isLoadingPrinters ? 'animate-spin' : ''}`} />
                <span>Detectar</span>
              </button>
            </div>
            {printers.length > 0 ? (
              <Select
                value={printers.some(p => p.name === nameValue) ? nameValue : '__CUSTOM__'}
                onChange={e => {
                  if (e.target.value !== '__CUSTOM__') {
                    onNameChange(e.target.value);
                  }
                }}
                className="text-xs rounded-xl font-semibold"
              >
                <option value="">-- Selecione a impressora --</option>
                {printers.map(p => (
                  <option key={p.name} value={p.name}>
                    {p.name}
                    {p.isDefault ? ' (Padrão Windows)' : ''}
                    {p.isNetwork ? ' [Rede]' : ''}
                  </option>
                ))}
                <option value="__CUSTOM__">Digitar nome manualmente...</option>
              </Select>
            ) : (
              <Input
                value={nameValue}
                onChange={e => onNameChange(e.target.value)}
                placeholder={defaultWinPrinter || 'Ex: EPSON TM-T20 Receipt'}
                className="text-xs rounded-xl"
              />
            )}
            {printers.length > 0 && !printers.some(p => p.name === nameValue) && (
              <Input
                value={nameValue}
                onChange={e => onNameChange(e.target.value)}
                placeholder="Nome exato da impressora no Windows..."
                className="text-xs rounded-xl mt-1.5"
              />
            )}
          </div>
        )}
      </div>

      {modeValue !== 'WINDOWS_GDI' && (
        <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={cutValue}
            onChange={e => onCutChange(e.target.checked)}
            className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
          />
          <Scissors className="w-3.5 h-3.5 text-slate-500" />
          <span>Acionar corte automático / guilhotina ao final de cada via (ESC/POS)</span>
        </label>
      )}
    </div>
  );

  return (
    <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <Zap className="w-4 h-4 text-emerald-600" />
            <span>0. Impressora Padrão &amp; Impressão Direta (Sem Ctrl+P)</span>
          </h4>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Defina se o sistema abre a janela do navegador ou imprime silenciosamente direto na impressora escolhida via AgilOS-Hub.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void checkHubAndPrinters(true)}
          disabled={isLoadingPrinters}
          className="h-8 text-[11px] font-bold rounded-xl gap-1.5 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoadingPrinters ? 'animate-spin' : ''}`} />
          <span>Verificar Hub / Impressoras</span>
        </Button>
      </div>

      {/* Mode Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onChangePrintDispatchMode('BROWSER')}
          className={`p-3 rounded-xl border text-left transition-all ${
            printDispatchMode === 'BROWSER'
              ? 'bg-white dark:bg-slate-900 border-emerald-500 ring-2 ring-emerald-500/20'
              : 'bg-white/70 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Printer className="w-3.5 h-3.5 text-slate-500" />
              Navegador (Ctrl+P Padrão)
            </span>
            {printDispatchMode === 'BROWSER' && (
              <Badge className="bg-emerald-100 text-emerald-700 text-[10px]">Ativo</Badge>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-1 leading-snug">
            Abre a tela visual da comanda e o diálogo de impressão do navegador para escolher a impressora.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onChangePrintDispatchMode('HUB_DIRECT')}
          className={`p-3 rounded-xl border text-left transition-all ${
            printDispatchMode === 'HUB_DIRECT'
              ? 'bg-white dark:bg-slate-900 border-emerald-500 ring-2 ring-emerald-500/20'
              : 'bg-white/70 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Wifi className="w-3.5 h-3.5 text-emerald-600" />
              Impressão Direta (Sem Ctrl+P)
            </span>
            {printDispatchMode === 'HUB_DIRECT' && (
              <Badge className="bg-emerald-600 text-white text-[10px]">Ativo</Badge>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-1 leading-snug">
            Imprime silenciosamente via AgilOS-Hub na térmica de rede ou em qualquer impressora configurada.
          </p>
        </button>
      </div>

      {printDispatchMode === 'HUB_DIRECT' && (
        <div className="space-y-4 pt-1">
          {/* Hub Status Banner */}
          {hubStatus.checked && (
            <div
              className={`p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                hubStatus.ok && hubStatus.printingSupported
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-200'
                  : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-200'
              }`}
            >
              <div className="flex items-start gap-2">
                {hubStatus.ok && hubStatus.printingSupported ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div>
                  {hubStatus.ok && hubStatus.printingSupported ? (
                    <span>
                      <strong>AgilOS-Hub v{hubStatus.version} conectado</strong> com Servidor de Impressão Direta ativo ({printers.length} impressora(s) no Windows).
                    </span>
                  ) : hubStatus.ok && !hubStatus.printingSupported ? (
                    <span>
                      Seu <strong>AgilOS-Hub (v{hubStatus.version || '1.1'})</strong> está conectado, mas precisa ser atualizado para <strong>v1.2.0</strong> para liberar a impressão direta sem Ctrl+P.
                    </span>
                  ) : (
                    <span>
                      {hubStatus.error || 'AgilOS-Hub não alcançado agora.'} Se o Hub estiver offline na hora da impressão, o sistema abre o Ctrl+P automaticamente como fallback.
                    </span>
                  )}
                </div>
              </div>

              {(!hubStatus.ok || !hubStatus.printingSupported) && (
                <a
                  href="/downloads/AgilOS-Hub-Setup.exe"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Baixar Hub v1.2.0</span>
                </a>
              )}
            </div>
          )}

          {/* Scope: Single Company Printer vs Per-PC Override */}
          <div className="p-3.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
            <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5 text-emerald-600" />
              <span>Escopo da Impressora Padrão</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChangeAllowPerTerminalPrinter(false)}
                className={`py-2 px-3 rounded-xl text-left text-xs border transition-all ${
                  !allowPerTerminalPrinter
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-bold'
                    : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <div>Impressora Única na Empresa</div>
                <div className="text-[10px] font-normal opacity-80 mt-0.5">
                  Todos os PCs imprimem na impressora padrão abaixo.
                </div>
              </button>

              <button
                type="button"
                onClick={() => onChangeAllowPerTerminalPrinter(true)}
                className={`py-2 px-3 rounded-xl text-left text-xs border transition-all ${
                  allowPerTerminalPrinter
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-bold'
                    : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <div>Configurável por Computador</div>
                <div className="text-[10px] font-normal opacity-80 mt-0.5">
                  Usa a da empresa como padrão, permitindo definir outra em cada PC.
                </div>
              </button>
            </div>
          </div>

          {/* Company Default Printer */}
          <div className="p-3.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Printer className="w-3.5 h-3.5 text-emerald-600" />
                <span>Impressora Padrão da Empresa</span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleTestCompanyPrinter()}
                disabled={isTestingCompany}
                className="h-7 text-[11px] font-bold rounded-lg gap-1"
              >
                <Printer className="w-3 h-3" />
                <span>{isTestingCompany ? 'Imprimindo Teste...' : 'Imprimir Teste (Empresa)'}</span>
              </Button>
            </div>

            {renderPrinterTargetFields(
              defaultPrinterMode,
              onChangeDefaultPrinterMode,
              defaultPrinterHost,
              onChangeDefaultPrinterHost,
              defaultPrinterPort,
              onChangeDefaultPrinterPort,
              defaultPrinterName,
              onChangeDefaultPrinterName,
              printerAutoCut,
              onChangePrinterAutoCut
            )}

            <label className="flex items-start gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={directPrintOnButtonClick}
                onChange={e => onChangeDirectPrintOnButtonClick(e.target.checked)}
                className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 mt-0.5"
              />
              <div>
                <span className="text-slate-900 dark:text-slate-100">
                  Ao clicar em &quot;Imprimir&quot; nas listas ou no modal, enviar direto sem abrir Ctrl+P
                </span>
                <p className="text-[10px] text-slate-400 font-normal">
                  Mesmo com essa opção ativa, você continua tendo um atalho secundário caso precise apenas visualizar a comanda na tela.
                </p>
              </div>
            </label>
          </div>

          {/* Local PC Override */}
          {allowPerTerminalPrinter && (
            <div className="p-3.5 bg-blue-50/50 dark:bg-blue-950/20 rounded-xl border border-blue-200/80 dark:border-blue-900/50 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-bold text-blue-950 dark:text-blue-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={localCfg.enabled}
                    onChange={e => handleUpdateLocalCfg({ enabled: e.target.checked })}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                  />
                  <Monitor className="w-3.5 h-3.5 text-blue-600" />
                  <span>Usar uma impressora diferente apenas neste computador</span>
                </label>

                {localCfg.enabled && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleTestLocalPrinter()}
                    disabled={isTestingLocal}
                    className="h-7 text-[11px] font-bold rounded-lg gap-1 bg-white dark:bg-slate-900"
                  >
                    <Printer className="w-3 h-3" />
                    <span>{isTestingLocal ? 'Testando...' : 'Testar Deste PC'}</span>
                  </Button>
                )}
              </div>

              {localCfg.enabled ? (
                <div className="space-y-2">
                  {renderPrinterTargetFields(
                    localCfg.mode,
                    mode => handleUpdateLocalCfg({ mode }),
                    localCfg.networkHost || '',
                    networkHost => handleUpdateLocalCfg({ networkHost }),
                    String(localCfg.networkPort || 9100),
                    p => handleUpdateLocalCfg({ networkPort: Number(p) || 9100 }),
                    localCfg.printerName || '',
                    printerName => handleUpdateLocalCfg({ printerName }),
                    localCfg.autoCut !== false,
                    autoCut => handleUpdateLocalCfg({ autoCut })
                  )}
                  <p className="text-[10px] text-blue-700 dark:text-blue-300 font-medium">
                    Salvo automaticamente apenas neste navegador/computador (sem alterar o padrão dos demais PCs).
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-blue-800/80 dark:text-blue-300/80">
                  Este computador está herdando a <strong>Impressora Padrão da Empresa</strong> configurada acima.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

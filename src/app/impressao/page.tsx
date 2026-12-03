'use client';

import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { 
  Printer, 
  QrCode, 
  Sparkles, 
  Sliders, 
  Check, 
  Eye, 
  Copy, 
  ExternalLink,
  Scissors,
  FileCheck,
  Tag,
  Settings,
  ChevronLeft,
  Monitor,
  Zap,
  RefreshCw
} from 'lucide-react';
import QRCode from 'qrcode';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { AppStore, resolveReceiptCopyConfig } from '@/lib/store';
import { getReceiptFontCss, resolveReceiptStyleConfig } from '@/lib/receipt-layout';
import { ReceiptCopyRenderer } from '@/components/impressao/ReceiptCopyRenderer';
import {
  fetchHubPrinters,
  getTerminalPrinterConfig,
  printServiceOrderDirect,
  resolveEffectivePrinterConfig,
  saveTerminalPrinterConfig,
  sendTestPrintToHub
} from '@/lib/direct-print';
import { ServiceOrder, ReceiptCopyConfig, HubPrinterInfo, TerminalPrinterConfig, DirectPrinterMode } from '@/types';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/lib/toast';

function ThermalPrintContent() {
  const searchParams = useSearchParams();
  const orderIdParam = searchParams.get('orderId') || searchParams.get('entry');
  const typeParam = searchParams.get('type') as 'entry' | 'delivery' | 'label' | null;
  const copiesParam = searchParams.get('copies');
  const autoprintParam = searchParams.get('autoprint') === '1';
  const { currentCompany, hasPermission } = useAuth();

  const [settings, setSettings] = useState(() => AppStore.getSettings(currentCompany.id));
  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string>(orderIdParam || '');
  const [paperWidth, setPaperWidth] = useState<number>(() => {
    const s = AppStore.getSettings(currentCompany.id);
    return s.printer_paper_width === '58mm' ? 58 : 80;
  });
  const [printCopies, setPrintCopies] = useState<1 | 2>(() => {
    if (copiesParam === '1') return 1;
    if (copiesParam === '2') return 2;
    const s = AppStore.getSettings(currentCompany.id);
    return (typeParam === 'delivery' ? s.print_delivery_copies || 1 : s.print_entry_copies || 2) as 1 | 2;
  });
  const [documentType, setDocumentType] = useState<'entry' | 'delivery' | 'label'>(
    typeParam === 'delivery' ? 'delivery' : typeParam === 'label' ? 'label' : 'entry'
  );
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [isDirectPrinting, setIsDirectPrinting] = useState(false);
  const [showLocalPrinterPanel, setShowLocalPrinterPanel] = useState(false);
  const [localPrinterCfg, setLocalPrinterCfg] = useState<TerminalPrinterConfig>(() => getTerminalPrinterConfig());
  const [hubPrinters, setHubPrinters] = useState<HubPrinterInfo[]>([]);
  const hasAutoPrintedRef = useRef(false);

  useEffect(() => {
    const syncData = () => {
      const data = AppStore.getServiceOrders(currentCompany.id);
      setOrders(data);
      const sets = AppStore.getSettings(currentCompany.id);
      setSettings(sets);

      if (sets.printer_paper_width === '58mm') {
        setPaperWidth(58);
      } else if (sets.printer_paper_width === '80mm') {
        setPaperWidth(80);
      }

      if (!selectedOrderId && data.length > 0) {
        setSelectedOrderId(data[0].id);
      }
    };

    syncData();
    window.addEventListener('supreme_store_updated', syncData);
    return () => window.removeEventListener('supreme_store_updated', syncData);
  }, [currentCompany.id, selectedOrderId]);

  const currentOrder = orders.find(o => o.id === selectedOrderId || o.order_number === selectedOrderId) || orders[0];

  useEffect(() => {
    if (currentOrder) {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const trackingPath = `/acompanhar/${encodeURIComponent(currentOrder.tracking_token || currentOrder.order_number)}`;
      const trackingUrl = `${origin}${trackingPath}`;

      QRCode.toDataURL(trackingUrl, {
        width: 180,
        margin: 1,
        color: {
          dark: '#000000',
          light: '#ffffff'
        },
        errorCorrectionLevel: 'M'
      })
        .then(url => setQrCodeDataUrl(url))
        .catch(err => console.error('Erro ao gerar QR Code:', err));
    }
  }, [currentOrder]);

  useEffect(() => {
    if (!autoprintParam || hasAutoPrintedRef.current || !currentOrder) return;
    const c1 = resolveReceiptCopyConfig(settings, 1);
    const c2 = resolveReceiptCopyConfig(settings, 2);
    const needsQr = c1?.show_qr_code || c2?.show_qr_code;
    if (needsQr && !qrCodeDataUrl && documentType !== 'label') return;
    hasAutoPrintedRef.current = true;
    const timer = setTimeout(() => {
      window.print();
    }, 250);
    return () => clearTimeout(timer);
  }, [autoprintParam, currentOrder, qrCodeDataUrl, documentType, settings]);

  const effectiveTarget = resolveEffectivePrinterConfig(settings);

  const handleLoadHubPrinters = async () => {
    const res = await fetchHubPrinters(settings);
    if (res.ok) {
      setHubPrinters(res.printers);
      toast.success(`${res.printers.length} impressora(s) encontrada(s) no Hub.`);
    } else if (res.error) {
      toast.warning(res.error);
    }
  };

  const handleDirectPrintNow = async () => {
    if (!currentOrder) return;
    if (documentType === 'label') {
      toast.info('Etiquetas individuais usam a impressão do navegador.');
      window.print();
      return;
    }
    setIsDirectPrinting(true);
    try {
      const res = await printServiceOrderDirect(currentOrder, currentCompany, settings, {
        docType: documentType === 'delivery' ? 'delivery' : 'entry',
        copies: printCopies
      });
      if (res.ok) {
        toast.success(`Comanda #${currentOrder.order_number} impressa direto em ${res.target || 'impressora padrão'}!`);
      } else {
        toast.error(res.error || 'Falha ao imprimir direto no Hub.');
      }
    } finally {
      setIsDirectPrinting(false);
    }
  };

  const handleTriggerPrint = () => {
    window.print();
  };

  const handleCopyLink = () => {
    if (typeof window !== 'undefined' && currentOrder) {
      const trackingPath = `/acompanhar/${encodeURIComponent(currentOrder.tracking_token || currentOrder.order_number)}`;
      const url = `${window.location.origin}${trackingPath}`;
      navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  if (!hasPermission('print_ticket') && !hasPermission('orders_print')) {
    return (
      <div className="max-w-2xl mx-auto mt-10 p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm text-center space-y-4">
        <div className="w-14 h-14 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-600 flex items-center justify-center mx-auto">
          <Printer className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Acesso Restrito à Impressão</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Seu usuário não possui permissão para emitir e imprimir comprovantes.
        </p>
        <div className="pt-2">
          <Link href="/dashboard">
            <Button className="bg-slate-900 text-white font-bold">Voltar ao Painel</Button>
          </Link>
        </div>
      </div>
    );
  }

  const receiptStyle = resolveReceiptStyleConfig(settings);
  const copy1Config = resolveReceiptCopyConfig(settings, 1);
  const copy2Config = resolveReceiptCopyConfig(settings, 2);

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-20">
      {/* Controls Toolbar (hidden on actual paper print) */}
      <Card className="no-print shadow-sm border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <CardHeader className="pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Link href="/entradas">
                <Button variant="ghost" size="sm" className="h-8 w-8 p-0 rounded-xl">
                  <ChevronLeft className="w-4 h-4" />
                </Button>
              </Link>
              <div>
                <CardTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Printer className="w-5 h-5 text-emerald-600" />
                  <span>Emissor de Comandas & Comprovantes Térmicos</span>
                </CardTitle>
                <CardDescription className="text-xs">
                  Imprima em 1 ou 2 vias para bobinas de 58mm ou 80mm com QR Code de rastreio online.
                </CardDescription>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link href="/empresa?tab=impressao">
                <Button variant="outline" size="sm" className="text-xs font-bold gap-1.5 h-9 rounded-xl">
                  <Settings className="w-3.5 h-3.5" />
                  <span>Configurar Impressão</span>
                </Button>
              </Link>

              {settings.print_dispatch_mode === 'HUB_DIRECT' && documentType !== 'label' && (
                <Button
                  type="button"
                  onClick={() => void handleDirectPrintNow()}
                  disabled={isDirectPrinting}
                  className="bg-emerald-600 hover:bg-emerald-700 font-bold text-white text-xs gap-2 shadow-md h-9 px-4 rounded-xl"
                >
                  <Zap className="w-4 h-4" />
                  <span>{isDirectPrinting ? 'Imprimindo...' : 'Imprimir Direto (Sem Ctrl+P)'}</span>
                </Button>
              )}

              <Button
                onClick={handleTriggerPrint}
                variant={settings.print_dispatch_mode === 'HUB_DIRECT' && documentType !== 'label' ? 'outline' : 'default'}
                className={
                  settings.print_dispatch_mode === 'HUB_DIRECT' && documentType !== 'label'
                    ? 'font-bold text-xs gap-2 h-9 px-3 rounded-xl'
                    : 'bg-emerald-600 hover:bg-emerald-700 font-bold text-white text-xs gap-2 shadow-md h-9 px-4 rounded-xl'
                }
              >
                <Printer className="w-4 h-4" />
                <span>{settings.print_dispatch_mode === 'HUB_DIRECT' ? 'Navegador (Ctrl+P)' : 'Imprimir Agora (Ctrl+P)'}</span>
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            {/* Select OS */}
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 block">
                Selecionar Ordem de Serviço
              </label>
              <Select
                value={selectedOrderId}
                onChange={e => setSelectedOrderId(e.target.value)}
                className="text-xs font-mono font-bold rounded-xl"
              >
                {orders.map(o => (
                  <option key={o.id} value={o.id}>
                    {o.order_number} — {o.customer?.name} ({o.items?.length || 0} itens)
                  </option>
                ))}
              </Select>
            </div>

            {/* Document Type */}
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 block">
                Tipo de Comprovante
              </label>
              <Select
                value={documentType}
                onChange={e => setDocumentType(e.target.value as any)}
                className="text-xs font-bold rounded-xl"
              >
                <option value="entry">Comprovante de Entrada (OS Aberta)</option>
                <option value="delivery">Comprovante de Saída (Entrega / Baixa)</option>
                <option value="label">Etiquetas Individuais de Item</option>
              </Select>
            </div>

            {/* Vias (Copies) */}
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 block">
                Quantidade de Vias
              </label>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setPrintCopies(1)}
                  className={`flex-1 py-1.5 px-2 rounded-xl text-xs font-bold border transition-all ${
                    printCopies === 1
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  1 Via
                </button>
                <button
                  type="button"
                  onClick={() => setPrintCopies(2)}
                  className={`flex-1 py-1.5 px-2 rounded-xl text-xs font-bold border transition-all ${
                    printCopies === 2
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  2 Vias
                </button>
              </div>
            </div>

            {/* Paper Width */}
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 block">
                Largura da Bobina
              </label>
              <Select
                value={paperWidth}
                onChange={e => setPaperWidth(Number(e.target.value))}
                className="text-xs rounded-xl"
              >
                <option value={80}>80 mm (Padrão Comercial)</option>
                <option value={58}>58 mm (Bobina Estreita)</option>
              </Select>
            </div>
          </div>

          {settings.print_dispatch_mode === 'HUB_DIRECT' && (
            <div className="p-3 bg-emerald-50/70 dark:bg-emerald-950/30 rounded-xl border border-emerald-200/80 dark:border-emerald-900/50 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-900 dark:text-emerald-200">
                  <Monitor className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    Impressora ativa: <strong>{effectiveTarget.label}</strong>{' '}
                    <span className="text-[10px] opacity-80">
                      ({effectiveTarget.source === 'TERMINAL' ? 'Personalizada deste PC' : 'Padrão da Empresa'})
                    </span>
                  </span>
                </div>

                {settings.allow_per_terminal_printer !== false && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = !showLocalPrinterPanel;
                      setShowLocalPrinterPanel(next);
                      if (next && hubPrinters.length === 0) {
                        void handleLoadHubPrinters();
                      }
                    }}
                    className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:underline"
                  >
                    {showLocalPrinterPanel ? 'Ocultar ajuste local' : 'Escolher Impressora Deste PC'}
                  </button>
                )}
              </div>

              {showLocalPrinterPanel && settings.allow_per_terminal_printer !== false && (
                <div className="pt-2 border-t border-emerald-200/70 dark:border-emerald-800/60 space-y-2.5">
                  <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localPrinterCfg.enabled}
                      onChange={e => setLocalPrinterCfg(saveTerminalPrinterConfig({ enabled: e.target.checked }))}
                      className="w-4 h-4 rounded text-emerald-600"
                    />
                    <span>Usar impressora própria neste computador</span>
                  </label>

                  {localPrinterCfg.enabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <Select
                        value={localPrinterCfg.mode}
                        onChange={e => setLocalPrinterCfg(saveTerminalPrinterConfig({ mode: e.target.value as DirectPrinterMode }))}
                        className="text-xs rounded-xl bg-white dark:bg-slate-900"
                      >
                        <option value="ESC_POS_NETWORK">Térmica Rede (IP:9100)</option>
                        <option value="ESC_POS_WINDOWS">Térmica Windows (RAW)</option>
                        <option value="WINDOWS_GDI">Impressora Windows (A4/Geral)</option>
                      </Select>

                      {localPrinterCfg.mode === 'ESC_POS_NETWORK' ? (
                        <>
                          <Input
                            value={localPrinterCfg.networkHost || ''}
                            onChange={e => setLocalPrinterCfg(saveTerminalPrinterConfig({ networkHost: e.target.value }))}
                            placeholder="IP Ex: 192.168.1.50"
                            className="text-xs rounded-xl font-mono bg-white dark:bg-slate-900"
                          />
                          <div className="flex gap-1.5">
                            <Input
                              type="number"
                              value={localPrinterCfg.networkPort || 9100}
                              onChange={e => setLocalPrinterCfg(saveTerminalPrinterConfig({ networkPort: Number(e.target.value) || 9100 }))}
                              className="text-xs rounded-xl font-mono w-24 bg-white dark:bg-slate-900"
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => void sendTestPrintToHub(settings).then(r => r.ok ? toast.success('Teste enviado!') : toast.error(r.error || 'Erro'))}
                              className="text-[11px] font-bold rounded-xl"
                            >
                              Testar
                            </Button>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="sm:col-span-2 flex gap-1.5">
                            {hubPrinters.length > 0 ? (
                              <Select
                                value={localPrinterCfg.printerName || ''}
                                onChange={e => setLocalPrinterCfg(saveTerminalPrinterConfig({ printerName: e.target.value }))}
                                className="text-xs rounded-xl flex-1 bg-white dark:bg-slate-900"
                              >
                                <option value="">-- Selecione a impressora --</option>
                                {hubPrinters.map(p => (
                                  <option key={p.name} value={p.name}>
                                    {p.name}
                                    {p.isDefault ? ' (Padrão)' : ''}
                                  </option>
                                ))}
                              </Select>
                            ) : (
                              <Input
                                value={localPrinterCfg.printerName || ''}
                                onChange={e => setLocalPrinterCfg(saveTerminalPrinterConfig({ printerName: e.target.value }))}
                                placeholder="Nome da impressora no Windows..."
                                className="text-xs rounded-xl flex-1 bg-white dark:bg-slate-900"
                              />
                            )}
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => void handleLoadHubPrinters()}
                              title="Atualizar lista de impressoras do Hub"
                              className="rounded-xl px-2.5"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {currentOrder && (
            <div className="p-3 bg-purple-50/60 dark:bg-purple-950/30 rounded-xl border border-purple-200/60 dark:border-purple-900/40 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-purple-950 dark:text-purple-200">
                <QrCode className="w-4 h-4 text-purple-600" />
                <span>Link Público de Rastreio: <strong>/acompanhar/{currentOrder.tracking_token}</strong></span>
              </div>

              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleCopyLink}
                  className="h-7 text-[11px] font-semibold gap-1 bg-white dark:bg-slate-900 rounded-lg"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedLink ? 'Copiado!' : 'Copiar Link'}</span>
                </Button>

                <Link href={`/acompanhar/${currentOrder.tracking_token}`} target="_blank">
                  <Button
                    size="sm"
                    className="h-7 text-[11px] font-semibold gap-1 bg-purple-600 text-white hover:bg-purple-700 rounded-lg"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Abrir Página de Rastreio</span>
                  </Button>
                </Link>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Printable Thermal Receipt (Visible on Screen Preview + Paper Print) */}
      {currentOrder && (
        <div className="flex justify-center p-4 bg-slate-100 dark:bg-slate-950/40 rounded-2xl">
          <div
            id="thermal-receipt"
            style={{
              width: `${paperWidth}mm`,
              maxWidth: `${paperWidth}mm`,
              fontFamily: getReceiptFontCss(receiptStyle.font_family),
              fontSize: `${receiptStyle.font_size_px}px`,
              lineHeight: receiptStyle.line_height,
              paddingTop: `${receiptStyle.margin_top_mm}mm`,
              paddingBottom: `${receiptStyle.margin_bottom_mm}mm`,
              paddingLeft: `${receiptStyle.margin_left_mm}mm`,
              paddingRight: `${receiptStyle.margin_right_mm}mm`
            }}
            className="bg-white text-black shadow-xl border border-slate-300 print:border-none print:shadow-none print:m-0"
          >
            {/* DOCUMENT TYPE: ETIQUETAS INDIVIDUAIS DE EQUIPAMENTO */}
            {documentType === 'label' ? (
              <div className="space-y-4">
                {currentOrder.items?.map((it, idx) => {
                  const itemName = settings.item_description_display_mode === 'FULL'
                    ? (it.model?.description || it.model?.name || 'Item')
                    : (it.model?.name || 'Item');

                  return (
                    <div key={idx} className="border-2 border-black p-3 text-center space-y-1 page-break-after">
                      <div className="font-black text-xs uppercase">{currentCompany.trade_name}</div>
                      <div className="font-black text-sm bg-black text-white py-0.5 my-1">
                        OS: {currentOrder.order_number}
                      </div>
                      <div className="text-[10px] font-bold truncate">CLIENTE: {currentOrder.customer?.name}</div>
                      <div className="text-[10px] font-semibold truncate">{itemName}</div>
                      <div className="text-[11px] font-mono font-black border-t border-black pt-1">
                        SERIAL: {it.internal_identifier}
                      </div>
                      <div className="text-[9px]">Entrada: {formatDateTime(currentOrder.opened_at)}</div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* DOCUMENT TYPE: COMPROVANTE DE ENTRADA OU SAÍDA (1ª & 2ª VIA CONFIGURÁVEIS INDIVIDUALMENTE) */
              <div className="space-y-4">
                <ReceiptCopyRenderer
                  copyNumber={1}
                  cfg={copy1Config}
                  mode={documentType === 'delivery' ? 'delivery' : 'entry'}
                  order={currentOrder}
                  company={currentCompany}
                  settings={settings}
                  styleConfig={receiptStyle}
                  qrCodeDataUrl={qrCodeDataUrl}
                  payments={currentOrder.payments || AppStore.getPayments(currentCompany.id).filter(p => p.service_order_id === currentOrder.id)}
                />

                {printCopies === 2 && (
                  <div className="pt-4 border-t-2 border-dashed border-black space-y-2">
                    <div className="text-center font-bold text-[8px] tracking-widest text-gray-600 pb-1">
                      --- ✂ DESTACAR AQUI / CORTE DA BOBINA ✂ ---
                    </div>
                    <ReceiptCopyRenderer
                      copyNumber={2}
                      cfg={copy2Config}
                      mode={documentType === 'delivery' ? 'delivery' : 'entry'}
                      order={currentOrder}
                      company={currentCompany}
                      settings={settings}
                      styleConfig={receiptStyle}
                      qrCodeDataUrl={qrCodeDataUrl}
                      payments={currentOrder.payments || AppStore.getPayments(currentCompany.id).filter(p => p.service_order_id === currentOrder.id)}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ImpressaoPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs text-slate-500">Carregando visualizador de impressão...</div>}>
      <ThermalPrintContent />
    </Suspense>
  );
}

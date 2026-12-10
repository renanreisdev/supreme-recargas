// ============================================================================
// AGIL OS - DIRECT & DEFAULT PRINTER DISPATCH CLIENT
// Comunica com o AgilOS-Hub v1.2+ para impressão direta sem Ctrl+P em:
//  - Térmica ESC/POS na Rede (IP:9100, 80mm / 58mm)
//  - Térmica ESC/POS no Windows (USB / Compartilhada)
//  - Qualquer impressora Windows via Spooler GDI (A4 / Laser / Jato de Tinta)
// Com suporte a impressora única na empresa ou sobrescrita local por PC.
// ============================================================================

import {
  Company,
  CompanySettings,
  DirectPrinterMode,
  HubPrinterInfo,
  ReceiptCopyConfig,
  ReceiptElementId,
  ReceiptFontFamily,
  ReceiptLayoutElement,
  ReceiptSectionAlign,
  ReceiptSectionId,
  ServiceOrder,
  TerminalPrinterConfig
} from '@/types';
import { resolveReceiptCopyConfig } from '@/lib/store';
import {
  DEFAULT_RECEIPT_SECTION_ALIGN,
  RECEIPT_ELEMENT_META,
  normalizeReceiptSectionOrder,
  resolveReceiptLayoutRows,
  resolveReceiptStyleConfig,
  resolveRowColumnWidths
} from '@/lib/receipt-layout';
import { normalizeHubUrl, resolveEffectiveHubUrl } from '@/lib/lan-hub-client';
import { formatCurrency, formatDateTime, stripLegacyExternalDeliveryTag } from '@/lib/utils';
import { toast } from '@/lib/toast';

const TERMINAL_PRINTER_KEY = 'agilos_terminal_printer_v1';

export interface ResolvedPrinterTarget {
  source: 'TERMINAL' | 'COMPANY';
  mode: DirectPrinterMode;
  printerName: string;
  networkHost: string;
  networkPort: number;
  paperWidthMm: 58 | 80;
  autoCut: boolean;
  label: string;
  isConfigured: boolean;
}

export interface PrintCopyItemPayload {
  title: string;
  total?: string;
  identifier?: string;
  services?: string[];
  reportedIssue?: string;
  checklist?: string;
  accessories?: string;
}

export interface PrintStylePayload {
  fontFamily: ReceiptFontFamily;
  fontSizePx: number;
  lineHeight: number;
  marginTopMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  marginRightMm: number;
}

export interface PrintRenderedCell {
  elementId: ReceiptElementId;
  kind?: 'text' | 'kv' | 'badge' | 'items' | 'qr' | 'signature';
  text?: string;
  label?: string;
  value?: string;
  subLines?: string[];
  align: ReceiptSectionAlign;
  bold?: boolean;
  uppercase?: boolean;
  fontSizePx: number;
  widthPct?: number;
  qrUrl?: string;
  trackingToken?: string;
}

export interface PrintRenderedRow {
  id: string;
  dividerBottom?: boolean;
  cells: PrintRenderedCell[];
}

export interface PrintCopyPayload {
  copyNumber: number;
  bannerTitle: string;
  sectionOrder?: ReceiptSectionId[];
  sectionAlign?: Partial<Record<ReceiptSectionId, ReceiptSectionAlign>>;
  renderedRows?: PrintRenderedRow[];
  companyName: string;
  slogan?: string;
  companyCnpj?: string;
  companyContact?: string;
  companyAddress?: string;
  orderNumber: string;
  orderDateLabel: string;
  orderDateValue: string;
  attendantLabel?: string;
  attendantName?: string;
  technicianName?: string;
  customerName: string;
  customerPhone?: string;
  customerDocument?: string;
  receiverLine?: string;
  items?: PrintCopyItemPayload[];
  orderNotes?: string;
  deliveryNotes?: string;
  showPrices: boolean;
  subtotalText?: string;
  discountText?: string;
  surchargeText?: string;
  totalLabel?: string;
  totalText?: string;
  showPaymentDetails: boolean;
  paidLabel?: string;
  paidText?: string;
  remainingText?: string;
  deliveryStatusText?: string;
  qrUrl?: string;
  trackingToken?: string;
  footerTerms?: string;
  showCustomerSignature: boolean;
  customerSignatureLabel?: string;
  showAttendantSignature: boolean;
}

export interface StructuredPrintDocument {
  orderNumber: string;
  docType: 'entry' | 'delivery';
  style?: PrintStylePayload;
  copies: PrintCopyPayload[];
}

export function getTerminalPrinterConfig(): TerminalPrinterConfig {
  if (typeof window === 'undefined') {
    return {
      enabled: false,
      mode: 'ESC_POS_NETWORK',
      printerName: '',
      networkHost: '',
      networkPort: 9100,
      paperWidthMm: 80,
      autoCut: true
    };
  }
  try {
    const raw = localStorage.getItem(TERMINAL_PRINTER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        enabled: Boolean(parsed?.enabled),
        mode: parsed?.mode === 'ESC_POS_WINDOWS' || parsed?.mode === 'WINDOWS_GDI' ? parsed.mode : 'ESC_POS_NETWORK',
        printerName: parsed?.printerName || '',
        networkHost: parsed?.networkHost || '',
        networkPort: Number(parsed?.networkPort) > 0 ? Number(parsed.networkPort) : 9100,
        paperWidthMm: parsed?.paperWidthMm === 58 ? 58 : 80,
        autoCut: parsed?.autoCut !== false
      };
    }
  } catch {}
  return {
    enabled: false,
    mode: 'ESC_POS_NETWORK',
    printerName: '',
    networkHost: '',
    networkPort: 9100,
    paperWidthMm: 80,
    autoCut: true
  };
}

export function saveTerminalPrinterConfig(patch: Partial<TerminalPrinterConfig>): TerminalPrinterConfig {
  const current = getTerminalPrinterConfig();
  const updated: TerminalPrinterConfig = {
    enabled: patch.enabled !== undefined ? patch.enabled : current.enabled,
    mode: patch.mode !== undefined ? patch.mode : current.mode,
    printerName: patch.printerName !== undefined ? patch.printerName : (current.printerName || ''),
    networkHost: patch.networkHost !== undefined ? patch.networkHost : (current.networkHost || ''),
    networkPort: patch.networkPort !== undefined ? (Number(patch.networkPort) || 9100) : (current.networkPort || 9100),
    paperWidthMm: patch.paperWidthMm !== undefined ? patch.paperWidthMm : (current.paperWidthMm || 80),
    autoCut: patch.autoCut !== undefined ? patch.autoCut : (current.autoCut !== false)
  };
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(TERMINAL_PRINTER_KEY, JSON.stringify(updated));
    } catch {}
  }
  return updated;
}

export function resolveEffectivePrinterConfig(settings: CompanySettings): ResolvedPrinterTarget {
  const local = getTerminalPrinterConfig();
  const allowLocalOverride = settings.allow_per_terminal_printer !== false;
  const companyPaperMm: 58 | 80 =
    settings.printer_paper_width === '58mm' || settings.thermal_paper_width_mm === 58 ? 58 : 80;

  if (allowLocalOverride && local.enabled) {
    const mode = local.mode || 'ESC_POS_NETWORK';
    const host = (local.networkHost || '').trim();
    const port = Number(local.networkPort) > 0 ? Number(local.networkPort) : 9100;
    const printerName = (local.printerName || '').trim();
    const isConfigured = mode === 'ESC_POS_NETWORK' ? host.length > 0 : printerName.length > 0;
    return {
      source: 'TERMINAL',
      mode,
      printerName,
      networkHost: host,
      networkPort: port,
      paperWidthMm: local.paperWidthMm === 58 ? 58 : companyPaperMm,
      autoCut: local.autoCut !== false,
      label: mode === 'ESC_POS_NETWORK' ? (host ? `Rede ${host}:${port}` : 'Rede não configurada') : (printerName || 'Impressora não selecionada'),
      isConfigured
    };
  }

  const mode: DirectPrinterMode = settings.default_printer_mode || 'ESC_POS_NETWORK';
  const host = (settings.default_printer_host || '').trim();
  const port = Number(settings.default_printer_port) > 0 ? Number(settings.default_printer_port) : 9100;
  const printerName = (settings.default_printer_name || '').trim();
  const isConfigured = mode === 'ESC_POS_NETWORK' ? host.length > 0 : printerName.length > 0;

  return {
    source: 'COMPANY',
    mode,
    printerName,
    networkHost: host,
    networkPort: port,
    paperWidthMm: companyPaperMm,
    autoCut: settings.printer_auto_cut !== false,
    label: mode === 'ESC_POS_NETWORK' ? (host ? `Rede ${host}:${port}` : 'Rede não configurada') : (printerName || 'Impressora não selecionada'),
    isConfigured
  };
}

export function resolvePrintHubConnection(settings: CompanySettings): { hubUrl: string; token: string } {
  const configured = resolveEffectiveHubUrl(settings.lan_hub_url);
  const fallbackPort = Number(settings.lan_hub_port) > 0 ? Number(settings.lan_hub_port) : 4321;
  const hubUrl = configured || normalizeHubUrl(`http://localhost:${fallbackPort}`);
  return {
    hubUrl,
    token: (settings.lan_hub_token || '').trim()
  };
}

export async function fetchHubPrinters(
  settings: CompanySettings
): Promise<{ ok: boolean; printers: HubPrinterInfo[]; defaultPrinter?: string; error?: string }> {
  const { hubUrl, token } = resolvePrintHubConnection(settings);
  if (!token) {
    return { ok: false, printers: [], error: 'Token de segurança do AgilOS Hub não configurado.' };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${hubUrl}/api/printers`, {
      method: 'GET',
      headers: { 'X-AgilOS-Token': token },
      signal: controller.signal
    });
    clearTimeout(timeout);
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        printers: [],
        error: data?.error || (res.status === 404 ? 'Atualize o AgilOS-Hub para v1.2.0 para listar impressoras.' : 'Erro ao listar impressoras no Hub.')
      };
    }
    return {
      ok: true,
      printers: Array.isArray(data.printers) ? data.printers : [],
      defaultPrinter: data.defaultPrinter || ''
    };
  } catch (err: any) {
    clearTimeout(timeout);
    return {
      ok: false,
      printers: [],
      error:
        err?.name === 'AbortError'
          ? 'Tempo esgotado ao buscar impressoras no Hub Local.'
          : 'AgilOS-Hub inacessível. Verifique se está rodando neste PC ou na rede.'
    };
  }
}

export async function sendTestPrintToHub(
  settings: CompanySettings,
  explicitTarget?: {
    mode: DirectPrinterMode;
    printerName?: string;
    networkHost?: string;
    networkPort?: number;
    paperWidthMm?: 58 | 80;
    autoCut?: boolean;
  }
): Promise<{ ok: boolean; target?: string; error?: string }> {
  const { hubUrl, token } = resolvePrintHubConnection(settings);
  if (!token) {
    return { ok: false, error: 'Token do AgilOS-Hub não configurado em Empresa → Sincronização.' };
  }
  const resolved = explicitTarget
    ? {
        mode: explicitTarget.mode,
        printerName: (explicitTarget.printerName || '').trim(),
        networkHost: (explicitTarget.networkHost || '').trim(),
        networkPort: Number(explicitTarget.networkPort) > 0 ? Number(explicitTarget.networkPort) : 9100,
        paperWidthMm: explicitTarget.paperWidthMm === 58 ? 58 : 80,
        autoCut: explicitTarget.autoCut !== false
      }
    : resolveEffectivePrinterConfig(settings);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`${hubUrl}/api/print/test`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AgilOS-Token': token
      },
      body: JSON.stringify({
        mode: resolved.mode,
        printerName: resolved.printerName,
        networkHost: resolved.networkHost,
        networkPort: resolved.networkPort,
        paperWidthMm: resolved.paperWidthMm,
        autoCut: resolved.autoCut
      }),
      signal: controller.signal
    });
    clearTimeout(timeout);
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || (res.status === 404 ? 'AgilOS-Hub v1.1 ou inferior detectado — atualize para v1.2.0.' : 'Falha ao imprimir página de teste.')
      };
    }
    return { ok: true, target: data.target };
  } catch (err: any) {
    clearTimeout(timeout);
    return {
      ok: false,
      error: err?.name === 'AbortError' ? 'Timeout ao conectar na impressora via Hub.' : (err?.message || 'AgilOS-Hub inacessível.')
    };
  }
}

function buildCopyPayload(
  order: ServiceOrder,
  company: Company,
  settings: CompanySettings,
  copyNumber: 1 | 2,
  cfg: ReceiptCopyConfig,
  docType: 'entry' | 'delivery',
  totalCopies: 1 | 2,
  origin: string
): PrintCopyPayload {
  const isDelivery = docType === 'delivery';
  const defaultTitle = isDelivery
    ? totalCopies === 1
      ? 'COMPROVANTE DE ENTREGA & QUITAÇÃO'
      : copyNumber === 1
        ? '1ª VIA - ESTABELECIMENTO / QUITAÇÃO'
        : '2ª VIA - CLIENTE (RECIBO DE QUITAÇÃO)'
    : totalCopies === 1
      ? 'VIA ÚNICA / CLIENTE'
      : copyNumber === 1
        ? '1ª VIA - ESTABELECIMENTO / OFICINA'
        : '2ª VIA - CLIENTE (COMPROVANTE)';

  const bannerTitle = cfg.custom_title?.trim() || defaultTitle;
  const timestampValue = isDelivery
    ? order.delivered_at || order.closed_at || order.updated_at || order.opened_at
    : order.opened_at;

  const contactParts = [
    company.phone ? `Tel: ${company.phone}` : '',
    company.whatsapp ? `WhatsApp: ${company.whatsapp}` : ''
  ].filter(Boolean);

  const addressParts = [company.address, [company.city, company.state].filter(Boolean).join('/')].filter(Boolean);

  const items: PrintCopyItemPayload[] = cfg.show_items
    ? (order.items || []).map((it, idx) => {
        const itemName =
          settings.item_description_display_mode === 'FULL'
            ? it.model?.description || it.model?.name || 'Item'
            : it.model?.name || 'Item';

        const activeServices = (it.services || []).filter(s => s.status !== 'CANCELADO');
        const servicesLines = cfg.show_item_services
          ? activeServices.map(srv => {
              const label = srv.service_name || 'Serviço';
              return cfg.show_prices ? `${label} (${formatCurrency(srv.total_amount)})` : label;
            })
          : [];

        let checklistStr = '';
        if (cfg.show_checklist && it.checklist) {
          if (Array.isArray(it.checklist) && it.checklist.length > 0) {
            checklistStr = it.checklist.map(c => `[${c.checked ? 'X' : ' '}] ${c.item}`).join('  ');
          } else if (!Array.isArray(it.checklist) && Object.keys(it.checklist).length > 0) {
            checklistStr = Object.entries(it.checklist)
              .map(([k, v]) => `[${v ? 'X' : ' '}] ${k}`)
              .join('  ');
          }
        }

        return {
          title: `#${idx + 1} ${itemName}`,
          total: cfg.show_prices ? formatCurrency(it.total_amount) : undefined,
          identifier: cfg.show_item_serial && it.internal_identifier ? `Identificador / Série: ${it.internal_identifier}` : undefined,
          services: servicesLines,
          reportedIssue: cfg.show_reported_issue && it.reported_issue ? it.reported_issue : undefined,
          checklist: checklistStr || undefined,
          accessories: cfg.show_accessories && it.accessories ? it.accessories : undefined
        };
      })
    : [];

  const receiverLine =
    isDelivery && order.delivery_info?.receiver_name
      ? `Recebedor: ${order.delivery_info.receiver_name}${
          order.delivery_info.receiver_relation ? ` (${order.delivery_info.receiver_relation})` : ''
        }`
      : undefined;

  const trackingUrl = cfg.show_qr_code
    ? `${origin}/acompanhar/${encodeURIComponent(order.tracking_token || order.order_number)}`
    : undefined;

  const footerTerms = cfg.show_footer_terms
    ? isDelivery
      ? settings.receipt_delivery_footer || 'Declaro que recebi o equipamento testado, conferido e em perfeitas condições de funcionamento.'
      : settings.receipt_footer || settings.receipt_footer_note || ''
    : undefined;

  const baseStyle = resolveReceiptStyleConfig(settings);
  const companyName = company.trade_name || company.corporate_name || 'Agil OS';
  const sloganText = cfg.show_header_slogan ? settings.receipt_header || settings.receipt_header_note || '' : '';
  const contactText = contactParts.join(' • ');
  const addressText = addressParts.join(' - ');
  const dateLabel = isDelivery ? 'Data de Retirada:' : 'Data de Entrada:';
  const dateVal = formatDateTime(timestampValue);
  const attendantLabel = isDelivery ? 'Atendente / Caixa:' : 'Atendente:';
  const attendantName = order.opened_by_name || 'Balcão';
  const customerName = order.customer?.name || 'Cliente Balcão';
  const totalLabelText = isDelivery ? 'TOTAL QUITADO:' : 'VALOR TOTAL:';
  const totalValueText =
    order.total_amount === 0 ? 'R$ 0,00 (ISENTO / CORTESIA)' : formatCurrency(order.total_amount);
  const paidLabelText = isDelivery ? 'Valor Pago:' : 'Pago / Sinal:';
  const sigLabelText = isDelivery ? 'Assinatura do Recebedor / Cliente' : 'Assinatura do Cliente';

  const resolveCell = (el: ReceiptLayoutElement, isInlineRow: boolean): PrintRenderedCell | null => {
    if (!el.enabled) return null;
    const meta = RECEIPT_ELEMENT_META[el.id];
    const align: ReceiptSectionAlign = el.align || meta.defaultAlign;
    const bold = el.bold ?? meta.defaultBold ?? false;
    const uppercase = el.uppercase ?? meta.defaultUppercase ?? false;
    const fontSizePx = el.font_size_px ?? baseStyle.font_size_px;
    const base = {
      elementId: el.id,
      align,
      bold,
      uppercase,
      fontSizePx,
      widthPct: el.width_pct
    };

    switch (el.id) {
      case 'company_name':
        return {
          ...base,
          kind: 'text',
          text: companyName,
          fontSizePx: el.font_size_px ?? Math.round(baseStyle.font_size_px * 1.25)
        };
      case 'header_slogan':
        return sloganText ? { ...base, kind: 'text', text: sloganText } : null;
      case 'company_cnpj':
        return company.cnpj ? { ...base, kind: 'text', text: `CNPJ: ${company.cnpj}` } : null;
      case 'company_contact':
        return contactText ? { ...base, kind: 'text', text: contactText } : null;
      case 'company_address':
        return addressText ? { ...base, kind: 'text', text: addressText } : null;
      case 'copy_badge':
        return { ...base, kind: 'badge', text: bannerTitle };
      case 'doc_type_title':
        return {
          ...base,
          kind: 'text',
          text: isDelivery ? 'COMPROVANTE DE ENTREGA / BAIXA' : 'COMPROVANTE DE ENTRADA DE OS'
        };
      case 'order_number':
        return isInlineRow
          ? { ...base, kind: 'text', text: `OS: ${order.order_number}` }
          : { ...base, kind: 'kv', label: 'ORDEM DE SERVIÇO:', value: order.order_number };
      case 'order_date':
        return isInlineRow
          ? { ...base, kind: 'text', text: `${isDelivery ? 'Ret.:' : 'Ent.:'} ${dateVal}` }
          : { ...base, kind: 'kv', label: dateLabel, value: dateVal };
      case 'attendant':
        return isInlineRow
          ? { ...base, kind: 'text', text: `Atend.: ${attendantName}` }
          : { ...base, kind: 'kv', label: attendantLabel, value: attendantName };
      case 'technician':
        if (!order.assigned_technician_name) return null;
        return isInlineRow
          ? { ...base, kind: 'text', text: `Téc.: ${order.assigned_technician_name}` }
          : { ...base, kind: 'kv', label: 'Técnico Responsável:', value: order.assigned_technician_name };
      case 'customer_name':
        return { ...base, kind: 'text', text: `CLIENTE: ${customerName}` };
      case 'customer_phone':
        return order.customer?.phone || order.customer?.whatsapp
          ? { ...base, kind: 'text', text: `Fone: ${order.customer.phone || order.customer.whatsapp}` }
          : null;
      case 'customer_document':
        return order.customer?.document
          ? { ...base, kind: 'text', text: `Doc: ${order.customer.document}` }
          : null;
      case 'receiver_info':
        return receiverLine ? { ...base, kind: 'text', text: receiverLine } : null;
      case 'items_list': {
        if (items.length === 0) return null;
        const subLines: string[] = [];
        for (const it of items) {
          subLines.push(it.total ? `${it.title} — ${it.total}` : it.title);
          if (it.identifier) subLines.push(`  ${it.identifier}`);
          for (const srv of it.services || []) subLines.push(`  - ${srv}`);
          if (it.reportedIssue) subLines.push(`  Defeito: ${it.reportedIssue}`);
          if (it.checklist) subLines.push(`  Checklist: ${it.checklist}`);
          if (it.accessories) subLines.push(`  Acessórios: ${it.accessories}`);
        }
        return {
          ...base,
          kind: 'items',
          text: `ITENS / EQUIPAMENTOS (${items.length}):`,
          subLines
        };
      }
      case 'order_notes': {
        const noteLines: string[] = [];
        const cleanDelivNotes = isDelivery ? stripLegacyExternalDeliveryTag(order.delivery_info?.notes) : '';
        if (order.notes) noteLines.push(`Obs. OS: ${order.notes}`);
        if (cleanDelivNotes) noteLines.push(`Obs. Entrega: ${cleanDelivNotes}`);
        if (noteLines.length === 0) return null;
        return { ...base, kind: 'text', text: noteLines.join('\n') };
      }
      case 'subtotal':
        return isInlineRow
          ? { ...base, kind: 'text', text: `Sub: ${formatCurrency(order.subtotal_amount)}` }
          : { ...base, kind: 'kv', label: 'Subtotal:', value: formatCurrency(order.subtotal_amount) };
      case 'discount':
        if (order.discount_amount <= 0) return null;
        return isInlineRow
          ? { ...base, kind: 'text', text: `Desc: -${formatCurrency(order.discount_amount)}` }
          : { ...base, kind: 'kv', label: 'Desconto:', value: `- ${formatCurrency(order.discount_amount)}` };
      case 'surcharge':
        if ((order.surcharge_amount || 0) <= 0) return null;
        return isInlineRow
          ? { ...base, kind: 'text', text: `Taxa: +${formatCurrency(order.surcharge_amount)}` }
          : { ...base, kind: 'kv', label: 'Acréscimo / Taxa Extra:', value: `+ ${formatCurrency(order.surcharge_amount)}` };
      case 'total_amount':
        return isInlineRow
          ? { ...base, kind: 'text', text: `${totalLabelText} ${totalValueText}` }
          : {
              ...base,
              kind: 'kv',
              label: totalLabelText,
              value: totalValueText,
              fontSizePx: el.font_size_px ?? Math.round(baseStyle.font_size_px * 1.15)
            };
      case 'payment_details': {
        const lines: string[] = [];
        if (order.paid_amount > 0) lines.push(`${paidLabelText} ${formatCurrency(order.paid_amount)}`);
        if (!isDelivery && order.remaining_amount > 0) {
          lines.push(`Saldo na Retirada: ${formatCurrency(order.remaining_amount)}`);
        }
        if (isDelivery) lines.push('STATUS: PAGO & ENTREGUE');
        if (lines.length === 0) return null;
        return { ...base, kind: 'text', text: lines.join('\n') };
      }
      case 'qr_code':
        if (!trackingUrl) return null;
        return {
          ...base,
          kind: 'qr',
          text: 'ACOMPANHE O STATUS ONLINE:',
          qrUrl: trackingUrl,
          trackingToken: order.tracking_token
        };
      case 'footer_terms':
        return footerTerms ? { ...base, kind: 'text', text: footerTerms } : null;
      case 'customer_signature':
        return { ...base, kind: 'signature', text: sigLabelText };
      case 'attendant_signature':
        return { ...base, kind: 'signature', text: 'Responsável / Oficina' };
      default:
        return null;
    }
  };

  const renderedRows: PrintRenderedRow[] = [];
  for (const row of resolveReceiptLayoutRows(cfg)) {
    const isInlineRow = row.elements.length > 1;
    const resolvedPairs = row.elements
      .map((el) => ({ el, cell: resolveCell(el, isInlineRow) }))
      .filter((pair): pair is { el: ReceiptLayoutElement; cell: PrintRenderedCell } => pair.cell !== null);

    if (resolvedPairs.length > 0) {
      let cells = resolvedPairs.map((p) => p.cell);
      if (resolvedPairs.length > 1) {
        const widths = resolveRowColumnWidths(resolvedPairs.map((p) => p.el));
        cells = cells.map((cell, idx) => ({
          ...cell,
          widthPct: widths[idx]
        }));
      }
      renderedRows.push({
        id: row.id,
        dividerBottom: row.divider_bottom,
        cells
      });
    }
  }

  return {
    copyNumber,
    bannerTitle,
    sectionOrder: normalizeReceiptSectionOrder(cfg.section_order),
    sectionAlign: {
      ...DEFAULT_RECEIPT_SECTION_ALIGN,
      ...(cfg.section_align || {})
    },
    renderedRows,
    companyName: company.trade_name || company.corporate_name || 'Agil OS',
    slogan: cfg.show_header_slogan ? settings.receipt_header || settings.receipt_header_note || '' : undefined,
    companyCnpj: cfg.show_company_cnpj && company.cnpj ? company.cnpj : undefined,
    companyContact: cfg.show_company_contact && contactParts.length > 0 ? contactParts.join(' • ') : undefined,
    companyAddress: cfg.show_company_address && addressParts.length > 0 ? addressParts.join(' - ') : undefined,
    orderNumber: order.order_number,
    orderDateLabel: isDelivery ? 'Data de Retirada:' : 'Data de Entrada:',
    orderDateValue: formatDateTime(timestampValue),
    attendantLabel: isDelivery ? 'Atendente / Caixa:' : 'Atendente:',
    attendantName: cfg.show_attendant ? order.opened_by_name || 'Balcão' : undefined,
    technicianName: cfg.show_technician && order.assigned_technician_name ? order.assigned_technician_name : undefined,
    customerName: order.customer?.name || 'Cliente Balcão',
    customerPhone: cfg.show_customer_phone && order.customer?.phone ? order.customer.phone : undefined,
    customerDocument: cfg.show_customer_document && order.customer?.document ? order.customer.document : undefined,
    receiverLine,
    items,
    orderNotes: cfg.show_notes && order.notes ? order.notes : undefined,
    deliveryNotes: cfg.show_notes && isDelivery ? (stripLegacyExternalDeliveryTag(order.delivery_info?.notes) || undefined) : undefined,
    showPrices: cfg.show_prices,
    subtotalText: cfg.show_prices ? formatCurrency(order.subtotal_amount) : undefined,
    discountText: cfg.show_prices && order.discount_amount > 0 ? formatCurrency(order.discount_amount) : undefined,
    surchargeText: cfg.show_prices && (order.surcharge_amount || 0) > 0 ? formatCurrency(order.surcharge_amount) : undefined,
    totalLabel: isDelivery ? 'TOTAL QUITADO:' : 'VALOR TOTAL:',
    totalText: cfg.show_prices
      ? order.total_amount === 0
        ? 'R$ 0,00 (ISENTO / CORTESIA)'
        : formatCurrency(order.total_amount)
      : undefined,
    showPaymentDetails: cfg.show_payment_details,
    paidLabel: isDelivery ? 'Valor Pago:' : 'Pago / Sinal:',
    paidText: cfg.show_payment_details && order.paid_amount > 0 ? formatCurrency(order.paid_amount) : undefined,
    remainingText:
      cfg.show_payment_details && !isDelivery && order.remaining_amount > 0
        ? formatCurrency(order.remaining_amount)
        : undefined,
    deliveryStatusText: cfg.show_payment_details && isDelivery ? 'PAGO & ENTREGUE' : undefined,
    qrUrl: trackingUrl,
    trackingToken: cfg.show_qr_code ? order.tracking_token : undefined,
    footerTerms: footerTerms || undefined,
    showCustomerSignature: cfg.show_customer_signature,
    customerSignatureLabel: isDelivery ? 'Assinatura do Recebedor / Cliente' : 'Assinatura do Cliente',
    showAttendantSignature: cfg.show_attendant_signature
  };
}

export function buildStructuredReceiptPayload(
  order: ServiceOrder,
  company: Company,
  settings: CompanySettings,
  docType: 'entry' | 'delivery',
  copies: 1 | 2
): StructuredPrintDocument {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://agilos.supremeapps.com.br';

  const copy1Cfg = resolveReceiptCopyConfig(settings, 1);
  const copy2Cfg = resolveReceiptCopyConfig(settings, 2);
  const styleCfg = resolveReceiptStyleConfig(settings);

  const builtCopies: PrintCopyPayload[] = [
    buildCopyPayload(order, company, settings, 1, copy1Cfg, docType, copies, origin)
  ];

  if (copies === 2) {
    builtCopies.push(
      buildCopyPayload(order, company, settings, 2, copy2Cfg, docType, 2, origin)
    );
  }

  return {
    orderNumber: order.order_number,
    docType,
    style: {
      fontFamily: styleCfg.font_family,
      fontSizePx: styleCfg.font_size_px,
      lineHeight: styleCfg.line_height,
      marginTopMm: styleCfg.margin_top_mm,
      marginBottomMm: styleCfg.margin_bottom_mm,
      marginLeftMm: styleCfg.margin_left_mm,
      marginRightMm: styleCfg.margin_right_mm
    },
    copies: builtCopies
  };
}

export async function printServiceOrderDirect(
  order: ServiceOrder,
  company: Company,
  settings: CompanySettings,
  options: { docType: 'entry' | 'delivery'; copies: 1 | 2 }
): Promise<{ ok: boolean; target?: string; error?: string }> {
  const target = resolveEffectivePrinterConfig(settings);
  if (!target.isConfigured) {
    return {
      ok: false,
      error:
        target.source === 'TERMINAL'
          ? 'Impressora local deste computador ainda não está configurada.'
          : 'Impressora padrão da empresa ainda não está configurada (Empresa → Impressão & Comandas).'
    };
  }

  const { hubUrl, token } = resolvePrintHubConnection(settings);
  if (!token) {
    return {
      ok: false,
      error: 'Token do AgilOS-Hub não configurado. Configure em Empresa → Sincronização.'
    };
  }

  const document = buildStructuredReceiptPayload(order, company, settings, options.docType, options.copies);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch(`${hubUrl}/api/print`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AgilOS-Token': token
      },
      body: JSON.stringify({
        mode: target.mode,
        printerName: target.printerName,
        networkHost: target.networkHost,
        networkPort: target.networkPort,
        paperWidthMm: target.paperWidthMm,
        autoCut: target.autoCut,
        document
      }),
      signal: controller.signal
    });
    clearTimeout(timeout);
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || (res.status === 404 ? 'Atualize o AgilOS-Hub no servidor para v1.2.0.' : 'Erro ao imprimir no Hub.')
      };
    }
    return { ok: true, target: data.target || target.label };
  } catch (err: any) {
    clearTimeout(timeout);
    return {
      ok: false,
      error:
        err?.name === 'AbortError'
          ? 'Tempo esgotado na comunicação com o AgilOS-Hub / impressora.'
          : 'AgilOS-Hub indisponível neste momento.'
    };
  }
}

export async function dispatchOrderPrint(
  order: ServiceOrder,
  company: Company,
  settings: CompanySettings,
  options: {
    docType: 'entry' | 'delivery';
    copies: 1 | 2;
    trigger: 'auto' | 'button';
    onOpenBrowser?: (url: string) => void;
  }
): Promise<{ mode: 'HUB_DIRECT' | 'BROWSER'; ok: boolean; target?: string; error?: string }> {
  const autoprintSuffix = options.trigger === 'auto' ? '&autoprint=1' : '';
  const browserUrl = `/impressao?orderId=${order.id}&type=${options.docType}&copies=${options.copies}${autoprintSuffix}`;

  const openBrowser = () => {
    if (options.onOpenBrowser) {
      options.onOpenBrowser(browserUrl);
    } else if (typeof window !== 'undefined') {
      window.open(browserUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const shouldUseHubDirect =
    settings.print_dispatch_mode === 'HUB_DIRECT' &&
    (options.trigger === 'auto' || Boolean(settings.direct_print_on_button_click));

  if (shouldUseHubDirect) {
    const res = await printServiceOrderDirect(order, company, settings, {
      docType: options.docType,
      copies: options.copies
    });
    if (res.ok) {
      toast.success(
        `Comanda #${order.order_number} enviada direto para ${res.target || 'impressora padrão'} (${options.copies} via${options.copies > 1 ? 's' : ''})!`
      );
      return { mode: 'HUB_DIRECT', ok: true, target: res.target };
    }

    toast.warning(`${res.error || 'Falha na impressão direta.'} Abrindo impressão pelo navegador...`);
    openBrowser();
    return { mode: 'BROWSER', ok: false, error: res.error };
  }

  openBrowser();
  return { mode: 'BROWSER', ok: true };
}

import {
  CompanySettings,
  ReceiptCopyConfig,
  ReceiptElementId,
  ReceiptFontFamily,
  ReceiptLayoutElement,
  ReceiptLayoutRow,
  ReceiptSectionAlign,
  ReceiptSectionId,
  ReceiptStyleConfig
} from '@/types';

export const DEFAULT_RECEIPT_SECTION_ORDER: ReceiptSectionId[] = [
  'company_header',
  'copy_badge',
  'order_meta',
  'customer',
  'items',
  'notes',
  'financial',
  'qr_code',
  'footer_terms',
  'signatures'
];

export const DEFAULT_RECEIPT_SECTION_ALIGN: Record<ReceiptSectionId, ReceiptSectionAlign> = {
  company_header: 'center',
  copy_badge: 'center',
  order_meta: 'left',
  customer: 'left',
  items: 'left',
  notes: 'left',
  financial: 'left',
  qr_code: 'center',
  footer_terms: 'center',
  signatures: 'center'
};

export interface ReceiptFieldOption {
  key: Exclude<keyof ReceiptCopyConfig, 'custom_title' | 'section_order' | 'section_align' | 'layout_rows'>;
  label: string;
}

export interface ReceiptSectionMeta {
  id: ReceiptSectionId;
  label: string;
  description: string;
  defaultAlign: ReceiptSectionAlign;
  alwaysVisible?: boolean;
  fields: ReceiptFieldOption[];
}

export const RECEIPT_SECTION_META: Record<ReceiptSectionId, ReceiptSectionMeta> = {
  company_header: {
    id: 'company_header',
    label: 'Cabeçalho da Empresa',
    description: 'Nome fantasia, slogan, CNPJ, telefone/WhatsApp e endereço',
    defaultAlign: 'center',
    fields: [
      { key: 'show_header_slogan', label: 'Slogan / Mensagem de Cabeçalho' },
      { key: 'show_company_cnpj', label: 'CNPJ da Empresa' },
      { key: 'show_company_contact', label: 'Telefone & WhatsApp' },
      { key: 'show_company_address', label: 'Endereço Completo' }
    ]
  },
  copy_badge: {
    id: 'copy_badge',
    label: 'Identificação da Via & Tipo',
    description: 'Faixa 1ª/2ª Via, título personalizado e Nº da OS',
    defaultAlign: 'center',
    alwaysVisible: true,
    fields: []
  },
  order_meta: {
    id: 'order_meta',
    label: 'Dados da OS & Equipe',
    description: 'Data/hora, status, operador atendente e técnico responsável',
    defaultAlign: 'left',
    fields: [
      { key: 'show_attendant', label: 'Nome do Atendente / Operador' },
      { key: 'show_technician', label: 'Técnico Responsável' }
    ]
  },
  customer: {
    id: 'customer',
    label: 'Dados do Cliente',
    description: 'Nome do cliente, telefone/WhatsApp e CPF/CNPJ',
    defaultAlign: 'left',
    fields: [
      { key: 'show_customer_phone', label: 'Telefone / WhatsApp do Cliente' },
      { key: 'show_customer_document', label: 'CPF / CNPJ do Cliente' }
    ]
  },
  items: {
    id: 'items',
    label: 'Itens, Serviços & Detalhes',
    description: 'Equipamentos, nº de série, serviços, defeito, checklist e acessórios',
    defaultAlign: 'left',
    fields: [
      { key: 'show_items', label: 'Bloco Completo de Itens / Equipamentos' },
      { key: 'show_item_serial', label: 'Nº de Série / Etiqueta / SKU do Item' },
      { key: 'show_item_services', label: 'Serviços Executados por Item' },
      { key: 'show_reported_issue', label: 'Defeito / Reclamação Relatada' },
      { key: 'show_checklist', label: 'Checklist de Conferência na Entrada' },
      { key: 'show_accessories', label: 'Acessórios Informados' }
    ]
  },
  notes: {
    id: 'notes',
    label: 'Observações Gerais & Entrega',
    description: 'Observações da comanda e notas adicionais de entrega',
    defaultAlign: 'left',
    fields: [{ key: 'show_notes', label: 'Exibir Observações Gerais / Entrega' }]
  },
  financial: {
    id: 'financial',
    label: 'Resumo Financeiro & Pagamento',
    description: 'Subtotal, desconto, taxa extra, total, sinal pago e recebedor',
    defaultAlign: 'left',
    fields: [
      { key: 'show_prices', label: 'Exibir Preços, Subtotal, Taxa Extra & Total' },
      { key: 'show_payment_details', label: 'Detalhes de Pagamento (Sinal, Saldo, Recebedor)' }
    ]
  },
  qr_code: {
    id: 'qr_code',
    label: 'QR Code & Rastreio Online',
    description: 'Código QR e token público para acompanhamento pelo celular',
    defaultAlign: 'center',
    fields: [{ key: 'show_qr_code', label: 'Exibir QR Code & Token de Rastreio' }]
  },
  footer_terms: {
    id: 'footer_terms',
    label: 'Termos de Garantia & Rodapé',
    description: 'Cláusulas legais de entrada ou termo de quitação na entrega',
    defaultAlign: 'center',
    fields: [{ key: 'show_footer_terms', label: 'Exibir Termos de Garantia / Rodapé Legal' }]
  },
  signatures: {
    id: 'signatures',
    label: 'Linhas de Assinatura',
    description: 'Espaço físico para assinatura do cliente/recebedor e atendente',
    defaultAlign: 'center',
    fields: [
      { key: 'show_customer_signature', label: 'Assinatura do Cliente / Recebedor' },
      { key: 'show_attendant_signature', label: 'Assinatura do Atendente / Oficina' }
    ]
  }
};

export interface ReceiptFontOption {
  value: ReceiptFontFamily;
  label: string;
  cssFamily: string;
  description: string;
}

export const RECEIPT_FONT_OPTIONS: ReceiptFontOption[] = [
  {
    value: 'courier',
    label: 'Courier New (Térmica Clássica)',
    cssFamily: "'Courier New', Courier, monospace",
    description: 'Espaçamento fixo clássico ideal para alinhamento em colunas'
  },
  {
    value: 'consolas',
    label: 'Consolas / Cascadia Mono',
    cssFamily: "Consolas, 'Cascadia Mono', 'Liberation Mono', monospace",
    description: 'Monoespaçada moderna de alta nitidez em impressoras 80mm'
  },
  {
    value: 'monospace',
    label: 'Monospace do Sistema',
    cssFamily: "ui-monospace, 'SFMono-Regular', Menlo, Monaco, monospace",
    description: 'Fonte monoespaçada nativa do sistema operacional'
  },
  {
    value: 'sans',
    label: 'Sans-Serif Limpa (Arial / Inter)',
    cssFamily: "'Inter', Arial, Helvetica, sans-serif",
    description: 'Visual corporativo moderno para impressão via navegador/GDI'
  },
  {
    value: 'condensed',
    label: 'Compacta Estreita (Arial Narrow)',
    cssFamily: "'Arial Narrow', 'Roboto Condensed', Arial, sans-serif",
    description: 'Ideal para bobina 58mm ou cupons com muitas informações'
  }
];

export const DEFAULT_RECEIPT_STYLE_CONFIG: ReceiptStyleConfig = {
  font_family: 'courier',
  font_size_px: 11,
  line_height: 1.35,
  margin_top_mm: 4,
  margin_bottom_mm: 6,
  margin_left_mm: 3,
  margin_right_mm: 3
};

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function getReceiptFontCss(fontFamily?: ReceiptFontFamily): string {
  const match = RECEIPT_FONT_OPTIONS.find((opt) => opt.value === fontFamily);
  return match ? match.cssFamily : RECEIPT_FONT_OPTIONS[0].cssFamily;
}

export function resolveReceiptStyleConfig(settings?: Partial<CompanySettings> | null): ReceiptStyleConfig {
  const legacyFontPx =
    settings?.printer_font_size === 'compact'
      ? 9
      : settings?.printer_font_size === 'large'
        ? 13
        : DEFAULT_RECEIPT_STYLE_CONFIG.font_size_px;
  const legacyLineHeight = settings?.printer_density === 'compact' ? 1.2 : DEFAULT_RECEIPT_STYLE_CONFIG.line_height;

  const raw = settings?.receipt_style_config;
  const validFonts = new Set<ReceiptFontFamily>(['courier', 'consolas', 'monospace', 'sans', 'condensed']);
  const fontFamily: ReceiptFontFamily =
    raw?.font_family && validFonts.has(raw.font_family) ? raw.font_family : DEFAULT_RECEIPT_STYLE_CONFIG.font_family;

  return {
    font_family: fontFamily,
    font_size_px: clampNumber(raw?.font_size_px, 8, 18, legacyFontPx),
    line_height: Number(clampNumber(raw?.line_height, 1.0, 1.8, legacyLineHeight).toFixed(2)),
    margin_top_mm: clampNumber(raw?.margin_top_mm, 0, 30, DEFAULT_RECEIPT_STYLE_CONFIG.margin_top_mm),
    margin_bottom_mm: clampNumber(raw?.margin_bottom_mm, 0, 30, DEFAULT_RECEIPT_STYLE_CONFIG.margin_bottom_mm),
    margin_left_mm: clampNumber(raw?.margin_left_mm, 0, 20, DEFAULT_RECEIPT_STYLE_CONFIG.margin_left_mm),
    margin_right_mm: clampNumber(raw?.margin_right_mm, 0, 20, DEFAULT_RECEIPT_STYLE_CONFIG.margin_right_mm)
  };
}

export function normalizeReceiptSectionOrder(order?: ReceiptSectionId[] | null): ReceiptSectionId[] {
  const validSet = new Set<ReceiptSectionId>(DEFAULT_RECEIPT_SECTION_ORDER);
  const result: ReceiptSectionId[] = [];
  const seen = new Set<ReceiptSectionId>();

  if (Array.isArray(order)) {
    for (const id of order) {
      if (validSet.has(id) && !seen.has(id)) {
        result.push(id);
        seen.add(id);
      }
    }
  }

  for (const fallbackId of DEFAULT_RECEIPT_SECTION_ORDER) {
    if (!seen.has(fallbackId)) {
      result.push(fallbackId);
      seen.add(fallbackId);
    }
  }

  return result;
}

export function reorderReceiptSections(
  order: ReceiptSectionId[],
  fromId: ReceiptSectionId,
  toId: ReceiptSectionId
): ReceiptSectionId[] {
  const normalized = normalizeReceiptSectionOrder(order);
  const fromIdx = normalized.indexOf(fromId);
  const toIdx = normalized.indexOf(toId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return normalized;

  const next = [...normalized];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function moveReceiptSectionByStep(
  order: ReceiptSectionId[],
  sectionId: ReceiptSectionId,
  direction: 'up' | 'down'
): ReceiptSectionId[] {
  const normalized = normalizeReceiptSectionOrder(order);
  const idx = normalized.indexOf(sectionId);
  if (idx === -1) return normalized;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= normalized.length) return normalized;
  return reorderReceiptSections(normalized, sectionId, normalized[targetIdx]);
}

export function resolveReceiptSectionAlign(
  cfg: ReceiptCopyConfig,
  sectionId: ReceiptSectionId
): ReceiptSectionAlign {
  const saved = cfg.section_align?.[sectionId];
  if (saved === 'left' || saved === 'center' || saved === 'right') {
    return saved;
  }
  return DEFAULT_RECEIPT_SECTION_ALIGN[sectionId] || 'left';
}

export function isReceiptSectionEnabled(cfg: ReceiptCopyConfig, sectionId: ReceiptSectionId): boolean {
  switch (sectionId) {
    case 'company_header':
      return true;
    case 'copy_badge':
      return true;
    case 'order_meta':
      return true;
    case 'customer':
      return true;
    case 'items':
      return cfg.show_items;
    case 'notes':
      return cfg.show_notes;
    case 'financial':
      return cfg.show_prices || cfg.show_payment_details;
    case 'qr_code':
      return cfg.show_qr_code;
    case 'footer_terms':
      return cfg.show_footer_terms;
    case 'signatures':
      return cfg.show_customer_signature || cfg.show_attendant_signature;
    default:
      return true;
  }
}

export function toggleReceiptSectionEnabled(
  cfg: ReceiptCopyConfig,
  sectionId: ReceiptSectionId,
  enabled: boolean
): ReceiptCopyConfig {
  switch (sectionId) {
    case 'items':
      return { ...cfg, show_items: enabled };
    case 'notes':
      return { ...cfg, show_notes: enabled };
    case 'financial':
      return {
        ...cfg,
        show_prices: enabled,
        show_payment_details: enabled ? cfg.show_payment_details || true : false
      };
    case 'qr_code':
      return { ...cfg, show_qr_code: enabled };
    case 'footer_terms':
      return { ...cfg, show_footer_terms: enabled };
    case 'signatures':
      return {
        ...cfg,
        show_customer_signature: enabled,
        show_attendant_signature: enabled ? cfg.show_attendant_signature : false
      };
    default:
      return cfg;
  }
}

// ============================================================================
// GRANULAR ELEMENT-BY-ELEMENT ROW & COLUMN LAYOUT ENGINE
// ============================================================================

export interface ReceiptElementMeta {
  id: ReceiptElementId;
  label: string;
  shortLabel: string;
  category: 'Cabeçalho' | 'Ordem de Serviço' | 'Cliente' | 'Itens & Notas' | 'Financeiro' | 'Rodapé & Rastreio';
  defaultAlign: ReceiptSectionAlign;
  defaultBold?: boolean;
  defaultUppercase?: boolean;
  canInline?: boolean;
}

export const ALL_RECEIPT_ELEMENT_IDS: ReceiptElementId[] = [
  'company_name',
  'header_slogan',
  'company_cnpj',
  'company_contact',
  'company_address',
  'copy_badge',
  'doc_type_title',
  'order_number',
  'order_date',
  'attendant',
  'technician',
  'customer_name',
  'customer_phone',
  'customer_document',
  'receiver_info',
  'items_list',
  'order_notes',
  'subtotal',
  'discount',
  'surcharge',
  'total_amount',
  'payment_details',
  'qr_code',
  'footer_terms',
  'customer_signature',
  'attendant_signature'
];

export const RECEIPT_ELEMENT_META: Record<ReceiptElementId, ReceiptElementMeta> = {
  company_name: {
    id: 'company_name',
    label: 'Nome da Empresa',
    shortLabel: 'Empresa',
    category: 'Cabeçalho',
    defaultAlign: 'center',
    defaultBold: true,
    defaultUppercase: true,
    canInline: true
  },
  header_slogan: {
    id: 'header_slogan',
    label: 'Slogan / Mensagem de Cabeçalho',
    shortLabel: 'Slogan',
    category: 'Cabeçalho',
    defaultAlign: 'center',
    canInline: true
  },
  company_cnpj: {
    id: 'company_cnpj',
    label: 'CNPJ da Empresa',
    shortLabel: 'CNPJ Loja',
    category: 'Cabeçalho',
    defaultAlign: 'center',
    canInline: true
  },
  company_contact: {
    id: 'company_contact',
    label: 'Telefone & WhatsApp da Loja',
    shortLabel: 'Contato Loja',
    category: 'Cabeçalho',
    defaultAlign: 'center',
    canInline: true
  },
  company_address: {
    id: 'company_address',
    label: 'Endereço Completo da Loja',
    shortLabel: 'Endereço',
    category: 'Cabeçalho',
    defaultAlign: 'center',
    canInline: true
  },
  copy_badge: {
    id: 'copy_badge',
    label: 'Faixa de Via (1ª / 2ª Via)',
    shortLabel: 'Faixa da Via',
    category: 'Ordem de Serviço',
    defaultAlign: 'center',
    defaultBold: true,
    defaultUppercase: true,
    canInline: true
  },
  doc_type_title: {
    id: 'doc_type_title',
    label: 'Título do Comprovante (Entrada/Entrega)',
    shortLabel: 'Tipo Doc.',
    category: 'Ordem de Serviço',
    defaultAlign: 'center',
    defaultBold: true,
    defaultUppercase: true,
    canInline: true
  },
  order_number: {
    id: 'order_number',
    label: 'Número da OS',
    shortLabel: 'Nº OS',
    category: 'Ordem de Serviço',
    defaultAlign: 'left',
    defaultBold: true,
    canInline: true
  },
  order_date: {
    id: 'order_date',
    label: 'Data / Hora (Entrada ou Retirada)',
    shortLabel: 'Data/Hora',
    category: 'Ordem de Serviço',
    defaultAlign: 'left',
    canInline: true
  },
  attendant: {
    id: 'attendant',
    label: 'Atendente / Operador',
    shortLabel: 'Atendente',
    category: 'Ordem de Serviço',
    defaultAlign: 'left',
    canInline: true
  },
  technician: {
    id: 'technician',
    label: 'Técnico Responsável',
    shortLabel: 'Técnico',
    category: 'Ordem de Serviço',
    defaultAlign: 'left',
    defaultBold: true,
    canInline: true
  },
  customer_name: {
    id: 'customer_name',
    label: 'Nome do Cliente',
    shortLabel: 'Cliente',
    category: 'Cliente',
    defaultAlign: 'left',
    defaultBold: true,
    defaultUppercase: true,
    canInline: true
  },
  customer_phone: {
    id: 'customer_phone',
    label: 'Telefone / WhatsApp do Cliente',
    shortLabel: 'Fone Cliente',
    category: 'Cliente',
    defaultAlign: 'left',
    canInline: true
  },
  customer_document: {
    id: 'customer_document',
    label: 'CPF / CNPJ do Cliente',
    shortLabel: 'Doc. Cliente',
    category: 'Cliente',
    defaultAlign: 'left',
    canInline: true
  },
  receiver_info: {
    id: 'receiver_info',
    label: 'Recebedor na Retirada',
    shortLabel: 'Recebedor',
    category: 'Cliente',
    defaultAlign: 'left',
    canInline: true
  },
  items_list: {
    id: 'items_list',
    label: 'Lista de Itens, Serviços & Checklist',
    shortLabel: 'Itens / Serviços',
    category: 'Itens & Notas',
    defaultAlign: 'left',
    canInline: false
  },
  order_notes: {
    id: 'order_notes',
    label: 'Observações Gerais & Entrega',
    shortLabel: 'Observações',
    category: 'Itens & Notas',
    defaultAlign: 'left',
    canInline: true
  },
  subtotal: {
    id: 'subtotal',
    label: 'Subtotal dos Itens',
    shortLabel: 'Subtotal',
    category: 'Financeiro',
    defaultAlign: 'left',
    canInline: true
  },
  discount: {
    id: 'discount',
    label: 'Desconto Aplicado',
    shortLabel: 'Desconto',
    category: 'Financeiro',
    defaultAlign: 'left',
    canInline: true
  },
  surcharge: {
    id: 'surcharge',
    label: 'Acréscimo / Taxa Extra',
    shortLabel: 'Taxa Extra',
    category: 'Financeiro',
    defaultAlign: 'left',
    canInline: true
  },
  total_amount: {
    id: 'total_amount',
    label: 'Valor Total da OS',
    shortLabel: 'Valor Total',
    category: 'Financeiro',
    defaultAlign: 'left',
    defaultBold: true,
    canInline: true
  },
  payment_details: {
    id: 'payment_details',
    label: 'Pagamentos, Sinal & Saldo',
    shortLabel: 'Pagamentos',
    category: 'Financeiro',
    defaultAlign: 'left',
    canInline: true
  },
  qr_code: {
    id: 'qr_code',
    label: 'QR Code & Token de Rastreio',
    shortLabel: 'QR Code',
    category: 'Rodapé & Rastreio',
    defaultAlign: 'center',
    canInline: false
  },
  footer_terms: {
    id: 'footer_terms',
    label: 'Termos de Garantia / Rodapé Legal',
    shortLabel: 'Termos / Garantia',
    category: 'Rodapé & Rastreio',
    defaultAlign: 'center',
    canInline: false
  },
  customer_signature: {
    id: 'customer_signature',
    label: 'Assinatura do Cliente / Recebedor',
    shortLabel: 'Assin. Cliente',
    category: 'Rodapé & Rastreio',
    defaultAlign: 'center',
    canInline: true
  },
  attendant_signature: {
    id: 'attendant_signature',
    label: 'Assinatura do Atendente / Oficina',
    shortLabel: 'Assin. Atendente',
    category: 'Rodapé & Rastreio',
    defaultAlign: 'center',
    canInline: true
  }
};

function makeDefaultElement(
  id: ReceiptElementId,
  cfg?: Partial<ReceiptCopyConfig>,
  overrides?: Partial<ReceiptLayoutElement>
): ReceiptLayoutElement {
  const meta = RECEIPT_ELEMENT_META[id];
  const isEnabled = (() => {
    switch (id) {
      case 'header_slogan':
        return cfg?.show_header_slogan ?? true;
      case 'company_cnpj':
        return cfg?.show_company_cnpj ?? true;
      case 'company_contact':
        return cfg?.show_company_contact ?? true;
      case 'company_address':
        return cfg?.show_company_address ?? true;
      case 'attendant':
        return cfg?.show_attendant ?? true;
      case 'technician':
        return cfg?.show_technician ?? true;
      case 'customer_phone':
        return cfg?.show_customer_phone ?? true;
      case 'customer_document':
        return cfg?.show_customer_document ?? true;
      case 'items_list':
        return cfg?.show_items ?? true;
      case 'order_notes':
        return cfg?.show_notes ?? true;
      case 'subtotal':
      case 'discount':
      case 'surcharge':
      case 'total_amount':
        return cfg?.show_prices ?? true;
      case 'payment_details':
        return cfg?.show_payment_details ?? true;
      case 'qr_code':
        return cfg?.show_qr_code ?? true;
      case 'footer_terms':
        return cfg?.show_footer_terms ?? true;
      case 'customer_signature':
        return cfg?.show_customer_signature ?? true;
      case 'attendant_signature':
        return cfg?.show_attendant_signature ?? false;
      default:
        return true;
    }
  })();

  return {
    id,
    enabled: isEnabled,
    bold: meta.defaultBold ?? false,
    uppercase: meta.defaultUppercase ?? false,
    align: meta.defaultAlign,
    ...overrides
  };
}

export function buildDefaultReceiptLayoutRows(cfg?: Partial<ReceiptCopyConfig>): ReceiptLayoutRow[] {
  const el = (id: ReceiptElementId, ov?: Partial<ReceiptLayoutElement>) => makeDefaultElement(id, cfg, ov);
  const sectionOrder = normalizeReceiptSectionOrder(cfg?.section_order);
  const alignOf = (sec: ReceiptSectionId, fallback: ReceiptSectionAlign): ReceiptSectionAlign =>
    cfg?.section_align?.[sec] || fallback;

  const rows: ReceiptLayoutRow[] = [];
  for (const sec of sectionOrder) {
    switch (sec) {
      case 'company_header': {
        const a = alignOf('company_header', 'center');
        rows.push({ id: 'row-company-name', elements: [el('company_name', { align: a, bold: true, uppercase: true })] });
        rows.push({ id: 'row-header-slogan', elements: [el('header_slogan', { align: a })] });
        rows.push({ id: 'row-company-cnpj', elements: [el('company_cnpj', { align: a })] });
        rows.push({ id: 'row-company-contact', elements: [el('company_contact', { align: a })] });
        rows.push({ id: 'row-company-address', elements: [el('company_address', { align: a })], divider_bottom: true });
        break;
      }
      case 'copy_badge': {
        const a = alignOf('copy_badge', 'center');
        rows.push({ id: 'row-copy-badge', elements: [el('copy_badge', { align: a, bold: true, uppercase: true })] });
        rows.push({
          id: 'row-doc-title',
          elements: [el('doc_type_title', { align: a, bold: true, uppercase: true })],
          divider_bottom: true
        });
        break;
      }
      case 'order_meta': {
        const a = alignOf('order_meta', 'left');
        rows.push({ id: 'row-order-number', elements: [el('order_number', { align: a, bold: true })] });
        rows.push({ id: 'row-order-date', elements: [el('order_date', { align: a })] });
        rows.push({ id: 'row-attendant', elements: [el('attendant', { align: a })] });
        rows.push({ id: 'row-technician', elements: [el('technician', { align: a, bold: true })], divider_bottom: true });
        break;
      }
      case 'customer': {
        const a = alignOf('customer', 'left');
        rows.push({ id: 'row-customer-name', elements: [el('customer_name', { align: a, bold: true, uppercase: true })] });
        rows.push({ id: 'row-customer-phone', elements: [el('customer_phone', { align: a })] });
        rows.push({ id: 'row-customer-doc', elements: [el('customer_document', { align: a })] });
        rows.push({ id: 'row-receiver-info', elements: [el('receiver_info', { align: a })], divider_bottom: true });
        break;
      }
      case 'items': {
        const a = alignOf('items', 'left');
        rows.push({ id: 'row-items-list', elements: [el('items_list', { align: a })], divider_bottom: true });
        break;
      }
      case 'notes': {
        const a = alignOf('notes', 'left');
        rows.push({ id: 'row-order-notes', elements: [el('order_notes', { align: a })], divider_bottom: true });
        break;
      }
      case 'financial': {
        const a = alignOf('financial', 'left');
        rows.push({ id: 'row-subtotal', elements: [el('subtotal', { align: a })] });
        rows.push({ id: 'row-discount', elements: [el('discount', { align: a })] });
        rows.push({ id: 'row-surcharge', elements: [el('surcharge', { align: a })] });
        rows.push({ id: 'row-total-amount', elements: [el('total_amount', { align: a, bold: true })] });
        rows.push({ id: 'row-payment-details', elements: [el('payment_details', { align: a })], divider_bottom: true });
        break;
      }
      case 'qr_code': {
        const a = alignOf('qr_code', 'center');
        rows.push({ id: 'row-qr-code', elements: [el('qr_code', { align: a })], divider_bottom: true });
        break;
      }
      case 'footer_terms': {
        const a = alignOf('footer_terms', 'center');
        rows.push({ id: 'row-footer-terms', elements: [el('footer_terms', { align: a })] });
        break;
      }
      case 'signatures': {
        const a = alignOf('signatures', 'center');
        rows.push({ id: 'row-customer-sig', elements: [el('customer_signature', { align: a })] });
        rows.push({ id: 'row-attendant-sig', elements: [el('attendant_signature', { align: a })] });
        break;
      }
    }
  }

  return rows;
}

export function buildSideBySideCompactLayoutRows(cfg?: Partial<ReceiptCopyConfig>): ReceiptLayoutRow[] {
  const el = (id: ReceiptElementId, ov?: Partial<ReceiptLayoutElement>) => makeDefaultElement(id, cfg, ov);
  return [
    { id: 'row-company-name', elements: [el('company_name', { align: 'center', bold: true, uppercase: true })] },
    { id: 'row-header-slogan', elements: [el('header_slogan', { align: 'center', enabled: false })] },
    {
      id: 'row-company-info',
      elements: [
        el('company_cnpj', { align: 'left', width_pct: 50 }),
        el('company_contact', { align: 'right', width_pct: 50 })
      ]
    },
    { id: 'row-company-address', elements: [el('company_address', { align: 'center', enabled: false })], divider_bottom: true },
    {
      id: 'row-copy-doc',
      elements: [
        el('copy_badge', { align: 'left', bold: true, uppercase: true, width_pct: 50 }),
        el('doc_type_title', { align: 'right', bold: true, uppercase: true, width_pct: 50 })
      ],
      divider_bottom: true
    },
    {
      id: 'row-os-and-date',
      elements: [
        el('order_number', { align: 'left', bold: true, width_pct: 48 }),
        el('order_date', { align: 'right', width_pct: 52 })
      ]
    },
    {
      id: 'row-team',
      elements: [
        el('attendant', { align: 'left', width_pct: 50 }),
        el('technician', { align: 'right', bold: true, width_pct: 50 })
      ],
      divider_bottom: true
    },
    {
      id: 'row-customer-pair',
      elements: [
        el('customer_name', { align: 'left', bold: true, uppercase: true, width_pct: 55 }),
        el('customer_phone', { align: 'right', width_pct: 45 })
      ]
    },
    { id: 'row-customer-doc', elements: [el('customer_document', { align: 'left', enabled: false })] },
    { id: 'row-receiver-info', elements: [el('receiver_info', { align: 'left' })], divider_bottom: true },
    { id: 'row-items-list', elements: [el('items_list', { align: 'left' })], divider_bottom: true },
    { id: 'row-order-notes', elements: [el('order_notes', { align: 'left' })], divider_bottom: true },
    {
      id: 'row-sub-disc',
      elements: [
        el('subtotal', { align: 'left', width_pct: 50 }),
        el('discount', { align: 'right', width_pct: 50 })
      ]
    },
    { id: 'row-surcharge', elements: [el('surcharge', { align: 'left' })] },
    { id: 'row-total-amount', elements: [el('total_amount', { align: 'left', bold: true })] },
    { id: 'row-payment-details', elements: [el('payment_details', { align: 'left' })], divider_bottom: true },
    { id: 'row-qr-code', elements: [el('qr_code', { align: 'center' })], divider_bottom: true },
    { id: 'row-footer-terms', elements: [el('footer_terms', { align: 'center' })] },
    {
      id: 'row-signatures',
      elements: [
        el('customer_signature', { align: 'center', width_pct: 50 }),
        el('attendant_signature', { align: 'center', enabled: false, width_pct: 50 })
      ]
    }
  ];
}

export function resolveReceiptLayoutRows(cfg: ReceiptCopyConfig): ReceiptLayoutRow[] {
  if (!Array.isArray(cfg.layout_rows) || cfg.layout_rows.length === 0) {
    return buildDefaultReceiptLayoutRows(cfg);
  }

  const validIds = new Set<ReceiptElementId>(ALL_RECEIPT_ELEMENT_IDS);
  const seen = new Set<ReceiptElementId>();
  const normalizedRows: ReceiptLayoutRow[] = [];

  for (let i = 0; i < cfg.layout_rows.length; i++) {
    const rawRow = cfg.layout_rows[i];
    if (!rawRow || !Array.isArray(rawRow.elements)) continue;
    const cleanElements: ReceiptLayoutElement[] = [];

    for (const el of rawRow.elements) {
      if (!el || !validIds.has(el.id) || seen.has(el.id)) continue;
      seen.add(el.id);
      const meta = RECEIPT_ELEMENT_META[el.id];
      cleanElements.push({
        id: el.id,
        enabled: el.enabled !== false,
        font_size_px:
          el.font_size_px !== undefined && Number.isFinite(Number(el.font_size_px))
            ? clampNumber(el.font_size_px, 7, 26, 11)
            : undefined,
        bold: el.bold ?? meta.defaultBold ?? false,
        uppercase: el.uppercase ?? meta.defaultUppercase ?? false,
        align: el.align === 'left' || el.align === 'center' || el.align === 'right' ? el.align : meta.defaultAlign,
        width_pct:
          el.width_pct !== undefined && Number.isFinite(Number(el.width_pct))
            ? clampNumber(el.width_pct, 15, 85, 50)
            : undefined
      });
      if (cleanElements.length >= 3) break;
    }

    if (cleanElements.length > 0) {
      normalizedRows.push({
        id: rawRow.id || `row-${i}-${cleanElements[0].id}`,
        elements: cleanElements,
        divider_bottom: Boolean(rawRow.divider_bottom)
      });
    }
  }

  // Append any elements missing from an older saved layout as disabled rows so nothing gets lost
  for (const id of ALL_RECEIPT_ELEMENT_IDS) {
    if (!seen.has(id)) {
      normalizedRows.push({
        id: `row-extra-${id}`,
        elements: [makeDefaultElement(id, cfg, { enabled: false })]
      });
    }
  }

  return normalizedRows;
}

function makeUniqueRowId(rows: ReceiptLayoutRow[], prefix: string): string {
  const existing = new Set(rows.map((r) => r.id));
  if (!existing.has(prefix)) return prefix;
  let n = 1;
  while (existing.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

export function moveRowByStep(
  rows: ReceiptLayoutRow[],
  rowId: string,
  direction: 'up' | 'down'
): ReceiptLayoutRow[] {
  const idx = rows.findIndex((r) => r.id === rowId);
  if (idx === -1) return rows;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= rows.length) return rows;

  const next = [...rows];
  const [moved] = next.splice(idx, 1);
  next.splice(targetIdx, 0, moved);
  return next;
}

export function toggleRowDivider(rows: ReceiptLayoutRow[], rowId: string): ReceiptLayoutRow[] {
  return rows.map((r) => (r.id === rowId ? { ...r, divider_bottom: !r.divider_bottom } : r));
}

export function moveElementToRow(
  rows: ReceiptLayoutRow[],
  elementId: ReceiptElementId,
  targetRowId: string,
  placement: 'above' | 'below' | 'left' | 'right'
): ReceiptLayoutRow[] {
  let movingElement: ReceiptLayoutElement | null = null;
  let sourceRowId: string | null = null;

  for (const row of rows) {
    const found = row.elements.find((e) => e.id === elementId);
    if (found) {
      movingElement = { ...found };
      sourceRowId = row.id;
      break;
    }
  }

  if (!movingElement || !sourceRowId) return rows;

  // Check if dropping into same row horizontally when it's already the only element
  const targetRowOriginal = rows.find((r) => r.id === targetRowId);
  if (!targetRowOriginal) return rows;
  if (sourceRowId === targetRowId && targetRowOriginal.elements.length === 1) {
    return rows;
  }

  // Cap max 3 distinct elements per row on horizontal merge
  const targetWithoutMoved = targetRowOriginal.elements.filter((e) => e.id !== elementId);
  if ((placement === 'left' || placement === 'right') && targetWithoutMoved.length >= 3) {
    return rows;
  }

  // Step 1: remove from original row and drop empty rows (except preserve target reference via id)
  const stripped: ReceiptLayoutRow[] = [];
  for (const row of rows) {
    const remaining = row.elements.filter((e) => e.id !== elementId);
    if (remaining.length > 0) {
      stripped.push({ ...row, elements: remaining });
    }
  }

  const targetIdx = stripped.findIndex((r) => r.id === targetRowId);
  if (targetIdx === -1) {
    // Source row was targetRow and had only 1 element? Already returned above. Defensive append:
    return [
      ...stripped,
      {
        id: makeUniqueRowId(stripped, `row-${elementId}`),
        elements: [{ ...movingElement, width_pct: undefined }]
      }
    ];
  }

  if (placement === 'left' || placement === 'right') {
    const updatedTarget = { ...stripped[targetIdx] };
    const nextEls =
      placement === 'left'
        ? [movingElement, ...updatedTarget.elements]
        : [...updatedTarget.elements, movingElement];
    updatedTarget.elements = nextEls.map((el) => ({ ...el }));
    const nextRows = [...stripped];
    nextRows[targetIdx] = updatedTarget;
    return nextRows;
  }

  // Vertical insertion as standalone row above or below targetRowId
  const newRow: ReceiptLayoutRow = {
    id: makeUniqueRowId(stripped, `row-${elementId}`),
    elements: [{ ...movingElement, width_pct: undefined }],
    divider_bottom: false
  };
  const insertAt = placement === 'above' ? targetIdx : targetIdx + 1;
  const nextRows = [...stripped];
  nextRows.splice(insertAt, 0, newRow);
  return nextRows;
}

export function mergeElementWithAdjacentRow(
  rows: ReceiptLayoutRow[],
  elementId: ReceiptElementId,
  direction: 'up' | 'down'
): ReceiptLayoutRow[] {
  const rowIdx = rows.findIndex((r) => r.elements.some((e) => e.id === elementId));
  if (rowIdx === -1) return rows;
  const targetIdx = direction === 'up' ? rowIdx - 1 : rowIdx + 1;
  if (targetIdx < 0 || targetIdx >= rows.length) return rows;
  const targetRow = rows[targetIdx];
  if (targetRow.elements.length >= 3) return rows;

  const placement = direction === 'up' ? 'right' : 'left';
  return moveElementToRow(rows, elementId, targetRow.id, placement);
}

export function splitElementToOwnRow(
  rows: ReceiptLayoutRow[],
  elementId: ReceiptElementId
): ReceiptLayoutRow[] {
  const rowIdx = rows.findIndex((r) => r.elements.some((e) => e.id === elementId));
  if (rowIdx === -1) return rows;
  const row = rows[rowIdx];
  if (row.elements.length <= 1) return rows;
  return moveElementToRow(rows, elementId, row.id, 'below');
}

export function moveElementHorizontally(
  rows: ReceiptLayoutRow[],
  elementId: ReceiptElementId,
  direction: 'left' | 'right'
): ReceiptLayoutRow[] {
  return rows.map((row) => {
    const idx = row.elements.findIndex((e) => e.id === elementId);
    if (idx === -1 || row.elements.length < 2) return row;
    const targetIdx = direction === 'left' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= row.elements.length) return row;
    const nextEls = [...row.elements];
    const [moved] = nextEls.splice(idx, 1);
    nextEls.splice(targetIdx, 0, moved);
    return { ...row, elements: nextEls };
  });
}

export function updateReceiptElement(
  rows: ReceiptLayoutRow[],
  elementId: ReceiptElementId,
  patch: Partial<ReceiptLayoutElement>
): ReceiptLayoutRow[] {
  return rows.map((row) => {
    if (!row.elements.some((e) => e.id === elementId)) return row;
    return {
      ...row,
      elements: row.elements.map((el) => {
        if (el.id !== elementId) return el;
        const nextFont =
          'font_size_px' in patch
            ? patch.font_size_px === undefined
              ? undefined
              : clampNumber(patch.font_size_px, 7, 26, 11)
            : el.font_size_px;
        const nextWidth =
          'width_pct' in patch
            ? patch.width_pct === undefined
              ? undefined
              : clampNumber(patch.width_pct, 15, 85, 50)
            : el.width_pct;
        return {
          ...el,
          ...patch,
          font_size_px: nextFont,
          width_pct: nextWidth
        };
      })
    };
  });
}

export function syncLegacyFlagsFromLayoutRows(
  cfg: ReceiptCopyConfig,
  rows: ReceiptLayoutRow[]
): ReceiptCopyConfig {
  const enabledMap = new Map<ReceiptElementId, boolean>();
  for (const r of rows) {
    for (const el of r.elements) {
      enabledMap.set(el.id, el.enabled);
    }
  }
  const isOn = (id: ReceiptElementId, fallback: boolean) => enabledMap.get(id) ?? fallback;

  return {
    ...cfg,
    layout_rows: rows,
    show_header_slogan: isOn('header_slogan', cfg.show_header_slogan),
    show_company_cnpj: isOn('company_cnpj', cfg.show_company_cnpj),
    show_company_contact: isOn('company_contact', cfg.show_company_contact),
    show_company_address: isOn('company_address', cfg.show_company_address),
    show_attendant: isOn('attendant', cfg.show_attendant),
    show_technician: isOn('technician', cfg.show_technician),
    show_customer_phone: isOn('customer_phone', cfg.show_customer_phone),
    show_customer_document: isOn('customer_document', cfg.show_customer_document),
    show_items: isOn('items_list', cfg.show_items),
    show_notes: isOn('order_notes', cfg.show_notes),
    show_prices:
      isOn('subtotal', false) ||
      isOn('discount', false) ||
      isOn('surcharge', false) ||
      isOn('total_amount', cfg.show_prices),
    show_payment_details: isOn('payment_details', cfg.show_payment_details),
    show_qr_code: isOn('qr_code', cfg.show_qr_code),
    show_footer_terms: isOn('footer_terms', cfg.show_footer_terms),
    show_customer_signature: isOn('customer_signature', cfg.show_customer_signature),
    show_attendant_signature: isOn('attendant_signature', cfg.show_attendant_signature)
  };
}

export function resolveRowColumnWidths(elements: ReceiptLayoutElement[]): number[] {
  const n = elements.length;
  if (n === 0) return [];
  if (n === 1) return [100];

  const minWidth = 15;
  const raw = elements.map((el) =>
    typeof el.width_pct === 'number' && Number.isFinite(el.width_pct) && el.width_pct > 0
      ? el.width_pct
      : null
  );

  const explicitSum = raw.reduce<number>((acc, v) => acc + (v ?? 0), 0);
  const unsetCount = raw.filter((v) => v === null).length;

  let floats: number[];
  if (unsetCount === n) {
    floats = Array(n).fill(100 / n);
  } else if (unsetCount === 0) {
    floats = raw.map((v) => v as number);
  } else {
    const remaining = Math.max(unsetCount * minWidth, 100 - explicitSum);
    const eachUnset = remaining / unsetCount;
    floats = raw.map((v) => (v !== null ? v : eachUnset));
  }

  // Enforce minimum before scaling so no column collapses below 15%
  const totalFloat = floats.reduce((a, b) => a + b, 0) || 100;
  const ints = floats.map((f) => Math.max(minWidth, Math.round((f / totalFloat) * 100)));
  let diff = 100 - ints.reduce((a, b) => a + b, 0);

  // Reconcile rounding difference cleanly on columns with room
  let guard = 0;
  while (diff !== 0 && guard < 200) {
    guard++;
    if (diff > 0) {
      // Add 1 to largest or last column
      let targetIdx = n - 1;
      for (let i = 0; i < n; i++) {
        if (ints[i] >= ints[targetIdx]) targetIdx = i;
      }
      ints[targetIdx] += 1;
      diff -= 1;
    } else {
      // Subtract 1 from widest column still above minWidth
      let bestIdx = -1;
      for (let i = 0; i < n; i++) {
        if (ints[i] > minWidth && (bestIdx === -1 || ints[i] > ints[bestIdx])) {
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;
      ints[bestIdx] -= 1;
      diff += 1;
    }
  }

  return ints;
}

export function resizeRowElementWidth(
  rows: ReceiptLayoutRow[],
  elementId: ReceiptElementId,
  targetPct: number
): ReceiptLayoutRow[] {
  return rows.map((row) => {
    const enabledEls = row.elements.filter((e) => e.enabled);
    const targetEnabledIdx = enabledEls.findIndex((e) => e.id === elementId);
    if (targetEnabledIdx === -1 || enabledEls.length < 2) return row;

    const minEach = 15;
    const maxAllowed = 100 - minEach * (enabledEls.length - 1);
    const clampedTarget = Math.round(clampNumber(targetPct, minEach, maxAllowed, Math.floor(100 / enabledEls.length)));
    const remainingForSiblings = 100 - clampedTarget;

    const currentWidths = resolveRowColumnWidths(enabledEls);
    const siblingIndices = enabledEls
      .map((_, i) => i)
      .filter((i) => i !== targetEnabledIdx);
    const siblingSum = siblingIndices.reduce((acc, idx) => acc + currentWidths[idx], 0) || siblingIndices.length;

    const nextWidths = [...currentWidths];
    nextWidths[targetEnabledIdx] = clampedTarget;

    let assigned = 0;
    for (let s = 0; s < siblingIndices.length; s++) {
      const idx = siblingIndices[s];
      if (s === siblingIndices.length - 1) {
        nextWidths[idx] = Math.max(minEach, remainingForSiblings - assigned);
      } else {
        const share = Math.max(
          minEach,
          Math.round((currentWidths[idx] / siblingSum) * remainingForSiblings)
        );
        const maxShareHere = remainingForSiblings - assigned - minEach * (siblingIndices.length - 1 - s);
        const bounded = Math.min(share, maxShareHere);
        nextWidths[idx] = bounded;
        assigned += bounded;
      }
    }

    const widthById = new Map<ReceiptElementId, number>();
    enabledEls.forEach((el, i) => widthById.set(el.id, nextWidths[i]));

    return {
      ...row,
      elements: row.elements.map((el) =>
        widthById.has(el.id) ? { ...el, width_pct: widthById.get(el.id) } : el
      )
    };
  });
}

export function resizeAdjacentRowElements(
  rows: ReceiptLayoutRow[],
  rowId: string,
  leftElementId: ReceiptElementId,
  rightElementId: ReceiptElementId,
  newLeftPct: number
): ReceiptLayoutRow[] {
  return rows.map((row) => {
    if (row.id !== rowId) return row;
    const enabledEls = row.elements.filter((e) => e.enabled);
    const leftIdx = enabledEls.findIndex((e) => e.id === leftElementId);
    const rightIdx = enabledEls.findIndex((e) => e.id === rightElementId);
    if (leftIdx === -1 || rightIdx === -1 || leftIdx === rightIdx) return row;

    const currentWidths = resolveRowColumnWidths(enabledEls);
    const pairTotal = currentWidths[leftIdx] + currentWidths[rightIdx];
    const minEach = 15;
    if (pairTotal < minEach * 2) return row;

    const clampedLeft = Math.round(
      clampNumber(newLeftPct, minEach, pairTotal - minEach, Math.round(pairTotal / 2))
    );
    const nextWidths = [...currentWidths];
    nextWidths[leftIdx] = clampedLeft;
    nextWidths[rightIdx] = pairTotal - clampedLeft;

    const widthById = new Map<ReceiptElementId, number>();
    enabledEls.forEach((el, i) => widthById.set(el.id, nextWidths[i]));

    return {
      ...row,
      elements: row.elements.map((el) =>
        widthById.has(el.id) ? { ...el, width_pct: widthById.get(el.id) } : el
      )
    };
  });
}

export function resetRowColumnWidths(
  rows: ReceiptLayoutRow[],
  rowId: string
): ReceiptLayoutRow[] {
  return rows.map((row) =>
    row.id === rowId
      ? { ...row, elements: row.elements.map((el) => ({ ...el, width_pct: undefined })) }
      : row
  );
}

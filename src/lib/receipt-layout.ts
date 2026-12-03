import {
  CompanySettings,
  ReceiptCopyConfig,
  ReceiptFontFamily,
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
  key: Exclude<keyof ReceiptCopyConfig, 'custom_title' | 'section_order' | 'section_align'>;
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
      return true; // Nome da empresa sempre disponível se bloco ativo, ou via campos internos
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

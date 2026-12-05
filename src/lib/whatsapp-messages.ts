import {
  ServiceOrder,
  ServiceOrderItem,
  WhatsAppEventType,
  WhatsAppMessageTemplateKey,
  WhatsAppMessageTemplates
} from '@/types';
import { AppStore } from '@/lib/store';
import { normalizeBrazilWhatsAppE164 } from '@/lib/whatsapp-official';

export interface WhatsAppTemplateVariableDef {
  token: string;
  label: string;
  sample: string;
}

export interface WhatsAppMessageTemplateMeta {
  key: WhatsAppMessageTemplateKey;
  title: string;
  subtitle: string;
  whereUsed: string;
  variables: WhatsAppTemplateVariableDef[];
  metaEventType?: Exclude<WhatsAppEventType, 'TEST'>;
  metaOrderedTokens?: string[];
}

export const DEFAULT_WHATSAPP_MESSAGE_TEMPLATES: Record<WhatsAppMessageTemplateKey, string> = {
  order_opened:
    'Olá, *{{cliente}}*!\n\n' +
    'Seu atendimento foi aberto com sucesso na *{{empresa}}*.\n' +
    '📋 *OS:* #{{os}}\n\n' +
    '*Itens recebidos:*\n{{itens}}\n\n' +
    '💰 *Valor:* {{valor}}\n\n' +
    '🔍 *Acompanhe em tempo real pelo link:*\n{{link}}\n\n' +
    'Obrigado pela preferência!',
  order_in_progress:
    'Olá, *{{cliente}}*!\n\n' +
    'Atualização sobre sua Ordem de Serviço *#{{os}}* ({{item}}) na *{{empresa}}*.\n' +
    '📌 *Status atual:* {{status}}\n\n' +
    '🔍 *Acompanhe o andamento em tempo real:*\n{{link}}\n\n' +
    'Qualquer dúvida, estamos à disposição!',
  quality_review:
    'Olá, *{{cliente}}*!\n\n' +
    'Enviamos uma *foto de teste de qualidade* do seu item *{{item}}* (OS *#{{os}}*) na *{{empresa}}*.\n\n' +
    '📸 *Veja a foto e confirme pelo link:*\n{{link}}\n\n' +
    'Você pode aceitar ou recusar diretamente pela página de acompanhamento!',
  order_ready:
    'Olá, *{{cliente}}*!\n\n' +
    'Sua Ordem de Serviço *#{{os}}* ({{item}}) está *PRONTA PARA RETIRADA* na *{{empresa}}*!\n\n' +
    '💰 *Valor Total:* {{valor}}\n' +
    '🔍 *Acompanhe / veja o comprovante pelo link:*\n{{link}}\n\n' +
    'Aguardamos você para a retirada!',
  order_delivered:
    'Olá, *{{cliente}}*!\n\n' +
    'Confirmamos a entrega da sua OS *#{{os}}* na *{{empresa}}* em {{data_entrega}}.\n' +
    '{{nfce}}\n' +
    '🔍 *Comprovante digital:*\n{{link}}\n\n' +
    'Agradecemos a confiança e preferência! Caso precise de suprimentos ou novos serviços, estamos à disposição.',
  pickup_reminder:
    'Olá, *{{cliente}}*!\n\n' +
    'Lembrete amigável da *{{empresa}}*: sua Ordem de Serviço *#{{os}}* ({{item}}) está pronta para retirada há *{{dias_pronta}} dias*.\n\n' +
    '💰 *Valor Total:* {{valor}}\n' +
    '🔍 *Detalhes e comprovante:*\n{{link}}\n\n' +
    'Aguardamos você! Caso precise combinar outro dia, é só responder por aqui.'
};

export const WHATSAPP_MESSAGE_TEMPLATE_META: WhatsAppMessageTemplateMeta[] = [
  {
    key: 'order_opened',
    title: 'Abertura de OS (Comprovante de Entrada)',
    subtitle: 'Enviada ao concluir uma nova entrada/OS pelo botão Enviar Comprovante via WhatsApp.',
    whereUsed: 'Nova Entrada / OS',
    metaEventType: 'ORDER_OPENED',
    metaOrderedTokens: ['cliente', 'os', 'empresa', 'itens', 'link'],
    variables: [
      { token: 'cliente', label: 'Nome do cliente', sample: 'Maria Silva' },
      { token: 'os', label: 'Número da OS', sample: 'OS-2026-0142' },
      { token: 'empresa', label: 'Nome da loja', sample: 'WorkPrint' },
      { token: 'itens', label: 'Lista de itens', sample: '• HP 667 Preto (CRT-001)\n• HP 667 Color (CRT-002)' },
      { token: 'valor', label: 'Valor total', sample: 'R$ 95,00' },
      { token: 'link', label: 'Link de rastreio', sample: 'https://agilos.supremeapps.com.br/acompanhar/abc123' }
    ]
  },
  {
    key: 'order_in_progress',
    title: 'Atualização de Andamento / Status',
    subtitle: 'Enviada quando a OS ou item ainda está em bancada e você clica em Avisar no WhatsApp.',
    whereUsed: 'Bancada Kanban & Entradas',
    variables: [
      { token: 'cliente', label: 'Nome do cliente', sample: 'Maria Silva' },
      { token: 'os', label: 'Número da OS', sample: 'OS-2026-0142' },
      { token: 'item', label: 'Item / Modelo', sample: 'HP 667 Preto' },
      { token: 'empresa', label: 'Nome da loja', sample: 'WorkPrint' },
      { token: 'status', label: 'Status atual', sample: 'Em Bancada / Recarga' },
      { token: 'link', label: 'Link de rastreio', sample: 'https://agilos.supremeapps.com.br/acompanhar/abc123' }
    ]
  },
  {
    key: 'quality_review',
    title: 'Aprovação de Qualidade (Fotos / Laudo)',
    subtitle: 'Enviada quando há foto de teste/qualidade aguardando aprovação do cliente.',
    whereUsed: 'Bancada Kanban (Aprovação)',
    metaEventType: 'QUALITY_REVIEW',
    metaOrderedTokens: ['cliente', 'os', 'empresa', 'link'],
    variables: [
      { token: 'cliente', label: 'Nome do cliente', sample: 'Maria Silva' },
      { token: 'os', label: 'Número da OS', sample: 'OS-2026-0142' },
      { token: 'item', label: 'Item / Modelo', sample: 'HP 667 Preto' },
      { token: 'empresa', label: 'Nome da loja', sample: 'WorkPrint' },
      { token: 'link', label: 'Link de rastreio', sample: 'https://agilos.supremeapps.com.br/acompanhar/abc123' }
    ]
  },
  {
    key: 'order_ready',
    title: 'OS / Item Pronto para Retirada',
    subtitle: 'Enviada quando o serviço foi finalizado e está pronto para o cliente retirar.',
    whereUsed: 'Bancada, Entradas & Detalhes da OS',
    metaEventType: 'ORDER_READY',
    metaOrderedTokens: ['cliente', 'os', 'empresa', 'valor', 'link'],
    variables: [
      { token: 'cliente', label: 'Nome do cliente', sample: 'Maria Silva' },
      { token: 'os', label: 'Número da OS', sample: 'OS-2026-0142' },
      { token: 'item', label: 'Item / Modelo', sample: 'HP 667 Preto' },
      { token: 'empresa', label: 'Nome da loja', sample: 'WorkPrint' },
      { token: 'valor', label: 'Valor total', sample: 'R$ 95,00' },
      { token: 'link', label: 'Link de rastreio', sample: 'https://agilos.supremeapps.com.br/acompanhar/abc123' }
    ]
  },
  {
    key: 'order_delivered',
    title: 'Confirmação de Entrega & Baixa',
    subtitle: 'Enviada para OS já entregue/baixada, com confirmação de retirada e NFC-e quando houver.',
    whereUsed: 'Entradas & Histórico / Detalhes',
    metaEventType: 'ORDER_DELIVERED',
    metaOrderedTokens: ['cliente', 'os', 'empresa', 'data_entrega', 'link'],
    variables: [
      { token: 'cliente', label: 'Nome do cliente', sample: 'Maria Silva' },
      { token: 'os', label: 'Número da OS', sample: 'OS-2026-0142' },
      { token: 'empresa', label: 'Nome da loja', sample: 'WorkPrint' },
      { token: 'data_entrega', label: 'Data/hora da entrega', sample: '05/12/2026 14:30' },
      { token: 'nfce', label: 'NFC-e (quando informada)', sample: '🧾 *NFC-e:* 000458' },
      { token: 'link', label: 'Link de rastreio', sample: 'https://agilos.supremeapps.com.br/acompanhar/abc123' }
    ]
  },
  {
    key: 'pickup_reminder',
    title: 'Lembrete de Retirada Pendente (OS Não Retirada)',
    subtitle: 'Enviada quando o cliente ainda não retirou o equipamento após os dias configurados na régua.',
    whereUsed: 'Retiradas Pendentes',
    metaEventType: 'PICKUP_REMINDER',
    metaOrderedTokens: ['cliente', 'os', 'empresa', 'dias_pronta', 'valor', 'link'],
    variables: [
      { token: 'cliente', label: 'Nome do cliente', sample: 'Maria Silva' },
      { token: 'os', label: 'Número da OS', sample: 'OS-2026-0142' },
      { token: 'item', label: 'Item / Modelo', sample: 'Toner Brother TN-1060' },
      { token: 'empresa', label: 'Nome da loja', sample: 'WorkPrint' },
      { token: 'dias_pronta', label: 'Dias pronta na prateleira', sample: '19' },
      { token: 'numero_aviso', label: 'Número do aviso atual', sample: '2' },
      { token: 'valor', label: 'Valor total', sample: 'R$ 180,00' },
      { token: 'link', label: 'Link de rastreio', sample: 'https://agilos.supremeapps.com.br/acompanhar/abc123' }
    ]
  }
];

export function resolveWhatsAppMessageTemplates(
  custom?: WhatsAppMessageTemplates | null
): Record<WhatsAppMessageTemplateKey, string> {
  return {
    order_opened:
      custom?.order_opened && custom.order_opened.trim()
        ? custom.order_opened
        : DEFAULT_WHATSAPP_MESSAGE_TEMPLATES.order_opened,
    order_in_progress:
      custom?.order_in_progress && custom.order_in_progress.trim()
        ? custom.order_in_progress
        : DEFAULT_WHATSAPP_MESSAGE_TEMPLATES.order_in_progress,
    quality_review:
      custom?.quality_review && custom.quality_review.trim()
        ? custom.quality_review
        : DEFAULT_WHATSAPP_MESSAGE_TEMPLATES.quality_review,
    order_ready:
      custom?.order_ready && custom.order_ready.trim()
        ? custom.order_ready
        : DEFAULT_WHATSAPP_MESSAGE_TEMPLATES.order_ready,
    order_delivered:
      custom?.order_delivered && custom.order_delivered.trim()
        ? custom.order_delivered
        : DEFAULT_WHATSAPP_MESSAGE_TEMPLATES.order_delivered,
    pickup_reminder:
      custom?.pickup_reminder && custom.pickup_reminder.trim()
        ? custom.pickup_reminder
        : DEFAULT_WHATSAPP_MESSAGE_TEMPLATES.pickup_reminder
  };
}

export function renderWhatsAppMessageTemplate(
  template: string,
  variables: Record<string, string | undefined | null>
): string {
  const normalizedVars: Record<string, string> = {};
  for (const [k, v] of Object.entries(variables)) {
    normalizedVars[k.toLowerCase()] = v !== undefined && v !== null ? String(v) : '';
  }

  const replaced = String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, tokenName) => {
    const key = String(tokenName || '').toLowerCase();
    if (Object.prototype.hasOwnProperty.call(normalizedVars, key)) {
      return normalizedVars[key];
    }
    return match;
  });

  return replaced
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function convertTemplateToMetaPositional(
  template: string,
  orderedTokens: string[]
): string {
  const indexMap = new Map<string, number>();
  orderedTokens.forEach((tok, idx) => {
    indexMap.set(tok.toLowerCase(), idx + 1);
  });

  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, tokenName) => {
    const pos = indexMap.get(String(tokenName || '').toLowerCase());
    return pos ? `{{${pos}}}` : match;
  });
}

export function buildWhatsAppOrderMessage(params: {
  tenantId: string;
  companyName: string;
  order?: ServiceOrder | null;
  item?: ServiceOrderItem | null;
  templateKey: WhatsAppMessageTemplateKey;
  statusLabel?: string;
  origin?: string;
  daysReady?: number;
  reminderNumber?: number;
}): string {
  const settings = AppStore.getSettings(params.tenantId);
  const resolvedTemplates = resolveWhatsAppMessageTemplates(settings.whatsapp_message_templates);
  const rawTemplate = resolvedTemplates[params.templateKey] || DEFAULT_WHATSAPP_MESSAGE_TEMPLATES[params.templateKey];

  const order = params.order;
  const item = params.item;
  const custName = (item?.customer_name || order?.customer?.name || 'Cliente').trim() || 'Cliente';
  const orderNumber = (item?.order_number || order?.order_number || '').trim();
  const companyName = (params.companyName || 'Agil OS').trim();

  const resolvedOrigin =
    params.origin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://agilos.supremeapps.com.br');

  const trackingTokenOrId = order?.tracking_token || order?.id || '';
  const trackingUrl = trackingTokenOrId ? `${resolvedOrigin}/acompanhar/${trackingTokenOrId}` : resolvedOrigin;

  const orderItems = order?.items || (item ? [item] : []);
  const itemsList =
    orderItems.length > 0
      ? orderItems
          .map(it => `• ${it.model?.name || 'Item'}${it.internal_identifier ? ` (${it.internal_identifier})` : ''}`)
          .join('\n')
      : '• Itens recebidos';

  const focusedItemName =
    item?.model?.name ||
    item?.internal_identifier ||
    orderItems[0]?.model?.name ||
    orderItems[0]?.internal_identifier ||
    'Equipamento / Item';

  const totalFormatted = new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  }).format(Number(order?.total_amount ?? item?.total_amount ?? 0) || 0);

  const deliveredAt = order?.delivery_info?.delivered_at
    ? new Date(order.delivery_info.delivered_at).toLocaleString('pt-BR')
    : new Date().toLocaleString('pt-BR');

  const nfceRaw = order?.delivery_info?.nfce_number?.trim();
  const nfceText = nfceRaw ? `🧾 *NFC-e:* ${nfceRaw}` : '';

  const statusText = (params.statusLabel || item?.status || order?.status || 'Em andamento').trim();

  return renderWhatsAppMessageTemplate(rawTemplate, {
    cliente: custName,
    os: orderNumber,
    empresa: companyName,
    itens: itemsList,
    item: focusedItemName,
    status: statusText,
    valor: totalFormatted,
    link: trackingUrl,
    data_entrega: deliveredAt,
    nfce: nfceText,
    dias_pronta: String(Math.max(0, Math.round(params.daysReady ?? 0))),
    numero_aviso: String(Math.max(1, Math.round(params.reminderNumber ?? 1)))
  });
}

export function buildWhatsAppWebUrl(
  rawPhone: string | undefined | null,
  message: string
): string | null {
  const e164 = normalizeBrazilWhatsAppE164(rawPhone);
  if (!e164) return null;
  return `https://wa.me/${e164}?text=${encodeURIComponent(message)}`;
}

import {
  AuditLog,
  Payment,
  ServiceOrder,
  ServiceOrderItem
} from '@/types';

export interface ItemWeightMetrics {
  inputWeight?: number;
  outputWeight?: number;
  deltaGrams?: number;
}

export type OrderTimelineTone = 'blue' | 'purple' | 'amber' | 'emerald' | 'rose' | 'slate';

export interface OrderTimelineEvent {
  id: string;
  timestamp: string;
  title: string;
  details?: string;
  actor?: string;
  tone: OrderTimelineTone;
}

function toFiniteNumber(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const num = Number(raw);
  return Number.isFinite(num) ? num : undefined;
}

/**
 * Extracts weighing metrics (input, output, delta) from an item's custom fields
 * or its service field_data fallback.
 */
export function extractItemWeightMetrics(item: ServiceOrderItem): ItemWeightMetrics | null {
  const cfv = item.custom_field_values || {};
  let inputWeight = toFiniteNumber(cfv.input_weight_grams ?? cfv.input_weight);
  let outputWeight = toFiniteNumber(cfv.output_weight_grams ?? cfv.output_weight);

  if (inputWeight === undefined || outputWeight === undefined) {
    const services = Array.isArray(item.services) ? item.services : [];
    for (const srv of services) {
      const fd = srv.field_data || {};
      if (inputWeight === undefined) {
        inputWeight = toFiniteNumber(fd.input_weight ?? fd.input_weight_grams);
      }
      if (outputWeight === undefined) {
        outputWeight = toFiniteNumber(fd.output_weight ?? fd.output_weight_grams);
      }
      if (inputWeight !== undefined && outputWeight !== undefined) break;
    }
  }

  if (inputWeight === undefined && outputWeight === undefined) {
    return null;
  }

  const deltaGrams =
    inputWeight !== undefined && outputWeight !== undefined
      ? Number((outputWeight - inputWeight).toFixed(1))
      : undefined;

  return {
    inputWeight,
    outputWeight,
    deltaGrams
  };
}

/**
 * Merges payments embedded on the order with tenant-level payments matching order.id,
 * deduplicating entries and sorting chronologically.
 */
export function collectOrderPayments(
  order: ServiceOrder,
  tenantPayments: Payment[] = []
): Payment[] {
  const seen = new Set<string>();
  const combined: Payment[] = [];

  const pushUnique = (p: Payment) => {
    const key =
      p.id && p.id.trim()
        ? `id:${p.id.trim()}`
        : `cmp:${p.payment_method}|${Number(p.amount) || 0}|${p.paid_at || p.created_at || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    combined.push(p);
  };

  for (const p of order.payments || []) {
    pushUnique(p);
  }
  for (const p of tenantPayments) {
    if (p.service_order_id === order.id) {
      pushUnique(p);
    }
  }

  return combined.sort((a, b) => {
    const ta = new Date(a.paid_at || a.created_at || 0).getTime();
    const tb = new Date(b.paid_at || b.created_at || 0).getTime();
    return ta - tb;
  });
}

function mapActionToTitleAndTone(actionRaw?: string): { title: string; tone: OrderTimelineTone } {
  const action = (actionRaw || '').trim().toUpperCase();
  switch (action) {
    case 'CRIACAO_ORDEM_SERVICO':
      return { title: 'OS aberta', tone: 'blue' };
    case 'DIAGNOSTICO_TECNICO':
      return { title: 'Diagnóstico e bancada', tone: 'amber' };
    case 'ATRIBUICAO_TECNICO':
      return { title: 'Técnico atribuído', tone: 'purple' };
    case 'EDICAO_ORDEM_SERVICO':
      return { title: 'Dados da OS editados', tone: 'blue' };
    case 'TROCA_MODELO_ITEM':
      return { title: 'Modelo do item alterado', tone: 'amber' };
    case 'AJUSTE_SERVICO_OS':
    case 'AJUSTE_SERVICO_ITEM':
    case 'AJUSTE_VALOR_SERVICO':
    case 'SERVICO':
      return { title: action === 'AJUSTE_VALOR_SERVICO' ? 'Valor do serviço ajustado' : 'Serviços atualizados', tone: 'purple' };
    case 'ENTREGA_ORDEM_SERVICO':
      return { title: 'Entregue e baixada', tone: 'emerald' };
    case 'AJUSTE_OS_BAIXADA':
      return { title: 'Ajuste pós-baixa', tone: 'amber' };
    case 'REABERTURA_ORDEM_SERVICO':
      return { title: 'OS reaberta', tone: 'rose' };
    case 'CORTESIA_SERVICO':
      return { title: 'Cortesia atualizada', tone: 'amber' };
    case 'ACEITE_QUALIDADE_CLIENTE':
      return { title: 'Qualidade aprovada pelo cliente', tone: 'emerald' };
    case 'RECUSA_QUALIDADE_CLIENTE':
      return { title: 'Qualidade recusada pelo cliente', tone: 'rose' };
    case 'AVISO_RETIRADA_OS':
      return { title: 'Aviso de retirada registrado', tone: 'blue' };
    case 'DEVOLUCAO_PAGAMENTO':
      return { title: 'Devolução registrada', tone: 'amber' };
    default: {
      const formatted = action
        ? action
            .toLowerCase()
            .replace(/_/g, ' ')
            .replace(/\b\w/g, ch => ch.toUpperCase())
        : 'Atualização da OS';
      return { title: formatted, tone: 'slate' };
    }
  }
}

function getTimelineLogKey(log: AuditLog): string {
  const id = (log.id || '').trim();
  if (id) return `id:${id}`;
  return `cmp:${log.action || ''}|${log.created_at || ''}|${log.details || ''}`;
}

/**
 * Merges remote RPC timeline logs with local optimistic audit logs,
 * deduplicating entries while preserving all distinct events.
 */
export function mergeOrderTimelineLogs(
  remoteLogs: AuditLog[] = [],
  localLogs: AuditLog[] = []
): AuditLog[] {
  const seen = new Set<string>();
  const merged: AuditLog[] = [];

  for (const log of [...remoteLogs, ...localLogs]) {
    if (!log) continue;
    const key = getTimelineLogKey(log);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(log);
  }

  return merged;
}

/**
 * Builds the chronological timeline of an order from matching audit logs,
 * synthesizing opening and delivery milestones when explicit logs are missing.
 */
export function buildOrderTimeline(
  order: ServiceOrder,
  auditLogs: AuditLog[] = []
): OrderTimelineEvent[] {
  const items = Array.isArray(order.items) ? order.items : [];
  const itemIds = new Set(items.map(it => it.id).filter(Boolean));
  const itemServiceIds = new Set(
    items.flatMap(it => (Array.isArray(it.services) ? it.services.map(s => s.id) : [])).filter(Boolean)
  );
  const orderNumber = (order.order_number || '').trim();

  const seenKeys = new Set<string>();
  const matchingLogs = auditLogs.filter(log => {
    if (!log) return false;
    const matchesResource = Boolean(
      log.resource_id &&
        (log.resource_id === order.id ||
          itemIds.has(log.resource_id) ||
          itemServiceIds.has(log.resource_id))
    );
    const matchesOrderNumber = Boolean(orderNumber && log.details && log.details.includes(orderNumber));
    if (!matchesResource && !matchesOrderNumber) {
      return false;
    }
    const key = getTimelineLogKey(log);
    if (seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  });

  const events: OrderTimelineEvent[] = matchingLogs.map((log, idx) => {
    const mapped = mapActionToTitleAndTone(log.action);
    return {
      id: log.id || `log-${idx}`,
      timestamp: log.created_at,
      title: mapped.title,
      details: log.details,
      actor: log.user_name,
      tone: mapped.tone
    };
  });

  const hasCreationLog = matchingLogs.some(
    l => (l.action || '').trim().toUpperCase() === 'CRIACAO_ORDEM_SERVICO'
  );
  if (!hasCreationLog && order.opened_at) {
    events.push({
      id: `synthetic-open-${order.id}`,
      timestamp: order.opened_at,
      title: 'OS aberta',
      actor: order.opened_by_name,
      details: `Ordem ${order.order_number} aberta no balcão (${items.length} ${items.length === 1 ? 'item' : 'itens'}).`,
      tone: 'blue'
    });
  }

  const deliveredAt = order.delivery_info?.delivered_at || order.delivered_at;
  const hasDeliveryLog = matchingLogs.some(
    l => (l.action || '').trim().toUpperCase() === 'ENTREGA_ORDEM_SERVICO'
  );
  if (!hasDeliveryLog && (order.status === 'ENTREGUE' || deliveredAt) && deliveredAt) {
    const receiver = order.delivery_info?.receiver_name
      ? `Retirado por: ${order.delivery_info.receiver_name}.`
      : 'Entrega registrada.';
    events.push({
      id: `synthetic-delivery-${order.id}`,
      timestamp: deliveredAt,
      title: 'Entregue e baixada',
      actor: order.delivery_info?.delivered_by_name,
      details: receiver,
      tone: 'emerald'
    });
  }

  return events.sort((a, b) => {
    const ta = new Date(a.timestamp || 0).getTime();
    const tb = new Date(b.timestamp || 0).getTime();
    return ta - tb;
  });
}

import { ServiceOrder } from '@/types';
import { formatDateTime, getPaymentStatusBadge, getStatusBadgeConfig } from '@/lib/utils';

export function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '').replace(/\r?\n/g, ' ');
  const trimmedStart = raw.trimStart();
  const neutralized = /^[=+\-@\t\r]/.test(trimmedStart) ? `'${raw}` : raw;
  if (neutralized.includes(';') || neutralized.includes('"') || neutralized.includes(',')) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

function formatDecimalPtBr(value: number): string {
  return (Number(value) || 0).toFixed(2).replace('.', ',');
}

/**
 * Generates a UTF-8 BOM CSV (semicolon-delimited for pt-BR Excel) from filtered service orders.
 */
export function buildReportsCsv(orders: ServiceOrder[]): string {
  const headers = [
    'Nº OS',
    'Data Abertura',
    'Cliente',
    'Telefone',
    'Itens',
    'Status Operacional',
    'Status Financeiro',
    'Valor Total',
    'Valor Pago',
    'Saldo Pendente',
    'Observações'
  ];

  const rows = orders.map(order => {
    const opStatus = getStatusBadgeConfig(order.status).label;
    const finStatus = getPaymentStatusBadge(order.financial_status).label;
    const total = Number(order.total_amount) || 0;
    const paid = Number(order.paid_amount) || 0;
    const remaining = Math.max(0, total - paid);
    const itemsSummary = (order.items || [])
      .map(it => `${it.model?.name || 'Item'}${it.internal_identifier ? ` (${it.internal_identifier})` : ''}`)
      .join(' | ');

    return [
      order.order_number,
      formatDateTime(order.opened_at || order.created_at),
      order.customer?.name || 'Cliente',
      order.customer?.phone || '',
      itemsSummary || `${order.items?.length || 0} item(ns)`,
      opStatus,
      finStatus,
      formatDecimalPtBr(total),
      formatDecimalPtBr(paid),
      formatDecimalPtBr(remaining),
      order.notes?.trim() || ''
    ]
      .map(escapeCsvCell)
      .join(';');
  });

  return '\uFEFF' + [headers.map(escapeCsvCell).join(';'), ...rows].join('\r\n');
}

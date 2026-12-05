import { ServiceOrder } from '@/types';

export const GLOBAL_SEARCH_SYNC_EVENT = 'agilos_entradas_search_sync';

export interface GlobalSearchSyncDetail {
  query: string;
  source: 'header' | 'entradas';
}

export function normalizeSearchText(value?: string | null): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function matchesServiceOrderSearch(order: ServiceOrder, rawQuery: string): boolean {
  const query = normalizeSearchText(rawQuery);
  if (!query) return true;

  const orderNum = normalizeSearchText(order.order_number);
  const custName = normalizeSearchText(order.customer?.name);
  const custPhone = normalizeSearchText(order.customer?.phone);
  const custDoc = normalizeSearchText(order.customer?.document);
  const orderNotes = normalizeSearchText(order.notes);
  const delivNotes = normalizeSearchText(order.delivery_info?.notes);
  const nfceNum = normalizeSearchText(order.delivery_info?.nfce_number);
  const hasMatchingItem = Boolean(
    order.items?.some(it =>
      normalizeSearchText(it.internal_identifier).includes(query) ||
      normalizeSearchText(it.model?.name).includes(query)
    )
  );

  return (
    orderNum.includes(query) ||
    custName.includes(query) ||
    custPhone.includes(query) ||
    custDoc.includes(query) ||
    orderNotes.includes(query) ||
    delivNotes.includes(query) ||
    nfceNum.includes(query) ||
    hasMatchingItem
  );
}

export function dispatchGlobalSearchSync(query: string, source: 'header' | 'entradas'): void {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<GlobalSearchSyncDetail>(GLOBAL_SEARCH_SYNC_EVENT, {
      detail: { query, source }
    })
  );
}

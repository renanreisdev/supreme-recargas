import { Service, ServiceOrder, ServiceOrderItemService, WorkflowState } from '@/types';
import { getStatusBadgeConfig } from '@/lib/utils';

export type DeliveryServiceBillingKind = 'CHARGED' | 'COURTESY' | 'VERDICT_WAIVED' | 'CANCELLED';

export interface DeliveryServiceLineView {
  id: string;
  serviceId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  grossAmount: number;
  finalAmount: number;
  kind: DeliveryServiceBillingKind;
  waivedByVerdict?: string;
  allowCourtesyToggle: boolean;
  allowCustomPriceEdit: boolean;
}

export interface DeliveryItemView {
  id: string;
  modelName: string;
  identifier: string;
  statusCode: string;
  stageLabel: string;
  stageColor: string;
  verdict?: string;
  services: DeliveryServiceLineView[];
  itemChargedTotal: number;
}

export interface DeliveryOrderBreakdown {
  items: DeliveryItemView[];
  chargedCount: number;
  courtesyCount: number;
  verdictWaivedCount: number;
  cancelledCount: number;
  chargedSubtotal: number;
  waivedTotal: number;
}

export function extractShortVerdictLabel(verdict?: string | null): string {
  const clean = (verdict || '').trim();
  if (!clean) return 'PARECER';
  const beforeSlash = clean.split('/')[0]?.trim() || clean;
  if (beforeSlash.length <= 16) return beforeSlash.toUpperCase();
  return `${beforeSlash.slice(0, 14).trim().toUpperCase()}…`;
}

export function buildDeliveryOrderBreakdown(
  order: ServiceOrder,
  catalogServices: Service[],
  workflowStates: WorkflowState[]
): DeliveryOrderBreakdown {
  const catalogById = new Map<string, Service>();
  for (const s of catalogServices) {
    catalogById.set(s.id, s);
  }

  const statesByCode = new Map<string, WorkflowState>();
  for (const st of workflowStates) {
    if (st.code) statesByCode.set(st.code.trim().toUpperCase(), st);
  }

  let chargedCount = 0;
  let courtesyCount = 0;
  let verdictWaivedCount = 0;
  let cancelledCount = 0;
  let chargedSubtotal = 0;
  let waivedTotal = 0;

  const items: DeliveryItemView[] = (order.items || []).map(item => {
    const statusCode = (item.status || '').trim().toUpperCase();
    const matchedState = statusCode ? statesByCode.get(statusCode) : undefined;
    const badgeFallback = getStatusBadgeConfig(item.status || 'RECEBIDO');
    const stageLabel = matchedState?.name || badgeFallback.label;
    const stageColor = matchedState?.color || 'slate';

    const verdict = item.result_code?.trim() || item.result_description?.trim() || undefined;
    const rawServices: ServiceOrderItemService[] = Array.isArray(item.services) ? item.services : [];

    let itemChargedTotal = 0;

    const services: DeliveryServiceLineView[] = rawServices.map(srv => {
      const qty = Math.max(1, Number(srv.quantity) || 1);
      const unit = Math.max(0, Number(srv.unit_price) || 0);
      const grossAmount = Math.max(0, unit * qty);
      const waivedByVerdict =
        typeof srv.field_data?.waived_by_verdict === 'string' && srv.field_data.waived_by_verdict.trim()
          ? srv.field_data.waived_by_verdict.trim()
          : undefined;
      const isCancelled = srv.status === 'CANCELADO';
      const isCourtesyFlag = Boolean(srv.is_courtesy || srv.field_data?.is_courtesy);
      const catalogDef = catalogById.get(srv.service_id);

      let kind: DeliveryServiceBillingKind = 'CHARGED';
      let finalAmount = Math.max(0, Number(srv.total_amount) || 0);

      if (isCancelled) {
        kind = 'CANCELLED';
        finalAmount = 0;
        cancelledCount += 1;
      } else if (waivedByVerdict) {
        kind = 'VERDICT_WAIVED';
        finalAmount = 0;
        verdictWaivedCount += 1;
        waivedTotal += grossAmount;
      } else if (isCourtesyFlag) {
        kind = 'COURTESY';
        finalAmount = 0;
        courtesyCount += 1;
        waivedTotal += grossAmount;
      } else {
        kind = 'CHARGED';
        chargedCount += 1;
        chargedSubtotal += finalAmount;
        itemChargedTotal += finalAmount;
      }

      const isCustomPriceService = Boolean(catalogDef?.allow_custom_price);
      const allowCustomPriceEdit =
        !isCancelled &&
        !waivedByVerdict &&
        !isCourtesyFlag &&
        isCustomPriceService;

      const allowCourtesyToggle =
        !isCancelled &&
        !waivedByVerdict &&
        !isCustomPriceService &&
        (Boolean(catalogDef?.allow_courtesy) || isCourtesyFlag);

      return {
        id: srv.id,
        serviceId: srv.service_id,
        name: srv.service_name || catalogDef?.name || 'Serviço',
        quantity: qty,
        unitPrice: unit,
        grossAmount,
        finalAmount,
        kind,
        waivedByVerdict,
        allowCourtesyToggle,
        allowCustomPriceEdit
      };
    });

    if (services.length === 0) {
      const fallbackItemTotal = Math.max(0, Number(item.total_amount) || 0);
      itemChargedTotal = fallbackItemTotal;
      chargedSubtotal += fallbackItemTotal;
      if (fallbackItemTotal > 0) {
        chargedCount += 1;
      }
    }

    return {
      id: item.id,
      modelName: item.model?.name || item.internal_identifier || 'Equipamento / Item',
      identifier: item.model?.name && item.internal_identifier ? item.internal_identifier : '',
      statusCode,
      stageLabel,
      stageColor,
      verdict,
      services,
      itemChargedTotal
    };
  });

  return {
    items,
    chargedCount,
    courtesyCount,
    verdictWaivedCount,
    cancelledCount,
    chargedSubtotal,
    waivedTotal
  };
}

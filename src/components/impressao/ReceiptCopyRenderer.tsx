'use client';

import React, { useState } from 'react';
import { GripVertical } from 'lucide-react';
import {
  Company,
  CompanySettings,
  Payment,
  ReceiptCopyConfig,
  ReceiptElementId,
  ReceiptLayoutElement,
  ReceiptLayoutRow,
  ReceiptSectionAlign,
  ReceiptStyleConfig,
  ServiceOrder
} from '@/types';
import {
  DEFAULT_RECEIPT_STYLE_CONFIG,
  RECEIPT_ELEMENT_META,
  getReceiptFontCss,
  resolveReceiptLayoutRows,
  resolveRowColumnWidths
} from '@/lib/receipt-layout';
import { formatCurrency, formatDateTime } from '@/lib/utils';

export function buildDemoReceiptOrder(companyId: string): ServiceOrder {
  const nowIso = new Date().toISOString();
  return {
    id: 'demo-order',
    tenant_id: companyId,
    order_number: '2026-000142',
    order_sequence: 142,
    order_year: 2026,
    customer_id: 'demo-cust',
    customer: {
      id: 'demo-cust',
      tenant_id: companyId,
      internal_code: 1,
      name: 'João da Silva (Empresa ABC)',
      document: '123.456.789-00',
      phone: '(11) 98765-4321',
      whatsapp: '(11) 98765-4321',
      created_at: nowIso
    },
    opened_by: 'demo-user',
    opened_by_name: 'Carlos (Atendente)',
    assigned_technician_id: 'demo-tech',
    assigned_technician_name: 'Marcos Silva',
    status: 'ABERTA',
    financial_status: 'PAGO_PARCIAL',
    opened_at: nowIso,
    delivered_at: nowIso,
    created_at: nowIso,
    subtotal_amount: 70,
    discount_amount: 5,
    surcharge_amount: 10,
    total_amount: 75,
    paid_amount: 30,
    remaining_amount: 45,
    tracking_token: 'TRK-DEMO-2026',
    notes: 'Entregar na portaria após às 14h.',
    delivery_info: {
      id: 'demo-del',
      tenant_id: companyId,
      service_order_id: 'demo-order',
      delivered_by: 'demo-user',
      delivered_at: nowIso,
      delivered_by_name: 'Carlos (Atendente)',
      receiver_name: 'João da Silva',
      receiver_relation: 'Próprio Cliente',
      notes: 'Testado na bancada com página de impressão limpa.'
    },
    items: [
      {
        id: 'demo-item-1',
        tenant_id: companyId,
        service_order_id: 'demo-order',
        model_id: 'demo-model-1',
        item_index: 1,
        model: {
          id: 'demo-model-1',
          tenant_id: companyId,
          category_id: 'cat-1',
          brand_id: 'brand-1',
          name: 'HP 664 Colorido XL',
          description: 'Cartucho Jato de Tinta HP 664 Colorido Alto Rendimento',
          is_active: true,
          created_at: nowIso
        },
        internal_identifier: 'CT-0014',
        reported_issue: 'Falhando cor ciano',
        accessories: 'Clip protetor laranja',
        checklist: [
          { item: 'Circuito íntegro', checked: true },
          { item: 'Bocal limpo', checked: true }
        ],
        current_state_id: 'state-done',
        status: 'CONCLUIDO',
        subtotal_amount: 35,
        discount_amount: 0,
        total_amount: 35,
        received_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
        services: [
          {
            id: 'demo-srv-1',
            tenant_id: companyId,
            service_order_item_id: 'demo-item-1',
            service_id: 'srv-1',
            service_name: 'Recarga Colorida XL',
            unit_price: 35,
            discount_amount: 0,
            surcharge_amount: 0,
            quantity: 1,
            total_amount: 35,
            status: 'CONCLUIDO',
            created_at: nowIso
          }
        ]
      },
      {
        id: 'demo-item-2',
        tenant_id: companyId,
        service_order_id: 'demo-order',
        model_id: 'demo-model-2',
        item_index: 2,
        model: {
          id: 'demo-model-2',
          tenant_id: companyId,
          category_id: 'cat-1',
          brand_id: 'brand-1',
          name: 'HP 664 Preto XL',
          description: 'Cartucho Jato de Tinta HP 664 Preto Alto Rendimento',
          is_active: true,
          created_at: nowIso
        },
        internal_identifier: 'CT-0015',
        reported_issue: 'Seco há 2 meses',
        accessories: 'Sem acessórios',
        current_state_id: 'state-done',
        status: 'CONCLUIDO',
        subtotal_amount: 35,
        discount_amount: 0,
        total_amount: 35,
        received_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
        services: [
          {
            id: 'demo-srv-2',
            tenant_id: companyId,
            service_order_item_id: 'demo-item-2',
            service_id: 'srv-2',
            service_name: 'Recarga Preto + Desentupimento',
            unit_price: 35,
            discount_amount: 0,
            surcharge_amount: 0,
            quantity: 1,
            total_amount: 35,
            status: 'CONCLUIDO',
            created_at: nowIso
          }
        ]
      }
    ]
  };
}

function translatePaymentMethod(method?: string): string {
  switch (method) {
    case 'DINHEIRO':
      return 'Dinheiro';
    case 'PIX':
      return 'PIX';
    case 'CARTAO_CREDITO':
      return 'Cartão Crédito';
    case 'CARTAO_DEBITO':
      return 'Cartão Débito';
    case 'A_PRAZO':
      return 'A Prazo';
    case 'ISENTO':
      return 'Isento';
    default:
      return method || 'Outro';
  }
}

export type DropPlacement = 'above' | 'below' | 'left' | 'right';

export interface ReceiptCopyRendererProps {
  copyNumber: 1 | 2;
  cfg: ReceiptCopyConfig;
  mode: 'entry' | 'delivery';
  order: ServiceOrder;
  company: Company;
  settings: Partial<CompanySettings>;
  styleConfig?: ReceiptStyleConfig;
  qrCodeDataUrl?: string;
  payments?: Payment[];
  receiptHeader?: string;
  receiptFooter?: string;
  receiptDeliveryFooter?: string;
  interactiveReorder?: boolean;
  selectedElementId?: ReceiptElementId | null;
  onSelectElement?: (elementId: ReceiptElementId) => void;
  onDropElement?: (fromId: ReceiptElementId, targetRowId: string, placement: DropPlacement) => void;
  onResizeAdjacentElements?: (
    rowId: string,
    leftId: ReceiptElementId,
    rightId: ReceiptElementId,
    newLeftPct: number
  ) => void;
}

export function ReceiptCopyRenderer({
  copyNumber,
  cfg,
  mode,
  order,
  company,
  settings,
  styleConfig = DEFAULT_RECEIPT_STYLE_CONFIG,
  qrCodeDataUrl,
  payments = [],
  receiptHeader,
  receiptFooter,
  receiptDeliveryFooter,
  interactiveReorder = false,
  selectedElementId = null,
  onSelectElement,
  onDropElement,
  onResizeAdjacentElements
}: ReceiptCopyRendererProps) {
  const [draggingElId, setDraggingElId] = useState<ReceiptElementId | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    rowId: string;
    elementId: ReceiptElementId;
    placement: DropPlacement;
  } | null>(null);
  const [activeResize, setActiveResize] = useState<{
    rowId: string;
    dividerIdx: number;
    leftPct: number;
    rightPct: number;
  } | null>(null);

  const isDelivery = mode === 'delivery';
  const defaultTitle =
    copyNumber === 1
      ? isDelivery
        ? '1ª VIA - CLIENTE (ENTREGA)'
        : '1ª VIA - CLIENTE'
      : isDelivery
        ? '2ª VIA - EMPRESA / CONTROLE DE ENTREGA'
        : '2ª VIA - EMPRESA / OFICINA';
  const copyTitle = cfg.custom_title?.trim() ? cfg.custom_title.trim() : defaultTitle;
  const timestampValue = isDelivery ? order.delivered_at || order.opened_at : order.opened_at;

  const headerText = receiptHeader !== undefined ? receiptHeader : settings.receipt_header;
  const footerText = receiptFooter !== undefined ? receiptFooter : settings.receipt_footer;
  const deliveryFooterText =
    receiptDeliveryFooter !== undefined ? receiptDeliveryFooter : settings.receipt_delivery_footer;

  const effectivePayments: Payment[] =
    payments.length > 0
      ? payments
      : order.paid_amount > 0
        ? [
            {
              id: 'summary-payment',
              tenant_id: company.id,
              service_order_id: order.id,
              amount: order.paid_amount,
              payment_method: 'PIX',
              received_by: 'demo-user',
              received_by_name: order.opened_by_name || 'Caixa',
              paid_at: order.opened_at,
              created_at: order.opened_at
            }
          ]
        : [];

  const alignClass = (align: ReceiptSectionAlign) =>
    align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';

  const flexJustifyClass = (align: ReceiptSectionAlign) =>
    align === 'center' ? 'justify-center' : align === 'right' ? 'justify-end' : 'justify-between';

  const layoutRows: ReceiptLayoutRow[] = resolveReceiptLayoutRows(cfg);

  const renderKV = (label: string, value: string, align: ReceiptSectionAlign, compactInline: boolean) => {
    if (compactInline) {
      return (
        <span className="leading-snug break-words">
          <span className="opacity-80">{label}</span> <span>{value}</span>
        </span>
      );
    }
    return (
      <div className={`flex gap-1.5 w-full ${align === 'left' ? 'justify-between' : flexJustifyClass(align)}`}>
        <span className="shrink-0">{label}</span>
        <span className="truncate">{value}</span>
      </div>
    );
  };

  const renderElementContent = (
    el: ReceiptLayoutElement,
    isInlineRow: boolean
  ): React.ReactNode => {
    if (!el.enabled) return null;

    const meta = RECEIPT_ELEMENT_META[el.id];
    const align: ReceiptSectionAlign = el.align || meta.defaultAlign;
    const isBold = el.bold ?? meta.defaultBold ?? false;
    const isUpper = el.uppercase ?? meta.defaultUppercase ?? false;
    const basePx = el.font_size_px ?? styleConfig.font_size_px;
    const inlineStyle: React.CSSProperties = {
      fontSize: `${basePx}px`,
      fontWeight: isBold ? 700 : 400,
      textTransform: isUpper ? 'uppercase' : 'none',
      lineHeight: styleConfig.line_height
    };
    const aClass = alignClass(align);

    switch (el.id) {
      case 'company_name':
        return (
          <div className={`${aClass} leading-tight`} style={{ ...inlineStyle, fontSize: el.font_size_px ? `${el.font_size_px}px` : `${Math.round(styleConfig.font_size_px * 1.25)}px` }}>
            {company.trade_name}
          </div>
        );

      case 'header_slogan':
        if (!headerText && !interactiveReorder) return null;
        return (
          <p className={`italic text-gray-800 ${aClass}`} style={inlineStyle}>
            {headerText || '(Slogan / Mensagem de cabeçalho)'}
          </p>
        );

      case 'company_cnpj':
        if (!company.cnpj && !interactiveReorder) return null;
        return (
          <p className={aClass} style={inlineStyle}>
            CNPJ: {company.cnpj || '00.000.000/0001-00'}
          </p>
        );

      case 'company_contact':
        if (!company.phone && !company.whatsapp && !interactiveReorder) return null;
        return (
          <p className={aClass} style={inlineStyle}>
            {company.phone ? `Tel: ${company.phone}` : ''}
            {company.phone && company.whatsapp ? ' • ' : ''}
            {company.whatsapp ? `WhatsApp: ${company.whatsapp}` : ''}
          </p>
        );

      case 'company_address':
        if (!company.address && !interactiveReorder) return null;
        return (
          <p className={`text-gray-700 ${aClass}`} style={inlineStyle}>
            {company.address}
            {company.city ? ` - ${company.city}` : ''}
            {company.state ? `/${company.state}` : ''}
          </p>
        );

      case 'copy_badge':
        return (
          <div className={aClass} style={inlineStyle}>
            <span className="inline-block border border-black px-1.5 py-0.5 tracking-wider">
              {copyTitle}
            </span>
          </div>
        );

      case 'doc_type_title':
        return (
          <p className={aClass} style={inlineStyle}>
            {isDelivery ? 'COMPROVANTE DE ENTREGA / BAIXA' : 'COMPROVANTE DE ENTRADA DE OS'}
          </p>
        );

      case 'order_number':
        return (
          <div className={aClass} style={inlineStyle}>
            {renderKV(isInlineRow ? 'OS:' : 'ORDEM DE SERVIÇO:', order.order_number, align, isInlineRow)}
          </div>
        );

      case 'order_date':
        return (
          <div className={aClass} style={inlineStyle}>
            {renderKV(
              isInlineRow ? (isDelivery ? 'Ret.:' : 'Ent.:') : isDelivery ? 'Data de Retirada:' : 'Data de Entrada:',
              formatDateTime(timestampValue),
              align,
              isInlineRow
            )}
          </div>
        );

      case 'attendant':
        return (
          <div className={aClass} style={inlineStyle}>
            {renderKV(
              isInlineRow ? 'Atend.:' : isDelivery ? 'Atendente / Caixa:' : 'Atendente:',
              order.opened_by_name || 'Balcão',
              align,
              isInlineRow
            )}
          </div>
        );

      case 'technician':
        if (!order.assigned_technician_name && !interactiveReorder) return null;
        return (
          <div className={aClass} style={inlineStyle}>
            {renderKV(
              isInlineRow ? 'Téc.:' : 'Técnico Responsável:',
              order.assigned_technician_name || 'Não atribuído',
              align,
              isInlineRow
            )}
          </div>
        );

      case 'customer_name':
        return (
          <p className={`truncate ${aClass}`} style={inlineStyle}>
            CLIENTE: {order.customer?.name || 'Consumidor'}
          </p>
        );

      case 'customer_phone':
        if (!order.customer?.phone && !order.customer?.whatsapp && !interactiveReorder) return null;
        return (
          <p className={aClass} style={inlineStyle}>
            Fone: {order.customer?.phone || order.customer?.whatsapp || '(11) 99999-9999'}
          </p>
        );

      case 'customer_document':
        if (!order.customer?.document && !interactiveReorder) return null;
        return (
          <p className={aClass} style={inlineStyle}>
            Doc: {order.customer?.document || '000.000.000-00'}
          </p>
        );

      case 'receiver_info':
        if (!(isDelivery && order.delivery_info?.receiver_name)) {
          if (!interactiveReorder || !isDelivery) return null;
        }
        return (
          <p className={`text-gray-800 ${aClass}`} style={inlineStyle}>
            Recebedor: <strong>{order.delivery_info?.receiver_name || 'Próprio Cliente'}</strong>
            {order.delivery_info?.receiver_relation ? ` (${order.delivery_info.receiver_relation})` : ''}
          </p>
        );

      case 'items_list':
        return (
          <div className={`space-y-1.5 ${aClass}`} style={inlineStyle}>
            <p className="font-bold uppercase">ITENS / EQUIPAMENTOS ({order.items?.length || 0}):</p>
            {order.items?.map((it, idx) => {
              const itemName =
                settings.item_description_display_mode === 'FULL'
                  ? it.model?.description || it.model?.name || 'Item'
                  : it.model?.name || 'Item';

              return (
                <div key={it.id || idx} className="space-y-0.5">
                  <div className={`flex font-bold gap-2 ${align === 'left' ? 'justify-between' : flexJustifyClass(align)}`}>
                    <span>
                      #{idx + 1} {itemName}
                    </span>
                    {cfg.show_prices && <span className="shrink-0">{formatCurrency(it.total_amount)}</span>}
                  </div>
                  {cfg.show_item_serial && it.internal_identifier && (
                    <div
                      className={`flex gap-2 text-gray-700 ${align === 'left' ? 'justify-between' : flexJustifyClass(align)}`}
                      style={{ fontSize: '0.88em' }}
                    >
                      <span>Identificador / Serial:</span>
                      <span className="font-bold">{it.internal_identifier}</span>
                    </div>
                  )}
                  {cfg.show_item_services && it.services && it.services.length > 0 && (
                    <div className={align === 'left' ? 'pl-2 text-gray-800' : 'text-gray-800'} style={{ fontSize: '0.88em' }}>
                      {it.services.map((s, sIdx) => {
                        const isCancelled = s.status === 'CANCELADO';
                        const isCourtesy = !isCancelled && Boolean(s.is_courtesy || s.field_data?.is_courtesy);
                        return (
                          <div
                            key={s.id || sIdx}
                            className={`flex gap-2 ${align === 'left' ? 'justify-between' : flexJustifyClass(align)} ${isCancelled ? 'line-through opacity-60' : ''}`}
                          >
                            <span>
                              • {s.service_name}
                              {isCancelled ? ' (CANCELADO)' : isCourtesy ? ' (CORTESIA)' : ''}
                            </span>
                            {cfg.show_prices && (
                              <span className="shrink-0">
                                {isCancelled ? 'R$ 0,00' : isCourtesy ? 'CORTESIA (R$ 0,00)' : formatCurrency(s.total_amount)}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {cfg.show_reported_issue && it.reported_issue && (
                    <p className="text-gray-700 italic" style={{ fontSize: '0.86em' }}>
                      Defeito: {it.reported_issue}
                    </p>
                  )}
                  {cfg.show_checklist && it.checklist && (() => {
                    if (Array.isArray(it.checklist) && it.checklist.length > 0) {
                      return (
                        <p className="text-gray-700" style={{ fontSize: '0.82em' }}>
                          Checklist: {it.checklist.map((c) => `[${c.checked ? 'X' : ' '}] ${c.item}`).join('  ')}
                        </p>
                      );
                    }
                    if (!Array.isArray(it.checklist) && Object.keys(it.checklist).length > 0) {
                      return (
                        <p className="text-gray-700" style={{ fontSize: '0.82em' }}>
                          Checklist:{' '}
                          {Object.entries(it.checklist)
                            .map(([k, v]) => `[${v ? 'X' : ' '}] ${k}`)
                            .join('  ')}
                        </p>
                      );
                    }
                    return null;
                  })()}
                  {cfg.show_accessories && it.accessories && (
                    <p className="text-gray-700" style={{ fontSize: '0.82em' }}>
                      Acessórios: {it.accessories}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        );

      case 'order_notes':
        if (!order.notes && !(isDelivery && order.delivery_info?.notes)) {
          if (!interactiveReorder) return null;
        }
        return (
          <div className={`text-gray-800 space-y-0.5 ${aClass}`} style={inlineStyle}>
            {order.notes ? (
              <p>
                <strong>Obs. OS:</strong> {order.notes}
              </p>
            ) : (
              interactiveReorder && (
                <p className="opacity-50 italic">
                  <strong>Obs. OS:</strong> (Observações da comanda aparecerão aqui)
                </p>
              )
            )}
            {isDelivery && order.delivery_info?.notes && (
              <p>
                <strong>Obs. Entrega:</strong> {order.delivery_info.notes}
              </p>
            )}
          </div>
        );

      case 'subtotal':
        return (
          <div className={aClass} style={inlineStyle}>
            {renderKV('Subtotal:', formatCurrency(order.subtotal_amount), align, isInlineRow)}
          </div>
        );

      case 'discount':
        if (order.discount_amount <= 0 && !interactiveReorder) return null;
        return (
          <div className={aClass} style={inlineStyle}>
            {renderKV('Desconto:', `- ${formatCurrency(order.discount_amount)}`, align, isInlineRow)}
          </div>
        );

      case 'surcharge':
        if ((order.surcharge_amount || 0) <= 0 && !interactiveReorder) return null;
        return (
          <div className={aClass} style={inlineStyle}>
            {renderKV(
              isInlineRow ? 'Taxa:' : 'Acréscimo / Taxa Extra:',
              `+ ${formatCurrency(order.surcharge_amount || 0)}`,
              align,
              isInlineRow
            )}
          </div>
        );

      case 'total_amount':
        return (
          <div
            className={aClass}
            style={{
              ...inlineStyle,
              fontSize: el.font_size_px ? `${el.font_size_px}px` : `${Math.round(styleConfig.font_size_px * 1.15)}px`
            }}
          >
            {renderKV(
              isDelivery ? 'TOTAL QUITADO:' : 'VALOR TOTAL:',
              formatCurrency(order.total_amount),
              align,
              isInlineRow
            )}
          </div>
        );

      case 'payment_details':
        return (
          <div className={`space-y-0.5 ${aClass}`} style={inlineStyle}>
            {effectivePayments.length > 0 && (
              <div className="space-y-0.5">
                {effectivePayments.map((p, idx) => (
                  <div key={p.id || idx}>
                    {renderKV(
                      `Pago (${translatePaymentMethod(p.payment_method)}):`,
                      formatCurrency(p.amount),
                      align,
                      isInlineRow
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="font-bold">
              {renderKV(
                order.remaining_amount > 0 ? 'SALDO A PAGAR:' : 'SITUAÇÃO:',
                order.remaining_amount > 0 ? formatCurrency(order.remaining_amount) : 'TOTALMENTE PAGO',
                align,
                isInlineRow
              )}
            </div>
          </div>
        );

      case 'qr_code':
        return (
          <div className={`space-y-1 ${aClass}`} style={inlineStyle}>
            <p className="font-bold uppercase" style={{ fontSize: '0.86em' }}>
              CONSULTE O STATUS PELO CELULAR:
            </p>
            {qrCodeDataUrl ? (
              <img
                src={qrCodeDataUrl}
                alt="QR Code Rastreio OS"
                className={`w-20 h-20 border border-black p-0.5 ${
                  align === 'left' ? 'mr-auto' : align === 'right' ? 'ml-auto' : 'mx-auto'
                }`}
              />
            ) : (
              <div
                className={`w-20 h-20 bg-gray-100 border border-black flex items-center justify-center ${
                  align === 'left' ? 'mr-auto' : align === 'right' ? 'ml-auto' : 'mx-auto'
                }`}
                style={{ fontSize: '0.75em' }}
              >
                QR Code
              </div>
            )}
            <p className="font-mono" style={{ fontSize: '0.78em' }}>
              Token: {order.tracking_token}
            </p>
          </div>
        );

      case 'footer_terms':
        return (
          <div className={`text-gray-700 ${aClass}`} style={inlineStyle}>
            {isDelivery
              ? deliveryFooterText || 'Declaro que retirei o equipamento testado, conferido e em perfeitas condições de funcionamento.'
              : footerText ||
                'Garantia legal de 90 dias conforme Art. 26 do CDC. Equipamentos não retirados em 90 dias serão considerados abandonados.'}
          </div>
        );

      case 'customer_signature':
        return (
          <div className={`pt-2 space-y-1 ${aClass}`} style={inlineStyle}>
            <div
              className={`w-4/5 border-b border-black ${
                align === 'left' ? 'mr-auto' : align === 'right' ? 'ml-auto' : 'mx-auto'
              }`}
            />
            <p>{isDelivery ? 'Assinatura do Recebedor' : 'Assinatura do Cliente'}</p>
          </div>
        );

      case 'attendant_signature':
        return (
          <div className={`pt-2 space-y-1 ${aClass}`} style={inlineStyle}>
            <div
              className={`w-4/5 border-b border-black ${
                align === 'left' ? 'mr-auto' : align === 'right' ? 'ml-auto' : 'mx-auto'
              }`}
            />
            <p>Assinatura do Atendente</p>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div
      className="text-black"
      style={{
        fontFamily: getReceiptFontCss(styleConfig.font_family),
        fontSize: `${styleConfig.font_size_px}px`,
        lineHeight: styleConfig.line_height
      }}
    >
      {layoutRows.map((row) => {
        const visibleElements = row.elements.filter((el) => {
          if (!el.enabled) return false;
          return renderElementContent(el, row.elements.length > 1) !== null;
        });

        if (visibleElements.length === 0) return null;
        const isMulti = visibleElements.length > 1;
        const colWidths = resolveRowColumnWidths(visibleElements);

        return (
          <div
            key={row.id}
            style={
              isMulti
                ? {
                    display: 'grid',
                    gridTemplateColumns: colWidths.map((w) => `${w}fr`).join(' '),
                    gap: '6px',
                    alignItems: 'start',
                    position: 'relative'
                  }
                : { position: 'relative' }
            }
            className={`w-full ${
              row.divider_bottom ? 'border-b border-dashed border-black pb-1.5 mb-1.5' : 'py-[1px]'
            }`}
          >
            {/* Interactive Column Divider Drag Handles between side-by-side elements */}
            {interactiveReorder &&
              isMulti &&
              onResizeAdjacentElements &&
              visibleElements.slice(0, -1).map((leftEl, dIdx) => {
                const rightEl = visibleElements[dIdx + 1];
                const leftPct = colWidths[dIdx];
                const rightPct = colWidths[dIdx + 1];
                const cumulativePct = colWidths.slice(0, dIdx + 1).reduce((a, b) => a + b, 0);
                const isResizingHere =
                  activeResize?.rowId === row.id && activeResize?.dividerIdx === dIdx;

                return (
                  <div
                    key={`resize-${row.id}-${dIdx}`}
                    role="separator"
                    aria-orientation="vertical"
                    title="Arraste para ajustar a largura (%) entre os campos"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const rowEl = e.currentTarget.parentElement;
                      const rowWidth = rowEl?.getBoundingClientRect().width || 280;
                      const startX = e.clientX;
                      const startLeft = leftPct;
                      const pairTotal = leftPct + rightPct;
                      setActiveResize({
                        rowId: row.id,
                        dividerIdx: dIdx,
                        leftPct: startLeft,
                        rightPct
                      });

                      const onMove = (ev: PointerEvent) => {
                        const deltaPct = ((ev.clientX - startX) / Math.max(120, rowWidth)) * 100;
                        const clampedLeft = Math.min(
                          pairTotal - 15,
                          Math.max(15, Math.round(startLeft + deltaPct))
                        );
                        setActiveResize({
                          rowId: row.id,
                          dividerIdx: dIdx,
                          leftPct: clampedLeft,
                          rightPct: pairTotal - clampedLeft
                        });
                        onResizeAdjacentElements(row.id, leftEl.id, rightEl.id, clampedLeft);
                      };

                      const onUp = () => {
                        setActiveResize(null);
                        window.removeEventListener('pointermove', onMove);
                        window.removeEventListener('pointerup', onUp);
                      };

                      window.addEventListener('pointermove', onMove);
                      window.addEventListener('pointerup', onUp);
                    }}
                    style={{ left: `calc(${cumulativePct}% - 5px)` }}
                    className={`group/resizer absolute top-0 bottom-0 w-[10px] z-30 cursor-col-resize flex items-center justify-center touch-none ${
                      isResizingHere ? 'opacity-100' : 'opacity-65 hover:opacity-100'
                    }`}
                  >
                    <div
                      className={`w-[2px] h-full rounded-full transition-colors ${
                        isResizingHere
                          ? 'bg-emerald-600 shadow-xs'
                          : 'bg-indigo-400/70 group-hover/resizer:bg-indigo-600'
                      }`}
                    />
                    {isResizingHere && (
                      <div className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-sans font-bold whitespace-nowrap shadow-md">
                        {activeResize.leftPct}% | {activeResize.rightPct}%
                      </div>
                    )}
                  </div>
                );
              })}

            {visibleElements.map((el) => {
              const content = renderElementContent(el, isMulti);
              if (!content) return null;

              const cellStyle: React.CSSProperties = { minWidth: 0 };

              if (!interactiveReorder) {
                return (
                  <div key={el.id} style={cellStyle}>
                    {content}
                  </div>
                );
              }

              const meta = RECEIPT_ELEMENT_META[el.id];
              const isDragging = draggingElId === el.id;
              const isSelected = selectedElementId === el.id;
              const isTarget = dropTarget?.elementId === el.id;
              const canDropSideBySide = row.elements.length < 3 || row.elements.some((x) => x.id === draggingElId);

              const computePlacement = (e: React.DragEvent<HTMLDivElement>): DropPlacement => {
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
                const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
                if (canDropSideBySide) {
                  if (relX < 0.24) return 'left';
                  if (relX > 0.76) return 'right';
                }
                return relY < 0.5 ? 'above' : 'below';
              };

              return (
                <div
                  key={el.id}
                  style={cellStyle}
                  draggable={!activeResize}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectElement?.(el.id);
                  }}
                  onDragStart={(e) => {
                    setDraggingElId(el.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', el.id);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    const placement = computePlacement(e);
                    if (
                      dropTarget?.elementId !== el.id ||
                      dropTarget?.rowId !== row.id ||
                      dropTarget?.placement !== placement
                    ) {
                      setDropTarget({ rowId: row.id, elementId: el.id, placement });
                    }
                  }}
                  onDragLeave={() => {
                    if (dropTarget?.elementId === el.id) setDropTarget(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const fromId = (e.dataTransfer.getData('text/plain') as ReceiptElementId) || draggingElId;
                    const placement = computePlacement(e);
                    setDropTarget(null);
                    setDraggingElId(null);
                    if (fromId && fromId !== el.id) {
                      onDropElement?.(fromId, row.id, placement);
                    }
                  }}
                  onDragEnd={() => {
                    setDraggingElId(null);
                    setDropTarget(null);
                  }}
                  title={`Arraste "${meta.shortLabel}" para cima/baixo ou laterais (lado a lado) • Clique para editar fonte`}
                  className={`group relative rounded transition-all cursor-grab active:cursor-grabbing ${
                    isDragging
                      ? 'opacity-35 scale-[0.97] bg-slate-100'
                      : isSelected
                        ? 'ring-1 ring-indigo-600 bg-indigo-50/40'
                        : 'hover:ring-1 hover:ring-dashed hover:ring-indigo-400 hover:bg-indigo-50/20'
                  }`}
                >
                  {/* Visual 4-side drop indicators */}
                  {isTarget && dropTarget.placement === 'above' && (
                    <div className="pointer-events-none absolute -top-0.5 inset-x-0 h-[2px] bg-indigo-600 z-20" />
                  )}
                  {isTarget && dropTarget.placement === 'below' && (
                    <div className="pointer-events-none absolute -bottom-0.5 inset-x-0 h-[2px] bg-indigo-600 z-20" />
                  )}
                  {isTarget && dropTarget.placement === 'left' && (
                    <div className="pointer-events-none absolute inset-y-0 -left-0.5 w-[3px] bg-emerald-600 z-20" />
                  )}
                  {isTarget && dropTarget.placement === 'right' && (
                    <div className="pointer-events-none absolute inset-y-0 -right-0.5 w-[3px] bg-emerald-600 z-20" />
                  )}

                  <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute -top-2.5 right-0.5 z-10 inline-flex items-center gap-0.5 rounded bg-indigo-600 text-white px-1 py-[1px] text-[8px] font-sans font-bold shadow-sm whitespace-nowrap">
                    <GripVertical className="w-2.5 h-2.5" />
                    <span>{meta.shortLabel}</span>
                    {el.font_size_px && <span className="opacity-85">({el.font_size_px}px)</span>}
                  </div>
                  {content}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

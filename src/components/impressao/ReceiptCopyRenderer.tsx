'use client';

import React, { useState } from 'react';
import { GripVertical } from 'lucide-react';
import {
  Company,
  CompanySettings,
  Payment,
  ReceiptCopyConfig,
  ReceiptSectionId,
  ReceiptStyleConfig,
  ServiceOrder
} from '@/types';
import {
  DEFAULT_RECEIPT_STYLE_CONFIG,
  getReceiptFontCss,
  normalizeReceiptSectionOrder,
  resolveReceiptSectionAlign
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
  selectedSectionId?: ReceiptSectionId | null;
  onSelectSection?: (sectionId: ReceiptSectionId) => void;
  onReorderSection?: (fromId: ReceiptSectionId, toId: ReceiptSectionId) => void;
}

const SECTION_LABELS: Record<ReceiptSectionId, string> = {
  company_header: 'Cabeçalho',
  copy_badge: 'Via & Nº OS',
  order_meta: 'Dados da OS',
  customer: 'Cliente',
  items: 'Itens & Serviços',
  notes: 'Observações',
  financial: 'Financeiro',
  qr_code: 'QR Code',
  footer_terms: 'Rodapé Legal',
  signatures: 'Assinaturas'
};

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
  selectedSectionId = null,
  onSelectSection,
  onReorderSection
}: ReceiptCopyRendererProps) {
  const [draggingId, setDraggingId] = useState<ReceiptSectionId | null>(null);
  const [dragOverId, setDragOverId] = useState<ReceiptSectionId | null>(null);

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

  const orderedSections = normalizeReceiptSectionOrder(cfg.section_order);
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

  const alignClass = (align: 'left' | 'center' | 'right') =>
    align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';

  const flexJustifyClass = (align: 'left' | 'center' | 'right') =>
    align === 'center' ? 'justify-center' : align === 'right' ? 'justify-end' : 'justify-between';

  const renderSectionContent = (sectionId: ReceiptSectionId): React.ReactNode => {
    const align = resolveReceiptSectionAlign(cfg, sectionId);
    const aClass = alignClass(align);

    switch (sectionId) {
      case 'company_header':
        return (
          <div className={`pb-2 border-b border-dashed border-black space-y-0.5 ${aClass}`}>
            <h2 className="font-bold uppercase tracking-tight" style={{ fontSize: '1.25em', lineHeight: 1.2 }}>
              {company.trade_name}
            </h2>
            {cfg.show_header_slogan && headerText && (
              <p className="italic text-gray-800" style={{ fontSize: '0.82em' }}>
                {headerText}
              </p>
            )}
            {cfg.show_company_cnpj && company.cnpj && (
              <p style={{ fontSize: '0.82em' }}>CNPJ: {company.cnpj}</p>
            )}
            {cfg.show_company_contact && (company.phone || company.whatsapp) && (
              <p style={{ fontSize: '0.82em' }}>
                {company.phone && `Tel: ${company.phone}`}
                {company.phone && company.whatsapp ? ' • ' : ''}
                {company.whatsapp && `WhatsApp: ${company.whatsapp}`}
              </p>
            )}
            {cfg.show_company_address && company.address && (
              <p className="text-gray-700" style={{ fontSize: '0.78em' }}>
                {company.address}
                {company.city ? ` - ${company.city}` : ''}
                {company.state ? `/${company.state}` : ''}
              </p>
            )}
          </div>
        );

      case 'copy_badge':
        return (
          <div className={`py-1.5 border-b border-dashed border-black space-y-1 ${aClass}`}>
            <span
              className="inline-block font-bold uppercase tracking-widest border border-black px-1.5 py-0.5"
              style={{ fontSize: '0.76em' }}
            >
              {copyTitle}
            </span>
            <p className="font-bold uppercase" style={{ fontSize: '0.9em' }}>
              {isDelivery ? 'COMPROVANTE DE ENTREGA / BAIXA' : 'COMPROVANTE DE ENTRADA DE OS'}
            </p>
          </div>
        );

      case 'order_meta':
        return (
          <div className={`py-2 border-b border-dashed border-black space-y-0.5 ${aClass}`} style={{ fontSize: '0.92em' }}>
            <div className={`flex font-bold gap-2 ${align === 'left' ? 'justify-between' : flexJustifyClass(align)}`} style={{ fontSize: '1.12em' }}>
              <span>ORDEM DE SERVIÇO:</span>
              <span>{order.order_number}</span>
            </div>
            <div className={`flex gap-2 ${align === 'left' ? 'justify-between' : flexJustifyClass(align)}`}>
              <span>{isDelivery ? 'Data de Retirada:' : 'Data de Entrada:'}</span>
              <span>{formatDateTime(timestampValue)}</span>
            </div>
            {cfg.show_attendant && (
              <div className={`flex gap-2 ${align === 'left' ? 'justify-between' : flexJustifyClass(align)}`}>
                <span>{isDelivery ? 'Atendente / Caixa:' : 'Atendente:'}</span>
                <span>{order.opened_by_name || 'Balcão'}</span>
              </div>
            )}
            {cfg.show_technician && order.assigned_technician_name && (
              <div className={`flex gap-2 ${align === 'left' ? 'justify-between' : flexJustifyClass(align)}`}>
                <span>Técnico Responsável:</span>
                <span className="font-bold">{order.assigned_technician_name}</span>
              </div>
            )}
          </div>
        );

      case 'customer':
        return (
          <div className={`py-2 border-b border-dashed border-black space-y-0.5 ${aClass}`} style={{ fontSize: '0.92em' }}>
            <p className="font-bold uppercase truncate">CLIENTE: {order.customer?.name || 'Consumidor'}</p>
            {cfg.show_customer_phone && (order.customer?.phone || order.customer?.whatsapp) && (
              <p>Fone: {order.customer.phone || order.customer.whatsapp}</p>
            )}
            {cfg.show_customer_document && order.customer?.document && (
              <p>Doc: {order.customer.document}</p>
            )}
            {isDelivery && order.delivery_info?.receiver_name && (
              <p className="text-gray-800" style={{ fontSize: '0.9em' }}>
                Recebedor: <strong>{order.delivery_info.receiver_name}</strong>
                {order.delivery_info.receiver_relation ? ` (${order.delivery_info.receiver_relation})` : ''}
              </p>
            )}
          </div>
        );

      case 'items':
        if (!cfg.show_items) return null;
        return (
          <div className={`py-2 border-b border-dashed border-black space-y-2 ${aClass}`} style={{ fontSize: '0.92em' }}>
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
                          Checklist:{' '}
                          {it.checklist
                            .map((c) => `[${c.checked ? 'X' : ' '}] ${c.item}`)
                            .join('  ')}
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

      case 'notes':
        if (!cfg.show_notes) return null;
        if (!order.notes && !(isDelivery && order.delivery_info?.notes)) {
          if (!interactiveReorder) return null;
        }
        return (
          <div className={`py-1.5 border-b border-dashed border-black text-gray-800 space-y-0.5 ${aClass}`} style={{ fontSize: '0.86em' }}>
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

      case 'financial':
        if (!cfg.show_prices && !cfg.show_payment_details) return null;
        return (
          <div className={`py-2 border-b border-dashed border-black space-y-1 ${aClass}`} style={{ fontSize: '0.92em' }}>
            {cfg.show_prices && (
              <>
                <div className={`flex gap-2 ${align === 'left' ? 'justify-between' : flexJustifyClass(align)}`}>
                  <span>Subtotal:</span>
                  <span>{formatCurrency(order.subtotal_amount)}</span>
                </div>
                {order.discount_amount > 0 && (
                  <div className={`flex gap-2 ${align === 'left' ? 'justify-between' : flexJustifyClass(align)}`}>
                    <span>Desconto:</span>
                    <span>- {formatCurrency(order.discount_amount)}</span>
                  </div>
                )}
                {(order.surcharge_amount || 0) > 0 && (
                  <div className={`flex gap-2 ${align === 'left' ? 'justify-between' : flexJustifyClass(align)}`}>
                    <span>Acréscimo / Taxa Extra:</span>
                    <span>+ {formatCurrency(order.surcharge_amount || 0)}</span>
                  </div>
                )}
                <div
                  className={`flex font-bold pt-1 border-t border-dotted border-black gap-2 ${align === 'left' ? 'justify-between' : flexJustifyClass(align)}`}
                  style={{ fontSize: '1.12em' }}
                >
                  <span>{isDelivery ? 'TOTAL QUITADO:' : 'VALOR TOTAL:'}</span>
                  <span>{formatCurrency(order.total_amount)}</span>
                </div>
              </>
            )}

            {cfg.show_payment_details && (
              <div className="pt-1 space-y-0.5" style={{ fontSize: '0.9em' }}>
                {effectivePayments.length > 0 && (
                  <div className="space-y-0.5 pb-1">
                    {effectivePayments.map((p, idx) => (
                      <div key={p.id || idx} className={`flex gap-2 ${align === 'left' ? 'justify-between' : flexJustifyClass(align)}`}>
                        <span>Pago ({translatePaymentMethod(p.payment_method)}):</span>
                        <span>{formatCurrency(p.amount)}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className={`flex font-bold gap-2 ${align === 'left' ? 'justify-between' : flexJustifyClass(align)}`}>
                  <span>{order.remaining_amount > 0 ? 'SALDO A PAGAR:' : 'SITUAÇÃO:'}</span>
                  <span>{order.remaining_amount > 0 ? formatCurrency(order.remaining_amount) : 'TOTALMENTE PAGO'}</span>
                </div>
              </div>
            )}
          </div>
        );

      case 'qr_code':
        if (!cfg.show_qr_code) return null;
        return (
          <div className={`py-2 border-b border-dashed border-black space-y-1 ${aClass}`}>
            <p className="font-bold uppercase" style={{ fontSize: '0.82em' }}>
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
            <p className="font-mono" style={{ fontSize: '0.74em' }}>
              Token: {order.tracking_token}
            </p>
          </div>
        );

      case 'footer_terms':
        if (!cfg.show_footer_terms) return null;
        return (
          <div className={`text-gray-700 pt-1.5 ${aClass}`} style={{ fontSize: '0.76em', lineHeight: 1.3 }}>
            {isDelivery
              ? deliveryFooterText || 'Declaro que retirei o equipamento testado, conferido e em perfeitas condições de funcionamento.'
              : footerText ||
                'Garantia legal de 90 dias conforme Art. 26 do CDC. Equipamentos não retirados em 90 dias serão considerados abandonados.'}
          </div>
        );

      case 'signatures':
        if (!cfg.show_customer_signature && !cfg.show_attendant_signature) return null;
        return (
          <div className={`pt-3 space-y-3 ${aClass}`}>
            {cfg.show_customer_signature && (
              <div className="space-y-1">
                <div
                  className={`w-4/5 border-b border-black ${
                    align === 'left' ? 'mr-auto' : align === 'right' ? 'ml-auto' : 'mx-auto'
                  }`}
                />
                <p style={{ fontSize: '0.78em' }}>{isDelivery ? 'Assinatura do Recebedor' : 'Assinatura do Cliente'}</p>
              </div>
            )}
            {cfg.show_attendant_signature && (
              <div className="space-y-1">
                <div
                  className={`w-4/5 border-b border-black ${
                    align === 'left' ? 'mr-auto' : align === 'right' ? 'ml-auto' : 'mx-auto'
                  }`}
                />
                <p style={{ fontSize: '0.78em' }}>Assinatura do Atendente</p>
              </div>
            )}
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
      {orderedSections.map((sectionId) => {
        const content = renderSectionContent(sectionId);
        if (!content) return null;

        if (!interactiveReorder) {
          return <React.Fragment key={sectionId}>{content}</React.Fragment>;
        }

        const isDragging = draggingId === sectionId;
        const isDragOver = dragOverId === sectionId && draggingId !== sectionId;
        const isSelected = selectedSectionId === sectionId;

        return (
          <div
            key={sectionId}
            draggable
            onClick={(e) => {
              e.stopPropagation();
              onSelectSection?.(sectionId);
            }}
            onDragStart={(e) => {
              setDraggingId(sectionId);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', sectionId);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (dragOverId !== sectionId) setDragOverId(sectionId);
            }}
            onDragLeave={() => {
              if (dragOverId === sectionId) setDragOverId(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const fromId = (e.dataTransfer.getData('text/plain') as ReceiptSectionId) || draggingId;
              setDragOverId(null);
              setDraggingId(null);
              if (fromId && fromId !== sectionId) {
                onReorderSection?.(fromId, sectionId);
              }
            }}
            onDragEnd={() => {
              setDraggingId(null);
              setDragOverId(null);
            }}
            title={`Arraste para mover o bloco "${SECTION_LABELS[sectionId]}" ou clique para editar`}
            className={`group relative rounded transition-all cursor-grab active:cursor-grabbing ${
              isDragging
                ? 'opacity-40 scale-[0.98] bg-slate-100'
                : isDragOver
                  ? 'ring-2 ring-indigo-500 bg-indigo-50/70'
                  : isSelected
                    ? 'ring-1 ring-indigo-500 bg-indigo-50/30'
                    : 'hover:ring-1 hover:ring-dashed hover:ring-indigo-400 hover:bg-indigo-50/20'
            }`}
          >
            <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute -top-2.5 right-1 z-10 inline-flex items-center gap-0.5 rounded bg-indigo-600 text-white px-1.5 py-0.5 text-[9px] font-sans font-bold shadow-sm">
              <GripVertical className="w-2.5 h-2.5" />
              <span>{SECTION_LABELS[sectionId]}</span>
            </div>
            {content}
          </div>
        );
      })}
    </div>
  );
}

'use client';

import React, { useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  DollarSign,
  Eye,
  GripVertical,
  Phone,
  Scale,
  StickyNote,
  Tag,
  ThumbsDown,
  ThumbsUp,
  User,
  X
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn, formatCurrency } from '@/lib/utils';
import {
  KANBAN_CARD_ELEMENT_MAP,
  KanbanCardDensity,
  KanbanCardDropTarget,
  KanbanCardElementAlign,
  KanbanCardElementConfig,
  KanbanCardElementId,
  KanbanCardElementSize,
  KanbanCardLayoutConfig,
  formatElapsedCompact,
  getExpectedDeadlineState,
  getKanbanElementFlexStyle
} from '@/lib/kanban-card-layout';
import type {
  CompanySettings,
  ItemCategory,
  ItemQualityReview,
  ServiceOrderItem
} from '@/types';

export const KANBAN_CARD_ELEMENT_DND_MIME = 'application/x-agilos-card-element';

const ROW_STACK_GAP_CLASSES: Record<KanbanCardDensity, string> = {
  compact: 'space-y-1.5',
  normal: 'space-y-2.5',
  spacious: 'space-y-3.5'
};

export const KANBAN_CARD_PADDING_CLASSES: Record<KanbanCardDensity, string> = {
  compact: 'p-2.5',
  normal: 'p-3.5',
  spacious: 'p-4'
};

const TEXT_SIZE_CLASSES: Record<KanbanCardElementSize, string> = {
  sm: 'text-[11px] leading-tight',
  md: 'text-xs leading-snug',
  lg: 'text-sm leading-snug',
  xl: 'text-base leading-tight'
};

const MODEL_SIZE_CLASSES: Record<KanbanCardElementSize, string> = {
  sm: 'text-xs leading-tight',
  md: 'text-sm leading-snug',
  lg: 'text-base leading-snug',
  xl: 'text-lg leading-tight'
};

const BADGE_SIZE_CLASSES: Record<KanbanCardElementSize, string> = {
  sm: 'text-[10px] px-1.5 py-0.5',
  md: 'text-xs px-2 py-0.5',
  lg: 'text-sm px-2.5 py-1',
  xl: 'text-base px-3 py-1'
};

const CHIP_SIZE_CLASSES: Record<KanbanCardElementSize, string> = {
  sm: 'text-[9px] px-1.5 py-0.5',
  md: 'text-[11px] px-2 py-0.5',
  lg: 'text-xs px-2.5 py-1',
  xl: 'text-sm px-3 py-1'
};

const ICON_SIZE_CLASSES: Record<KanbanCardElementSize, string> = {
  sm: 'w-3 h-3',
  md: 'w-3.5 h-3.5',
  lg: 'w-4 h-4',
  xl: 'w-4 h-4'
};

const ALIGN_WRAPPER_CLASSES: Record<KanbanCardElementAlign, string> = {
  left: 'justify-start text-left',
  center: 'justify-center text-center',
  right: 'justify-end text-right'
};

const ALIGN_FLEX_JUSTIFY_CLASSES: Record<KanbanCardElementAlign, string> = {
  left: 'justify-start',
  center: 'justify-center',
  right: 'justify-end'
};

interface KanbanCardContentProps {
  item: ServiceOrderItem;
  layout: KanbanCardLayoutConfig;
  canEditTech: boolean;
  canViewFinancials: boolean;
  categories: ItemCategory[];
  technicians: Array<{ id: string; full_name?: string }>;
  settings: CompanySettings;
  currentUserId?: string;
  canEditOtherTechOrder: boolean;
  isNewlyArrived?: boolean;
  onClaimItem?: (item: ServiceOrderItem, e: React.MouseEvent) => void;
  // Interactive Builder Props
  interactivePreview?: boolean;
  selectedElementId?: KanbanCardElementId | null;
  onSelectElement?: (id: KanbanCardElementId) => void;
  onRemoveElement?: (id: KanbanCardElementId) => void;
  onDropElement?: (sourceId: KanbanCardElementId, target: KanbanCardDropTarget) => void;
  draggedElementId?: KanbanCardElementId | null;
  onDragElementStart?: (id: KanbanCardElementId) => void;
  onDragElementEnd?: () => void;
}

type HoverZone =
  | { kind: 'new-row'; rowIndex: number }
  | { kind: 'same-row'; rowIndex: number; targetId: KanbanCardElementId; side: 'left' | 'right' }
  | null;

export function KanbanCardContent({
  item,
  layout,
  canEditTech,
  canViewFinancials,
  categories,
  technicians,
  settings,
  currentUserId,
  canEditOtherTechOrder,
  isNewlyArrived = false,
  onClaimItem,
  interactivePreview = false,
  selectedElementId = null,
  onSelectElement,
  onRemoveElement,
  onDropElement,
  draggedElementId = null,
  onDragElementStart,
  onDragElementEnd
}: KanbanCardContentProps) {
  const [hoverZone, setHoverZone] = useState<HoverZone>(null);

  const inW = item.custom_field_values?.input_weight_grams;
  const outW = item.custom_field_values?.output_weight_grams;
  const diffW = outW !== undefined && inW !== undefined ? (outW - inW).toFixed(1) : null;
  const displayModelName =
    settings.item_description_display_mode === 'FULL'
      ? item.model?.description || item.model?.name || 'Modelo não especificado'
      : item.model?.name || 'Modelo não especificado';

  const itemCategory = categories.find(
    c => c.id === item.category_id || c.id === item.model?.category_id
  );
  const resolvedTechName =
    item.assigned_technician_name ||
    (item.assigned_technician_id
      ? technicians.find(t => t.id === item.assigned_technician_id)?.full_name || 'Técnico atribuído'
      : '');
  const qr: ItemQualityReview | undefined =
    item.custom_field_values?.quality_review || item.quality_review;
  const photoCount = qr?.photos?.length || 0;
  const elapsedText = formatElapsedCompact(
    item.received_at || item.order_opened_at || item.created_at
  );
  const deadlineState = getExpectedDeadlineState(item.order_expected_at);

  const renderElementNode = (
    cfg: KanbanCardElementConfig,
    isFirstRowFirstItem: boolean
  ): React.ReactNode => {
    const { id, size, bold } = cfg;
    const align: KanbanCardElementAlign = cfg.align || 'left';
    const alignJustify = ALIGN_FLEX_JUSTIFY_CLASSES[align];
    const weightClass = bold ? 'font-extrabold' : 'font-medium';
    const textCls = TEXT_SIZE_CLASSES[size];
    const badgeCls = BADGE_SIZE_CLASSES[size];
    const chipCls = CHIP_SIZE_CLASSES[size];
    const iconCls = ICON_SIZE_CLASSES[size];

    switch (id) {
      case 'order_number': {
        return (
          <div className={cn('flex items-center gap-1.5 min-w-0 w-full', alignJustify)}>
            {!interactivePreview && canEditTech && isFirstRowFirstItem && (
              <GripVertical className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 group-hover:text-emerald-500 shrink-0 transition-colors" />
            )}
            <span
              className={cn(
                'font-mono text-slate-500 dark:text-slate-400 flex items-center gap-1.5 truncate',
                textCls,
                bold ? 'font-bold' : 'font-medium'
              )}
            >
              <span className="truncate">OS #{item.order_number || '2026-000000'}</span>
              {isNewlyArrived && (
                <span className="px-1.5 py-0.2 rounded-full bg-emerald-600 text-white font-sans text-[10px] font-bold shrink-0">
                  Nova
                </span>
              )}
            </span>
          </div>
        );
      }

      case 'internal_identifier': {
        const serialValue = item.internal_identifier || (interactivePreview ? '8662' : '');
        if (!serialValue) return null;
        return (
          <Badge
            title={`Número de Série / Identificador: ${serialValue}`}
            className={cn(
              'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300/80 dark:border-slate-700 font-mono uppercase shrink-0 max-w-full truncate',
              badgeCls,
              bold ? 'font-extrabold' : 'font-semibold'
            )}
          >
            #{serialValue}
          </Badge>
        );
      }

      case 'model_name': {
        return (
          <div
            className={cn(
              'text-slate-900 dark:text-slate-100 group-hover:text-emerald-600 transition-colors truncate flex items-center gap-1.5 min-w-0 w-full',
              alignJustify,
              MODEL_SIZE_CLASSES[size],
              bold ? 'font-extrabold' : 'font-semibold'
            )}
            title={displayModelName}
          >
            {!interactivePreview && canEditTech && isFirstRowFirstItem && (
              <GripVertical className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 group-hover:text-emerald-500 shrink-0 transition-colors" />
            )}
            <span className="truncate">{displayModelName}</span>
          </div>
        );
      }

      case 'customer_name': {
        const customerName = item.customer_name || (interactivePreview ? 'Maria José Feijô' : '');
        if (!customerName) return null;
        return (
          <div
            className={cn(
              'text-slate-700 dark:text-slate-200 flex items-center gap-1.5 min-w-0 w-full',
              alignJustify,
              textCls,
              bold ? 'font-bold' : 'font-medium'
            )}
          >
            <User className={cn('text-emerald-600 dark:text-emerald-400 shrink-0', iconCls)} />
            <span className="truncate" title={customerName}>
              {customerName}
            </span>
          </div>
        );
      }

      case 'services': {
        const services =
          item.services && item.services.length > 0
            ? item.services
            : interactivePreview
              ? [{ service_name: 'Recarga Padrão', status: 'PENDENTE' as const }]
              : [];
        if (services.length === 0) return null;
        return (
          <div className={cn('flex flex-wrap gap-1 w-full', alignJustify)}>
            {services.map((srv, sIdx) => (
              <span
                key={sIdx}
                className={cn(
                  'rounded',
                  chipCls,
                  bold ? 'font-bold' : 'font-medium',
                  srv.status === 'CANCELADO'
                    ? 'bg-slate-100/60 dark:bg-slate-900/60 text-slate-400 line-through'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                )}
              >
                {srv.service_name || 'Serviço'}
              </span>
            ))}
          </div>
        );
      }

      case 'order_notes': {
        const notes =
          item.order_notes?.trim() ||
          (interactivePreview ? 'Cliente pediu para testar chip antes da entrega.' : '');
        if (!notes) return null;
        return (
          <div
            title={notes}
            className={cn(
              'px-2 py-1 rounded-lg bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 text-amber-900 dark:text-amber-200 flex items-start gap-1 leading-snug w-full min-w-0',
              align === 'center' && 'justify-center text-center',
              align === 'right' && 'justify-end text-right',
              size === 'sm' ? 'text-[10px]' : textCls,
              bold ? 'font-semibold' : 'font-normal'
            )}
          >
            <StickyNote className="w-3 h-3 text-amber-600 shrink-0 mt-0.5" />
            <span className="line-clamp-2 break-words">{notes}</span>
          </div>
        );
      }

      case 'weights': {
        const showSample = interactivePreview && inW === undefined && outW === undefined;
        if (!showSample && inW === undefined && outW === undefined) return null;
        const displayIn = showSample ? 32 : inW;
        const displayDiff = showSample ? '8.0' : diffW;
        return (
          <div
            className={cn(
              'pt-1.5 border-t border-slate-100 dark:border-slate-800/60 flex items-center justify-between gap-2 text-slate-500 w-full',
              size === 'sm' ? 'text-[10px]' : textCls,
              bold ? 'font-bold' : 'font-normal'
            )}
          >
            <span className="flex items-center gap-1">
              <Scale className={cn('text-amber-500 shrink-0', iconCls)} />
              Entrada: {displayIn !== undefined ? `${displayIn}g` : '--'}
            </span>
            {displayDiff !== null && (
              <span className="font-bold text-emerald-600 dark:text-emerald-400">
                +{displayDiff}g líquido
              </span>
            )}
          </div>
        );
      }

      case 'quality_review': {
        const hasRealQuality = photoCount > 0 || Boolean(qr?.request_approval);
        if (!hasRealQuality && !interactivePreview) return null;
        return (
          <div className={cn('flex flex-wrap items-center gap-1 pt-0.5 w-full', alignJustify)}>
            {qr?.request_approval && qr.decision === 'APPROVED' && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 font-bold rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800',
                  chipCls
                )}
              >
                <ThumbsUp className="w-2.5 h-2.5" />
                Qualidade Aceita ({photoCount})
              </span>
            )}
            {qr?.request_approval && qr.decision === 'REJECTED' && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 font-bold rounded bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800',
                  chipCls
                )}
              >
                <ThumbsDown className="w-2.5 h-2.5" />
                Qualidade Recusada ({photoCount})
              </span>
            )}
            {qr?.request_approval && qr.decision === 'PENDING' && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 font-bold rounded bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300 border border-purple-200 dark:border-purple-800',
                  chipCls
                )}
              >
                <Camera className="w-2.5 h-2.5" />
                Aguard. Aceite ({photoCount} foto{photoCount === 1 ? '' : 's'})
              </span>
            )}
            {!qr?.request_approval && (photoCount > 0 || interactivePreview) && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 font-bold rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300',
                  chipCls
                )}
              >
                <Camera className="w-2.5 h-2.5" />
                {hasRealQuality ? `${photoCount} foto${photoCount === 1 ? '' : 's'}` : '2 fotos'}
              </span>
            )}
          </div>
        );
      }

      case 'technician': {
        const displayTech = resolvedTechName || (interactivePreview ? 'Técnico Padrão' : '');
        return (
          <div
            className={cn(
              'pt-1.5 border-t border-slate-100 dark:border-slate-800/60 flex items-center justify-between gap-1 w-full min-w-0',
              size === 'sm' ? 'text-[10px]' : textCls
            )}
          >
            {displayTech ? (
              <div
                className={cn(
                  'flex items-center gap-1.5 text-slate-600 dark:text-slate-300 truncate',
                  bold ? 'font-bold' : 'font-medium'
                )}
                title={`Técnico Responsável: ${displayTech}`}
              >
                <span className="w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center text-[9px] font-bold shrink-0">
                  {displayTech.charAt(0).toUpperCase()}
                </span>
                <span className="truncate">{displayTech}</span>
                {!interactivePreview &&
                  item.assigned_technician_id !== currentUserId &&
                  !canEditOtherTechOrder && (
                    <span
                      className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 font-normal shrink-0 flex items-center gap-0.5"
                      title="Apenas visualização autorizada"
                    >
                      <Eye className="w-2.5 h-2.5" />
                      Leitura
                    </span>
                  )}
              </div>
            ) : (
              <div className="text-amber-600 dark:text-amber-400 font-medium flex items-center gap-1">
                <AlertCircle className="w-3 h-3 shrink-0" />
                <span>Sem Técnico</span>
              </div>
            )}

            {!interactivePreview &&
              onClaimItem &&
              (!item.assigned_technician_id || item.assigned_technician_id !== currentUserId) && (
                <button
                  type="button"
                  onClick={e => onClaimItem(item, e)}
                  className="px-2 py-0.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-200 dark:border-emerald-800 transition-colors shrink-0"
                  title={
                    !item.assigned_technician_id
                      ? 'Assumir este item para mim'
                      : 'Transferir responsabilidade para mim'
                  }
                >
                  {!item.assigned_technician_id ? '+ Pegar p/ Mim' : 'Transferir'}
                </button>
              )}
          </div>
        );
      }

      case 'expected_at': {
        const resolved =
          deadlineState ||
          (interactivePreview ? { label: 'Hoje (17:30)', status: 'today' as const } : null);
        if (!resolved) return null;
        return (
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded border shrink-0',
              chipCls,
              bold ? 'font-bold' : 'font-medium',
              resolved.status === 'overdue'
                ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                : resolved.status === 'today'
                  ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
            )}
            title="Prazo / Previsão de entrega"
          >
            <Calendar className="w-2.5 h-2.5 shrink-0" />
            <span>Prazo: {resolved.label}</span>
          </span>
        );
      }

      case 'elapsed_time': {
        const label = elapsedText || (interactivePreview ? '2h 15m' : '');
        if (!label) return null;
        return (
          <span
            className={cn(
              'inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 truncate max-w-full',
              alignJustify,
              textCls,
              weightClass
            )}
            title="Tempo decorrido desde a entrada na bancada"
          >
            <Clock className={cn('text-slate-400 shrink-0', iconCls)} />
            <span className="truncate">{label}</span>
          </span>
        );
      }

      case 'result_code': {
        const verdict = item.result_code || (interactivePreview ? '100% OK / Concluído' : '');
        if (!verdict) return null;
        return (
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 truncate max-w-full',
              chipCls,
              bold ? 'font-bold' : 'font-medium'
            )}
            title={`Parecer Técnico: ${verdict}`}
          >
            <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
            <span className="truncate">{verdict}</span>
          </span>
        );
      }

      case 'category': {
        const catName =
          itemCategory?.name || (interactivePreview ? 'Jato de Tinta' : '');
        if (!catName) return null;
        return (
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60',
              chipCls,
              bold ? 'font-bold' : 'font-medium'
            )}
          >
            <Tag className="w-2.5 h-2.5 shrink-0" />
            <span>{catName}</span>
          </span>
        );
      }

      case 'customer_phone': {
        const phone =
          item.customer?.phone || (interactivePreview ? '(48) 99999-0000' : '');
        if (!phone) return null;
        return (
          <span
            className={cn(
              'inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 truncate max-w-full',
              alignJustify,
              textCls,
              weightClass
            )}
          >
            <Phone className={cn('text-slate-400 shrink-0', iconCls)} />
            <span className="truncate">{phone}</span>
          </span>
        );
      }

      case 'item_total': {
        if (!canViewFinancials) return null;
        const amount = Number(item.total_amount);
        const formatted = Number.isFinite(amount) && amount > 0
          ? formatCurrency(amount)
          : interactivePreview
            ? formatCurrency(45)
            : '';
        if (!formatted) return null;
        return (
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-mono shrink-0',
              chipCls,
              bold ? 'font-extrabold' : 'font-semibold'
            )}
          >
            <DollarSign className="w-2.5 h-2.5 shrink-0" />
            <span>{formatted}</span>
          </span>
        );
      }
    }
  };

  const extractDraggedId = (e: React.DragEvent): KanbanCardElementId | null => {
    const fromTransfer = e.dataTransfer.getData(KANBAN_CARD_ELEMENT_DND_MIME);
    if (fromTransfer && fromTransfer in KANBAN_CARD_ELEMENT_MAP) {
      return fromTransfer as KanbanCardElementId;
    }
    return draggedElementId || null;
  };

  const handleRowGapDrop = (e: React.DragEvent, insertAtRow: number) => {
    e.preventDefault();
    e.stopPropagation();
    const sourceId = extractDraggedId(e);
    setHoverZone(null);
    if (sourceId && onDropElement) {
      onDropElement(sourceId, { type: 'new-row', rowIndex: insertAtRow });
    }
  };

  const handleSameRowDrop = (
    e: React.DragEvent,
    rowIndex: number,
    targetId: KanbanCardElementId
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const side: 'left' | 'right' = e.clientX < rect.left + rect.width / 2 ? 'left' : 'right';
    const sourceId = extractDraggedId(e);
    setHoverZone(null);
    if (sourceId && sourceId !== targetId && onDropElement) {
      onDropElement(sourceId, {
        type: 'same-row',
        rowIndex,
        side,
        targetElementId: targetId
      });
    }
  };

  const renderNewRowDropZone = (insertAtRow: number) => {
    if (!interactivePreview) return null;
    const isActive =
      hoverZone?.kind === 'new-row' && hoverZone.rowIndex === insertAtRow;
    const isDraggingSomething = Boolean(draggedElementId);

    return (
      <div
        onDragOver={e => {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'move';
          setHoverZone({ kind: 'new-row', rowIndex: insertAtRow });
        }}
        onDragLeave={e => {
          e.stopPropagation();
          if (
            hoverZone?.kind === 'new-row' &&
            hoverZone.rowIndex === insertAtRow
          ) {
            setHoverZone(null);
          }
        }}
        onDrop={e => handleRowGapDrop(e, insertAtRow)}
        className={cn(
          'transition-all rounded-md flex items-center justify-center',
          isActive
            ? 'h-6 my-1 border-2 border-dashed border-emerald-500 bg-emerald-50/90 dark:bg-emerald-950/50 text-[10px] font-bold text-emerald-700 dark:text-emerald-300'
            : isDraggingSomething
              ? 'h-3 my-0.5 border border-dashed border-slate-300/80 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-800/30'
              : 'h-1'
        )}
      >
        {isActive && <span>Soltar em nova linha</span>}
      </div>
    );
  };

  const totalVisibleElements = layout.rows.reduce((acc, r) => acc + r.items.length, 0);

  return (
    <div className={cn(interactivePreview ? 'space-y-0.5' : ROW_STACK_GAP_CLASSES[layout.density])}>
      {interactivePreview && renderNewRowDropZone(0)}

      {layout.rows.map((row, rowIndex) => {
        if (!interactivePreview) {
          const renderedItems = row.items
            .map((cfg, itemIndex) => {
              if (cfg.id === 'item_total' && !canViewFinancials) return null;
              const node = renderElementNode(cfg, rowIndex === 0 && itemIndex === 0);
              if (!node) return null;
              return { cfg, node };
            })
            .filter(Boolean) as Array<{ cfg: KanbanCardElementConfig; node: React.ReactNode }>;

          if (renderedItems.length === 0) return null;

          if (renderedItems.length === 1) {
            const singleAlign = renderedItems[0].cfg.align || 'left';
            return (
              <div
                key={row.id}
                className={cn('min-w-0 w-full flex items-center', ALIGN_WRAPPER_CLASSES[singleAlign])}
              >
                {renderedItems[0].node}
              </div>
            );
          }

          const allAutoWidth = renderedItems.every(
            ({ cfg }) => cfg.width === undefined || cfg.width === 'auto'
          );

          return (
            <div
              key={row.id}
              className={cn(
                'flex items-center gap-2 min-w-0',
                allAutoWidth ? 'justify-between flex-wrap' : 'justify-start'
              )}
            >
              {renderedItems.map(({ cfg, node }) => {
                const align = cfg.align || 'left';
                return (
                  <div
                    key={cfg.id}
                    style={getKanbanElementFlexStyle(cfg, renderedItems.length)}
                    className={cn(
                      'min-w-0 flex items-center overflow-hidden',
                      ALIGN_WRAPPER_CLASSES[align]
                    )}
                  >
                    {node}
                  </div>
                );
              })}
            </div>
          );
        }

        // Interactive Builder Mode
        const canAcceptSibling = row.items.length < 3;
        const allPreviewAuto = row.items.every(
          cfg => cfg.width === undefined || cfg.width === 'auto'
        );
        return (
          <React.Fragment key={row.id}>
            <div
              className={cn(
                'flex items-stretch gap-1.5 min-w-0',
                row.items.length > 1
                  ? allPreviewAuto
                    ? 'justify-between'
                    : 'justify-start'
                  : 'w-full'
              )}
            >
              {row.items.map((cfg, itemIndex) => {
                const node = renderElementNode(cfg, rowIndex === 0 && itemIndex === 0);
                const isSelected = selectedElementId === cfg.id;
                const isBeingDragged = draggedElementId === cfg.id;
                const sameRowHover =
                  hoverZone?.kind === 'same-row' && hoverZone.targetId === cfg.id
                    ? hoverZone.side
                    : null;
                const meta = KANBAN_CARD_ELEMENT_MAP[cfg.id];
                const align = cfg.align || 'left';
                const hasCustomWidth = typeof cfg.width === 'number';

                return (
                  <div
                    key={cfg.id}
                    draggable
                    style={getKanbanElementFlexStyle(cfg, row.items.length)}
                    onDragStart={e => {
                      e.stopPropagation();
                      e.dataTransfer.setData(KANBAN_CARD_ELEMENT_DND_MIME, cfg.id);
                      e.dataTransfer.effectAllowed = 'move';
                      onDragElementStart?.(cfg.id);
                    }}
                    onDragEnd={e => {
                      e.stopPropagation();
                      setHoverZone(null);
                      onDragElementEnd?.();
                    }}
                    onDragOver={e => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!draggedElementId || draggedElementId === cfg.id) return;
                      if (!canAcceptSibling && !row.items.some(it => it.id === draggedElementId)) {
                        return;
                      }
                      const rect = e.currentTarget.getBoundingClientRect();
                      const side: 'left' | 'right' =
                        e.clientX < rect.left + rect.width / 2 ? 'left' : 'right';
                      e.dataTransfer.dropEffect = 'move';
                      setHoverZone({
                        kind: 'same-row',
                        rowIndex,
                        targetId: cfg.id,
                        side
                      });
                    }}
                    onDragLeave={e => {
                      e.stopPropagation();
                      if (
                        hoverZone?.kind === 'same-row' &&
                        hoverZone.targetId === cfg.id
                      ) {
                        setHoverZone(null);
                      }
                    }}
                    onDrop={e => handleSameRowDrop(e, rowIndex, cfg.id)}
                    onClick={e => {
                      e.stopPropagation();
                      onSelectElement?.(cfg.id);
                    }}
                    title={`${meta.label} — clique para ajustar tamanho, alinhamento e largura`}
                    className={cn(
                      'relative group/block rounded-lg border transition-all cursor-grab active:cursor-grabbing p-1.5 min-w-0 flex items-center',
                      isSelected
                        ? 'border-emerald-500 ring-2 ring-emerald-500/25 bg-emerald-50/40 dark:bg-emerald-950/20'
                        : 'border-dashed border-slate-200 dark:border-slate-700 hover:border-emerald-400/70 bg-white/60 dark:bg-slate-900/60',
                      isBeingDragged && 'opacity-40 scale-[0.98]',
                      sameRowHover === 'left' && 'border-l-4 border-l-blue-500',
                      sameRowHover === 'right' && 'border-r-4 border-r-blue-500'
                    )}
                  >
                    <div className="flex items-center gap-1 min-w-0 w-full pr-4">
                      <GripVertical className="w-3 h-3 text-slate-300 dark:text-slate-600 group-hover/block:text-emerald-500 shrink-0" />
                      <div
                        className={cn(
                          'min-w-0 flex-1 overflow-hidden flex items-center',
                          ALIGN_WRAPPER_CLASSES[align]
                        )}
                      >
                        {node}
                      </div>
                    </div>

                    {row.items.length > 1 && hasCustomWidth && (
                      <span className="pointer-events-none absolute -bottom-1.5 left-1.5 px-1 rounded bg-slate-800 dark:bg-slate-200 text-[8px] font-mono font-bold text-white dark:text-slate-900">
                        {cfg.width}%
                      </span>
                    )}

                    {totalVisibleElements > 1 && onRemoveElement && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onRemoveElement(cfg.id);
                        }}
                        title={`Ocultar ${meta.shortLabel}`}
                        className={cn(
                          'absolute top-1 right-1 w-4 h-4 rounded flex items-center justify-center transition-opacity',
                          isSelected
                            ? 'opacity-100 bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 hover:bg-rose-200'
                            : 'opacity-0 group-hover/block:opacity-100 bg-slate-100 dark:bg-slate-800 text-slate-400 hover:text-rose-600'
                        )}
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            {renderNewRowDropZone(rowIndex + 1)}
          </React.Fragment>
        );
      })}
    </div>
  );
}

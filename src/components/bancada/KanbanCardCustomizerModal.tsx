'use client';

import React, { useMemo, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  Columns2,
  EyeOff,
  GripVertical,
  LayoutGrid,
  Plus,
  RotateCcw,
  Rows3,
  Sparkles,
  X
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import {
  DEFAULT_KANBAN_CARD_LAYOUT,
  KANBAN_CARD_DENSITY_OPTIONS,
  KANBAN_CARD_ELEMENT_ALIGN_OPTIONS,
  KANBAN_CARD_ELEMENT_MAP,
  KANBAN_CARD_ELEMENT_SIZE_OPTIONS,
  KANBAN_CARD_ELEMENT_WIDTH_OPTIONS,
  KANBAN_CARD_PRESETS,
  KanbanCardDropTarget,
  KanbanCardElementId,
  KanbanCardLayoutConfig,
  addElementToLayout,
  cloneKanbanCardLayout,
  findElementPosition,
  getHiddenElements,
  getVisibleElementIds,
  moveElementInLayout,
  moveElementRowDirection,
  normalizeKanbanCardLayout,
  removeElementFromLayout,
  setElementRowMode,
  setLayoutDensity,
  updateElementStyleInLayout
} from '@/lib/kanban-card-layout';
import {
  KANBAN_CARD_ELEMENT_DND_MIME,
  KANBAN_CARD_PADDING_CLASSES,
  KanbanCardContent
} from './KanbanCardContent';
import type { CompanySettings, ItemCategory, ServiceOrderItem } from '@/types';

interface KanbanCardCustomizerModalProps {
  isOpen: boolean;
  initialLayout: KanbanCardLayoutConfig;
  canViewFinancials: boolean;
  sampleItem?: ServiceOrderItem;
  categories: ItemCategory[];
  technicians: Array<{ id: string; full_name?: string }>;
  settings: CompanySettings;
  currentUserId?: string;
  onClose: () => void;
  onSave: (layout: KanbanCardLayoutConfig) => void;
}

const FALLBACK_SAMPLE_ITEM: ServiceOrderItem = {
  id: 'sample-card-preview',
  tenant_id: 'preview',
  service_order_id: 'sample-os',
  model_id: 'sample-model',
  item_index: 1,
  internal_identifier: '8662',
  current_state_id: 'state-recarga',
  status: 'EM_RECARGA',
  result_code: '100% OK / Concluído',
  assigned_technician_name: 'Rafael Gonçalves',
  subtotal_amount: 45,
  discount_amount: 0,
  total_amount: 45,
  received_at: new Date(Date.now() - 135 * 60000).toISOString(),
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  order_number: '2026-000050',
  order_notes: 'Cliente pediu para conferir o chip antes da retirada.',
  order_expected_at: new Date().toISOString(),
  order_opened_at: new Date(Date.now() - 135 * 60000).toISOString(),
  customer_name: 'Maria José Feijô',
  customer: {
    id: 'sample-customer',
    tenant_id: 'preview',
    internal_code: 1,
    name: 'Maria José Feijô',
    phone: '(48) 98427-0285',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  },
  model: {
    id: 'sample-model',
    tenant_id: 'preview',
    category_id: 'sample-cat',
    name: 'HP 664 Preto',
    description: 'Cartucho HP 664 Preto Original',
    is_active: true,
    created_at: new Date().toISOString()
  },
  services: [
    {
      id: 'srv-1',
      tenant_id: 'preview',
      service_order_item_id: 'sample-card-preview',
      service_id: 's-1',
      service_name: 'Recarga Padrão',
      quantity: 1,
      unit_price: 35,
      discount_amount: 0,
      surcharge_amount: 0,
      total_amount: 35,
      status: 'CONCLUIDO'
    },
    {
      id: 'srv-2',
      tenant_id: 'preview',
      service_order_item_id: 'sample-card-preview',
      service_id: 's-2',
      service_name: 'Desentupimento',
      quantity: 1,
      unit_price: 10,
      discount_amount: 0,
      surcharge_amount: 0,
      total_amount: 10,
      status: 'PENDENTE'
    }
  ],
  custom_field_values: {
    input_weight_grams: 32,
    output_weight_grams: 40,
    quality_review: {
      request_approval: true,
      decision: 'APPROVED',
      photos: [
        {
          id: 'p1',
          data_url: '',
          uploaded_by: 'tech',
          uploaded_at: new Date().toISOString()
        }
      ]
    }
  }
};

export function KanbanCardCustomizerModal({
  isOpen,
  initialLayout,
  canViewFinancials,
  sampleItem,
  categories,
  technicians,
  settings,
  currentUserId,
  onClose,
  onSave
}: KanbanCardCustomizerModalProps) {
  const [draft, setDraft] = useState<KanbanCardLayoutConfig>(() =>
    normalizeKanbanCardLayout(initialLayout)
  );
  const [selectedElementId, setSelectedElementId] = useState<KanbanCardElementId | null>(
    () => initialLayout.rows[0]?.items[0]?.id || 'model_name'
  );
  const [draggedElementId, setDraggedElementId] = useState<KanbanCardElementId | null>(null);

  const previewItem = useMemo<ServiceOrderItem>(() => {
    if (!sampleItem) return FALLBACK_SAMPLE_ITEM;
    return {
      ...FALLBACK_SAMPLE_ITEM,
      ...sampleItem,
      internal_identifier: sampleItem.internal_identifier || FALLBACK_SAMPLE_ITEM.internal_identifier,
      order_notes: sampleItem.order_notes?.trim() || FALLBACK_SAMPLE_ITEM.order_notes,
      result_code: sampleItem.result_code || FALLBACK_SAMPLE_ITEM.result_code,
      order_expected_at: sampleItem.order_expected_at || FALLBACK_SAMPLE_ITEM.order_expected_at,
      total_amount:
        Number(sampleItem.total_amount) > 0
          ? sampleItem.total_amount
          : FALLBACK_SAMPLE_ITEM.total_amount,
      customer: sampleItem.customer?.phone
        ? sampleItem.customer
        : {
            ...(sampleItem.customer || FALLBACK_SAMPLE_ITEM.customer!),
            phone: FALLBACK_SAMPLE_ITEM.customer!.phone
          },
      custom_field_values: {
        ...FALLBACK_SAMPLE_ITEM.custom_field_values,
        ...(sampleItem.custom_field_values || {})
      }
    };
  }, [sampleItem]);

  if (!isOpen) return null;

  const selectedPos = selectedElementId
    ? findElementPosition(draft, selectedElementId)
    : null;
  const selectedMeta = selectedElementId ? KANBAN_CARD_ELEMENT_MAP[selectedElementId] : null;
  const hiddenElements = getHiddenElements(draft, canViewFinancials);
  const totalVisible = getVisibleElementIds(draft).size;

  const selectFallbackIfRemoved = (nextLayout: KanbanCardLayoutConfig, removedId: KanbanCardElementId) => {
    if (selectedElementId === removedId) {
      const firstId = nextLayout.rows[0]?.items[0]?.id || null;
      setSelectedElementId(firstId);
    }
  };

  const handleDropOnPreview = (sourceId: KanbanCardElementId, target: KanbanCardDropTarget) => {
    setDraft(prev => moveElementInLayout(prev, sourceId, target));
    setSelectedElementId(sourceId);
    setDraggedElementId(null);
  };

  const handleApplyPreset = (presetLayout: KanbanCardLayoutConfig) => {
    const cloned = cloneKanbanCardLayout(presetLayout);
    setDraft(cloned);
    if (!selectedElementId || !findElementPosition(cloned, selectedElementId)) {
      setSelectedElementId(cloned.rows[0]?.items[0]?.id || null);
    }
  };

  const handleResetDefault = () => {
    const cloned = cloneKanbanCardLayout(DEFAULT_KANBAN_CARD_LAYOUT);
    setDraft(cloned);
    setSelectedElementId(cloned.rows[0]?.items[0]?.id || null);
  };

  const currentRowLength = selectedPos
    ? draft.rows[selectedPos.rowIndex]?.items.length || 1
    : 1;

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden my-4 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/40 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <LayoutGrid className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>Personalizar Card do Kanban</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Escolha o que exibir, arraste blocos entre linhas ou lado a lado e ajuste o tamanho de cada campo. Salvo apenas para o seu usuário.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar construtor"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Presets & Density Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1 mr-1">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                Modelos:
              </span>
              {KANBAN_CARD_PRESETS.map(preset => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleApplyPreset(preset.layout)}
                  title={preset.description}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 px-1.5">
                Espaçamento:
              </span>
              {KANBAN_CARD_DENSITY_OPTIONS.map(opt => {
                const active = draft.density === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setDraft(prev => setLayoutDensity(prev, opt.value))}
                    className={cn(
                      'px-2 py-0.5 rounded-lg text-[11px] font-bold transition-colors',
                      active
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700'
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Main 2-column Builder */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* LEFT: Interactive Card Preview */}
          <div className="lg:col-span-6 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Prévia Interativa do Card
              </span>
              <Badge className="bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px]">
                {totalVisible} bloco{totalVisible === 1 ? '' : 's'} ativo{totalVisible === 1 ? '' : 's'}
              </Badge>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-[#0b1220] p-4 flex flex-col items-center justify-center flex-1 min-h-[360px]">
              <div className="w-full max-w-[330px]">
                <div
                  className={cn(
                    'bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-md',
                    KANBAN_CARD_PADDING_CLASSES[draft.density]
                  )}
                >
                  <KanbanCardContent
                    item={previewItem}
                    layout={draft}
                    canEditTech={false}
                    canViewFinancials={canViewFinancials}
                    categories={categories}
                    technicians={technicians}
                    settings={settings}
                    currentUserId={currentUserId}
                    canEditOtherTechOrder={true}
                    isNewlyArrived={true}
                    interactivePreview={true}
                    selectedElementId={selectedElementId}
                    onSelectElement={id => setSelectedElementId(id)}
                    onRemoveElement={id => {
                      setDraft(prev => {
                        const updated = removeElementFromLayout(prev, id);
                        selectFallbackIfRemoved(updated, id);
                        return updated;
                      });
                    }}
                    onDropElement={handleDropOnPreview}
                    draggedElementId={draggedElementId}
                    onDragElementStart={id => {
                      setDraggedElementId(id);
                      setSelectedElementId(id);
                    }}
                    onDragElementEnd={() => setDraggedElementId(null)}
                  />
                </div>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center mt-3 max-w-xs leading-relaxed">
                Arraste um bloco entre as linhas para reordenar ou solte na lateral de outro bloco para deixá-los lado a lado (até 3 por linha).
              </p>
            </div>
          </div>

          {/* RIGHT: Selected Element Controls + Hidden Elements Drawer */}
          <div className="lg:col-span-6 flex flex-col gap-4">
            {/* Selected Element Inspector */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Ajuste do Elemento Selecionado
                </span>
                {selectedPos && totalVisible > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = selectedPos.config.id;
                      setDraft(prev => {
                        const updated = removeElementFromLayout(prev, targetId);
                        selectFallbackIfRemoved(updated, targetId);
                        return updated;
                      });
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-700 dark:text-rose-400 px-2 py-1 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>Ocultar</span>
                  </button>
                )}
              </div>

              {selectedPos && selectedMeta ? (
                <div className="space-y-3">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {selectedMeta.label}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {selectedMeta.description}
                    </p>
                  </div>

                  {/* Size selector */}
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block">
                      Tamanho do Elemento
                    </span>
                    <div className="grid grid-cols-4 gap-1.5">
                      {KANBAN_CARD_ELEMENT_SIZE_OPTIONS.map(opt => {
                        const isActive = selectedPos.config.size === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            title={opt.hint}
                            onClick={() =>
                              setDraft(prev =>
                                updateElementStyleInLayout(prev, selectedPos.config.id, {
                                  size: opt.value
                                })
                              )
                            }
                            className={cn(
                              'py-1.5 px-2 rounded-xl border text-xs font-extrabold transition-all',
                              isActive
                                ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-400'
                            )}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Weight + Position / Row mode */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block">
                        Destaque / Peso
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft(prev =>
                            updateElementStyleInLayout(prev, selectedPos.config.id, {
                              bold: !selectedPos.config.bold
                            })
                          )
                        }
                        className={cn(
                          'w-full py-1.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all',
                          selectedPos.config.bold
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                        )}
                      >
                        <Bold className="w-3.5 h-3.5" />
                        <span>{selectedPos.config.bold ? 'Negrito Ativo' : 'Texto Normal'}</span>
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block">
                        Posição Rápida
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setDraft(prev =>
                              moveElementRowDirection(prev, selectedPos.config.id, 'up')
                            )
                          }
                          disabled={selectedPos.rowIndex === 0 && currentRowLength === 1}
                          title="Mover para cima"
                          className="flex-1 py-1.5 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-emerald-400 disabled:opacity-40 flex items-center justify-center gap-1 text-xs font-bold"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft(prev =>
                              moveElementRowDirection(prev, selectedPos.config.id, 'down')
                            )
                          }
                          disabled={
                            selectedPos.rowIndex === draft.rows.length - 1 &&
                            currentRowLength === 1
                          }
                          title="Mover para baixo"
                          className="flex-1 py-1.5 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-emerald-400 disabled:opacity-40 flex items-center justify-center gap-1 text-xs font-bold"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft(prev =>
                              setElementRowMode(
                                prev,
                                selectedPos.config.id,
                                currentRowLength > 1 ? 'full' : 'pair'
                              )
                            )
                          }
                          title={
                            currentRowLength > 1
                              ? 'Separar em linha inteira'
                              : 'Agrupar lado a lado com linha vizinha'
                          }
                          className="flex-1 py-1.5 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-emerald-400 flex items-center justify-center gap-1 text-xs font-bold"
                        >
                          {currentRowLength > 1 ? (
                            <Rows3 className="w-3.5 h-3.5" />
                          ) : (
                            <Columns2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Alignment selector */}
                  <div className="space-y-1.5 pt-1">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block">
                      Alinhamento do Conteúdo
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {KANBAN_CARD_ELEMENT_ALIGN_OPTIONS.map(opt => {
                        const activeAlign = selectedPos.config.align || 'left';
                        const isActive = activeAlign === opt.value;
                        const IconComp =
                          opt.value === 'center'
                            ? AlignCenter
                            : opt.value === 'right'
                              ? AlignRight
                              : AlignLeft;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() =>
                              setDraft(prev =>
                                updateElementStyleInLayout(prev, selectedPos.config.id, {
                                  align: opt.value
                                })
                              )
                            }
                            className={cn(
                              'py-1.5 px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all',
                              isActive
                                ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-400'
                            )}
                          >
                            <IconComp className="w-3.5 h-3.5" />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Row width / proportion selector */}
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                        Largura na Linha
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {currentRowLength === 1 ? '100% (linha inteira)' : 'Proporção lado a lado'}
                      </span>
                    </div>
                    <div className="grid grid-cols-6 gap-1">
                      {KANBAN_CARD_ELEMENT_WIDTH_OPTIONS.map(opt => {
                        const activeWidth = selectedPos.config.width ?? 'auto';
                        const isActive = activeWidth === opt.value;
                        const disabled = currentRowLength <= 1;
                        return (
                          <button
                            key={String(opt.value)}
                            type="button"
                            disabled={disabled}
                            title={
                              disabled
                                ? 'Agrupe 2 ou 3 blocos na mesma linha para dividir a largura'
                                : opt.hint
                            }
                            onClick={() =>
                              setDraft(prev =>
                                updateElementStyleInLayout(prev, selectedPos.config.id, {
                                  width: opt.value
                                })
                              )
                            }
                            className={cn(
                              'py-1.5 px-1 rounded-xl border text-[11px] font-extrabold transition-all',
                              disabled
                                ? 'opacity-40 cursor-not-allowed bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400'
                                : isActive
                                  ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-400'
                            )}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[10px] text-slate-400 leading-tight">
                      {currentRowLength <= 1
                        ? 'Agrupe 2 ou 3 blocos na mesma linha para dividir a largura.'
                        : currentRowLength === 2
                          ? 'Em linhas com 2 blocos, escolher uma porcentagem ajusta o bloco ao lado automaticamente.'
                          : 'Em linhas com 3 blocos, cada bloco usa o peso escolhido.'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  Clique em qualquer bloco do card ao lado para ajustar tamanho, negrito ou posição.
                </div>
              )}
            </div>

            {/* Hidden Elements Drawer */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex-1 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Elementos Ocultos / Extras
                </span>
                <span className="text-[10px] text-slate-400">
                  Arraste para o card ou clique no +
                </span>
              </div>

              {hiddenElements.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  Todos os elementos disponíveis já estão visíveis no seu card.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[250px] overflow-y-auto pr-0.5">
                  {hiddenElements.map(meta => (
                    <div
                      key={meta.id}
                      draggable
                      onDragStart={e => {
                        e.stopPropagation();
                        e.dataTransfer.setData(KANBAN_CARD_ELEMENT_DND_MIME, meta.id);
                        e.dataTransfer.effectAllowed = 'move';
                        setDraggedElementId(meta.id);
                      }}
                      onDragEnd={e => {
                        e.stopPropagation();
                        setDraggedElementId(null);
                      }}
                      className="group flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:border-emerald-400 cursor-grab active:cursor-grabbing transition-colors"
                    >
                      <div className="flex items-start gap-1.5 min-w-0">
                        <GripVertical className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 group-hover:text-emerald-500 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                            {meta.label}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-1">
                            {meta.description}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDraft(prev => addElementToLayout(prev, meta.id));
                          setSelectedElementId(meta.id);
                        }}
                        title={`Adicionar ${meta.shortLabel} ao card`}
                        className="w-6 h-6 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white flex items-center justify-center shrink-0 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={handleResetDefault}
            className="h-9 text-xs font-bold rounded-xl gap-1.5 border-slate-300 dark:border-slate-700"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restaurar Padrão</span>
          </Button>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="h-9 text-xs font-bold rounded-xl"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => onSave(normalizeKanbanCardLayout(draft))}
              className="h-9 px-4 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              Salvar Meu Layout
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

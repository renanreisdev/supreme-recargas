'use client';

import React, { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  GripVertical,
  LayoutGrid,
  MoveVertical,
  RotateCcw,
  Ruler,
  Sparkles,
  Type
} from 'lucide-react';
import {
  ReceiptCopyConfig,
  ReceiptFontFamily,
  ReceiptSectionAlign,
  ReceiptSectionId,
  ReceiptStyleConfig
} from '@/types';
import {
  DEFAULT_RECEIPT_SECTION_ALIGN,
  DEFAULT_RECEIPT_SECTION_ORDER,
  DEFAULT_RECEIPT_STYLE_CONFIG,
  RECEIPT_FONT_OPTIONS,
  RECEIPT_SECTION_META,
  isReceiptSectionEnabled,
  moveReceiptSectionByStep,
  normalizeReceiptSectionOrder,
  reorderReceiptSections,
  resolveReceiptSectionAlign,
  toggleReceiptSectionEnabled
} from '@/lib/receipt-layout';
import { buildCompactReceiptCopyConfig, buildFullReceiptCopyConfig } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';

interface ReceiptLayoutEditorProps {
  activeCopyTab: 1 | 2;
  onChangeCopyTab: (tab: 1 | 2) => void;
  copy1Config: ReceiptCopyConfig;
  copy2Config: ReceiptCopyConfig;
  onChangeCopyConfig: (copyNumber: 1 | 2, updater: (prev: ReceiptCopyConfig) => ReceiptCopyConfig) => void;
  receiptStyle: ReceiptStyleConfig;
  onChangeReceiptStyle: (updater: (prev: ReceiptStyleConfig) => ReceiptStyleConfig) => void;
  selectedSectionId: ReceiptSectionId | null;
  onSelectSection: (sectionId: ReceiptSectionId | null) => void;
  countActiveCopyFields: (cfg: ReceiptCopyConfig) => number;
  toast: {
    info: (msg: string) => void;
  };
}

export function ReceiptLayoutEditor({
  activeCopyTab,
  onChangeCopyTab,
  copy1Config,
  copy2Config,
  onChangeCopyConfig,
  receiptStyle,
  onChangeReceiptStyle,
  selectedSectionId,
  onSelectSection,
  countActiveCopyFields,
  toast
}: ReceiptLayoutEditorProps) {
  const [draggingId, setDraggingId] = useState<ReceiptSectionId | null>(null);
  const [dragOverId, setDragOverId] = useState<ReceiptSectionId | null>(null);
  const [expandedSections, setExpandedSections] = useState<Partial<Record<ReceiptSectionId, boolean>>>({
    company_header: true,
    items: true
  });

  const activeCfg = activeCopyTab === 1 ? copy1Config : copy2Config;
  const orderedSections = normalizeReceiptSectionOrder(activeCfg.section_order);

  const toggleExpand = (id: ReceiptSectionId) => {
    setExpandedSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleReorder = (fromId: ReceiptSectionId, toId: ReceiptSectionId) => {
    onChangeCopyConfig(activeCopyTab, (prev) => ({
      ...prev,
      section_order: reorderReceiptSections(normalizeReceiptSectionOrder(prev.section_order), fromId, toId)
    }));
  };

  const handleStepMove = (id: ReceiptSectionId, dir: 'up' | 'down') => {
    onChangeCopyConfig(activeCopyTab, (prev) => ({
      ...prev,
      section_order: moveReceiptSectionByStep(normalizeReceiptSectionOrder(prev.section_order), id, dir)
    }));
  };

  const handleSetAlign = (id: ReceiptSectionId, align: ReceiptSectionAlign) => {
    onChangeCopyConfig(activeCopyTab, (prev) => ({
      ...prev,
      section_align: {
        ...DEFAULT_RECEIPT_SECTION_ALIGN,
        ...(prev.section_align || {}),
        [id]: align
      }
    }));
  };

  return (
    <div className="space-y-4">
      {/* 1. Tipografia & Margens em Milímetros (mm) */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5 text-indigo-500" />
              <span>Tipografia &amp; Margens do Papel</span>
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Ajuste fonte, tamanho exato (px), espaçamento e margens individuais em mm.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onChangeReceiptStyle(() => ({ ...DEFAULT_RECEIPT_STYLE_CONFIG }));
              toast.info('Fonte e margens restauradas para o padrão térmico.');
            }}
            className="h-7 text-[11px] font-semibold gap-1 rounded-lg bg-white dark:bg-slate-800"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Padrão</span>
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
              Família da Fonte do Cupom
            </label>
            <Select
              value={receiptStyle.font_family}
              onChange={(e) =>
                onChangeReceiptStyle((prev) => ({
                  ...prev,
                  font_family: e.target.value as ReceiptFontFamily
                }))
              }
              className="h-9 text-xs font-semibold bg-white dark:bg-slate-900"
            >
              {RECEIPT_FONT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Tamanho da Fonte</label>
              <span className="text-[11px] font-mono font-bold text-indigo-600 dark:text-indigo-400">
                {receiptStyle.font_size_px}px
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={8}
                max={18}
                step={1}
                value={receiptStyle.font_size_px}
                onChange={(e) =>
                  onChangeReceiptStyle((prev) => ({
                    ...prev,
                    font_size_px: Number(e.target.value)
                  }))
                }
                className="w-full accent-indigo-600 cursor-pointer"
              />
              <Input
                type="number"
                min={8}
                max={18}
                value={receiptStyle.font_size_px}
                onChange={(e) =>
                  onChangeReceiptStyle((prev) => ({
                    ...prev,
                    font_size_px: Math.min(18, Math.max(8, Number(e.target.value) || 8))
                  }))
                }
                className="w-14 h-8 text-xs text-center font-mono bg-white dark:bg-slate-900"
              />
            </div>
          </div>

          <div className="space-y-1 md:col-span-2">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Altura da Linha / Espaçamento Vertical
              </label>
              <span className="text-[11px] font-mono font-bold text-indigo-600 dark:text-indigo-400">
                {receiptStyle.line_height.toFixed(2)}x
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={1.0}
                max={1.8}
                step={0.05}
                value={receiptStyle.line_height}
                onChange={(e) =>
                  onChangeReceiptStyle((prev) => ({
                    ...prev,
                    line_height: Number(e.target.value)
                  }))
                }
                className="w-full accent-indigo-600 cursor-pointer"
              />
              <Input
                type="number"
                min={1.0}
                max={1.8}
                step={0.05}
                value={receiptStyle.line_height}
                onChange={(e) =>
                  onChangeReceiptStyle((prev) => ({
                    ...prev,
                    line_height: Math.min(1.8, Math.max(1.0, Number(e.target.value) || 1.2))
                  }))
                }
                className="w-16 h-8 text-xs text-center font-mono bg-white dark:bg-slate-900"
              />
            </div>
          </div>
        </div>

        {/* 4 Margens individuais em mm */}
        <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300">
            <Ruler className="w-3.5 h-3.5 text-emerald-600" />
            <span>Margens da Impressão (milímetros)</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {(
              [
                { key: 'margin_top_mm', label: 'Topo (mm)', max: 30 },
                { key: 'margin_bottom_mm', label: 'Rodapé (mm)', max: 30 },
                { key: 'margin_left_mm', label: 'Esquerda (mm)', max: 20 },
                { key: 'margin_right_mm', label: 'Direita (mm)', max: 20 }
              ] as const
            ).map((m) => (
              <div key={m.key} className="space-y-1">
                <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400">{m.label}</label>
                <Input
                  type="number"
                  min={0}
                  max={m.max}
                  step={0.5}
                  value={receiptStyle[m.key]}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    const clamped = Number.isFinite(parsed) ? Math.min(m.max, Math.max(0, parsed)) : 0;
                    onChangeReceiptStyle((prev) => ({
                      ...prev,
                      [m.key]: clamped
                    }));
                  }}
                  className="h-8 text-xs font-mono text-center bg-white dark:bg-slate-900"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 2. Construtor de Campos, Ordem e Alinhamento por Via */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
              <LayoutGrid className="w-3.5 h-3.5 text-purple-500" />
              <span>Conteúdo &amp; Posicionamento Manual por Via</span>
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Escolha os campos, reordene os blocos (arraste ou use ↑↓) e defina o alinhamento individual.
            </p>
          </div>
        </div>

        {/* Selector Tabs: 1ª Via vs 2ª Via */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
          {([1, 2] as const).map((copyNum) => {
            const cfg = copyNum === 1 ? copy1Config : copy2Config;
            const isSelected = activeCopyTab === copyNum;
            const activeCount = countActiveCopyFields(cfg);
            return (
              <button
                key={copyNum}
                type="button"
                onClick={() => onChangeCopyTab(copyNum)}
                className={`px-3 py-2 rounded-lg text-left transition-all border ${
                  isSelected
                    ? 'bg-white dark:bg-slate-900 border-emerald-500 shadow-sm text-emerald-700 dark:text-emerald-300'
                    : 'bg-transparent border-transparent text-slate-600 dark:text-slate-400 hover:bg-white/60 dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">
                    {copyNum === 1 ? '1ª Via (Cliente)' : '2ª Via (Empresa / Controle)'}
                  </span>
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                    {activeCount}/21 campos
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 truncate mt-0.5">
                  {copyNum === 1
                    ? 'Entregue ao cliente na entrada ou retirada'
                    : 'Fica na bancada, arquivo ou envelope'}
                </p>
              </button>
            );
          })}
        </div>

        {/* Quick Actions Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const source = activeCopyTab === 1 ? copy2Config : copy1Config;
                onChangeCopyConfig(activeCopyTab, () => ({
                  ...source,
                  section_order: [...normalizeReceiptSectionOrder(source.section_order)],
                  section_align: { ...(source.section_align || DEFAULT_RECEIPT_SECTION_ALIGN) },
                  custom_title: undefined
                }));
                toast.info(`Configuração copiada da ${activeCopyTab === 1 ? '2ª' : '1ª'} via!`);
              }}
              className="h-7 text-[11px] font-semibold gap-1 rounded-lg bg-white dark:bg-slate-900"
            >
              <Copy className="w-3 h-3 text-indigo-500" />
              <span>Copiar da {activeCopyTab === 1 ? '2ª' : '1ª'} Via</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                onChangeCopyConfig(activeCopyTab, (prev) =>
                  buildFullReceiptCopyConfig({
                    custom_title: prev.custom_title,
                    section_order: prev.section_order,
                    section_align: prev.section_align
                  })
                );
              }}
              className="h-7 text-[11px] font-semibold gap-1 rounded-lg bg-white dark:bg-slate-900"
            >
              <CheckSquare className="w-3 h-3 text-emerald-500" />
              <span>Marcar Completa</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                onChangeCopyConfig(activeCopyTab, (prev) =>
                  buildCompactReceiptCopyConfig({
                    custom_title: prev.custom_title,
                    section_order: prev.section_order,
                    section_align: prev.section_align
                  })
                );
              }}
              className="h-7 text-[11px] font-semibold gap-1 rounded-lg bg-white dark:bg-slate-900"
            >
              <Sparkles className="w-3 h-3 text-amber-500" />
              <span>Modo Resumido</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                onChangeCopyConfig(activeCopyTab, (prev) => ({
                  ...prev,
                  section_order: [...DEFAULT_RECEIPT_SECTION_ORDER],
                  section_align: { ...DEFAULT_RECEIPT_SECTION_ALIGN }
                }));
                toast.info('Ordem e alinhamento dos blocos restaurados!');
              }}
              className="h-7 text-[11px] font-semibold gap-1 rounded-lg bg-white dark:bg-slate-900"
            >
              <MoveVertical className="w-3 h-3 text-slate-500" />
              <span>Ordem Padrão</span>
            </Button>
          </div>
        </div>

        {/* Custom Label Input */}
        <div className="space-y-1">
          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
            Rótulo / Título Personalizado no Topo da {activeCopyTab}ª Via (Opcional)
          </label>
          <Input
            placeholder={activeCopyTab === 1 ? 'Padrão: 1ª VIA - CLIENTE' : 'Padrão: 2ª VIA - EMPRESA / OFICINA'}
            value={activeCfg.custom_title || ''}
            onChange={(e) => {
              const val = e.target.value;
              onChangeCopyConfig(activeCopyTab, (prev) => ({ ...prev, custom_title: val }));
            }}
            className="h-8 text-xs font-medium bg-white dark:bg-slate-900"
          />
        </div>

        {/* Draggable Ordered Blocks List */}
        <div className="space-y-2">
          {orderedSections.map((sectionId, idx) => {
            const meta = RECEIPT_SECTION_META[sectionId];
            const enabled = isReceiptSectionEnabled(activeCfg, sectionId);
            const align = resolveReceiptSectionAlign(activeCfg, sectionId);
            const activeSubfields = meta.fields.filter((f) => Boolean(activeCfg[f.key])).length;
            const isExpanded = Boolean(expandedSections[sectionId]) || selectedSectionId === sectionId;
            const isDragging = draggingId === sectionId;
            const isDragOver = dragOverId === sectionId && draggingId !== sectionId;

            return (
              <div
                key={sectionId}
                draggable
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
                    handleReorder(fromId, sectionId);
                  }
                }}
                onDragEnd={() => {
                  setDraggingId(null);
                  setDragOverId(null);
                }}
                className={`rounded-xl border transition-all ${
                  isDragging
                    ? 'opacity-50 border-indigo-400 bg-indigo-50/40 dark:bg-indigo-950/30'
                    : isDragOver
                      ? 'border-indigo-500 ring-2 ring-indigo-400 bg-indigo-50/60 dark:bg-indigo-950/40'
                      : selectedSectionId === sectionId
                        ? 'border-indigo-400 bg-indigo-50/30 dark:bg-indigo-950/20'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                }`}
              >
                {/* Header Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span
                      title="Arraste para reordenar"
                      className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-indigo-600 p-0.5"
                    >
                      <GripVertical className="w-4 h-4" />
                    </span>

                    <div className="flex flex-col">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleStepMove(sectionId, 'up')}
                        title="Mover para cima"
                        className="text-slate-400 hover:text-indigo-600 disabled:opacity-25 leading-none"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === orderedSections.length - 1}
                        onClick={() => handleStepMove(sectionId, 'down')}
                        title="Mover para baixo"
                        className="text-slate-400 hover:text-indigo-600 disabled:opacity-25 leading-none"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {!meta.alwaysVisible && (
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) => {
                          onChangeCopyConfig(activeCopyTab, (prev) =>
                            toggleReceiptSectionEnabled(prev, sectionId, e.target.checked)
                          );
                        }}
                        className="w-4 h-4 rounded accent-emerald-600 cursor-pointer shrink-0"
                        title="Ativar / desativar este bloco"
                      />
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onSelectSection(sectionId);
                        if (meta.fields.length > 0) toggleExpand(sectionId);
                      }}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`text-xs font-bold ${enabled ? 'text-slate-800 dark:text-slate-100' : 'text-slate-400 line-through'}`}>
                          {idx + 1}. {meta.label}
                        </span>
                        {meta.fields.length > 0 && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                            {activeSubfields}/{meta.fields.length}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-500 truncate">{meta.description}</p>
                    </button>
                  </div>

                  {/* Right Controls: Align + Expand */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
                      {(
                        [
                          { val: 'left', Icon: AlignLeft, title: 'Alinhar à esquerda' },
                          { val: 'center', Icon: AlignCenter, title: 'Centralizar' },
                          { val: 'right', Icon: AlignRight, title: 'Alinhar à direita' }
                        ] as const
                      ).map(({ val, Icon, title }) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => handleSetAlign(sectionId, val)}
                          title={title}
                          className={`p-1 rounded-md transition-colors ${
                            align === val
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          <Icon className="w-3 h-3" />
                        </button>
                      ))}
                    </div>

                    {meta.fields.length > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(sectionId)}
                        className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <span>Campos</span>
                        {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                      </button>
                    )}
                  </div>
                </div>

                {/* Expanded Individual Fields */}
                {meta.fields.length > 0 && isExpanded && (
                  <div className="px-3 pb-3 pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-1.5 bg-slate-50/50 dark:bg-slate-950/30 rounded-b-xl">
                    {meta.fields.map((field) => {
                      const isChecked = Boolean(activeCfg[field.key]);
                      return (
                        <label
                          key={field.key}
                          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors ${
                            isChecked
                              ? 'border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100'
                              : 'border-slate-200/70 dark:border-slate-800 bg-slate-100/50 dark:bg-slate-900/40 text-slate-400'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              onChangeCopyConfig(activeCopyTab, (prev) => ({
                                ...prev,
                                [field.key]: checked
                              }));
                            }}
                            className="w-3.5 h-3.5 rounded accent-emerald-600 shrink-0"
                          />
                          <span className="text-[11px] font-medium leading-tight">{field.label}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

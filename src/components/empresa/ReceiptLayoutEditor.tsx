'use client';

import React, { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bold,
  CheckSquare,
  Columns2,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  LayoutGrid,
  Minus,
  Plus,
  RotateCcw,
  Ruler,
  Sliders,
  Sparkles,
  SplitSquareVertical,
  Type
} from 'lucide-react';
import {
  ReceiptCopyConfig,
  ReceiptElementId,
  ReceiptFontFamily,
  ReceiptLayoutElement,
  ReceiptLayoutRow,
  ReceiptSectionAlign,
  ReceiptStyleConfig
} from '@/types';
import {
  DEFAULT_RECEIPT_SECTION_ALIGN,
  DEFAULT_RECEIPT_SECTION_ORDER,
  DEFAULT_RECEIPT_STYLE_CONFIG,
  RECEIPT_ELEMENT_META,
  RECEIPT_FONT_OPTIONS,
  buildDefaultReceiptLayoutRows,
  buildSideBySideCompactLayoutRows,
  mergeElementWithAdjacentRow,
  moveElementHorizontally,
  moveElementToRow,
  moveRowByStep,
  normalizeReceiptSectionOrder,
  resetRowColumnWidths,
  resizeAdjacentRowElements,
  resizeRowElementWidth,
  resolveReceiptLayoutRows,
  resolveRowColumnWidths,
  splitElementToOwnRow,
  syncLegacyFlagsFromLayoutRows,
  toggleRowDivider,
  updateReceiptElement
} from '@/lib/receipt-layout';
import { buildFullReceiptCopyConfig } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import type { DropPlacement } from '@/components/impressao/ReceiptCopyRenderer';

interface ReceiptLayoutEditorProps {
  activeCopyTab: 1 | 2;
  onChangeCopyTab: (tab: 1 | 2) => void;
  copy1Config: ReceiptCopyConfig;
  copy2Config: ReceiptCopyConfig;
  onChangeCopyConfig: (copyNumber: 1 | 2, updater: (prev: ReceiptCopyConfig) => ReceiptCopyConfig) => void;
  receiptStyle: ReceiptStyleConfig;
  onChangeReceiptStyle: (updater: (prev: ReceiptStyleConfig) => ReceiptStyleConfig) => void;
  selectedElementId: ReceiptElementId | null;
  onSelectElement: (elementId: ReceiptElementId | null) => void;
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
  selectedElementId,
  onSelectElement,
  countActiveCopyFields,
  toast
}: ReceiptLayoutEditorProps) {
  const [draggingElId, setDraggingElId] = useState<ReceiptElementId | null>(null);
  const [dropState, setDropState] = useState<{
    rowId: string;
    elementId?: ReceiptElementId;
    placement: DropPlacement;
  } | null>(null);

  const activeCfg = activeCopyTab === 1 ? copy1Config : copy2Config;
  const rows = resolveReceiptLayoutRows(activeCfg);

  const applyRows = (nextRows: ReceiptLayoutRow[]) => {
    onChangeCopyConfig(activeCopyTab, (prev) => syncLegacyFlagsFromLayoutRows(prev, nextRows));
  };

  // Locate selected element & its row
  let selectedEl: ReceiptLayoutElement | null = null;
  let selectedRowIdx = -1;
  let selectedElIdx = -1;
  if (selectedElementId) {
    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const eIdx = rows[rIdx].elements.findIndex((e) => e.id === selectedElementId);
      if (eIdx !== -1) {
        selectedEl = rows[rIdx].elements[eIdx];
        selectedRowIdx = rIdx;
        selectedElIdx = eIdx;
        break;
      }
    }
  }
  const selectedRow = selectedRowIdx >= 0 ? rows[selectedRowIdx] : null;

  const hiddenElements: ReceiptLayoutElement[] = [];
  for (const r of rows) {
    for (const el of r.elements) {
      if (!el.enabled) hiddenElements.push(el);
    }
  }

  return (
    <div className="space-y-4">
      {/* 1. Fonte Única, Tamanho Base & Margens (mm) */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5 text-indigo-500" />
              <span>Tipografia Base &amp; Margens do Papel (mm)</span>
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Fonte única do cupom, tamanho padrão e margens (cada elemento também pode ter seu próprio tamanho em px).
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onChangeReceiptStyle(() => ({ ...DEFAULT_RECEIPT_STYLE_CONFIG }));
              toast.info('Fonte base e margens restauradas para o padrão térmico.');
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
              Fonte Única do Cupom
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
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Tamanho Padrão</label>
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

      {/* 2. Grade Livre Elemento-por-Elemento (Vertical & Horizontal) */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
        <div>
          <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
            <LayoutGrid className="w-3.5 h-3.5 text-purple-500" />
            <span>Montagem Livre por Elemento (Vertical &amp; Lado a Lado)</span>
          </h4>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Clique em qualquer campo para definir seu tamanho individual (px), negrito, alinhamento e colocá-lo acima, abaixo ou lado a lado com outro campo.
          </p>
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
                    {activeCount}/21 opções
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

        {/* Quick Layout Presets */}
        <div className="flex flex-wrap items-center gap-1.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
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
                layout_rows: source.layout_rows ? JSON.parse(JSON.stringify(source.layout_rows)) : undefined,
                custom_title: undefined
              }));
              toast.info(`Layout copiado da ${activeCopyTab === 1 ? '2ª' : '1ª'} via!`);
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
              const base = buildFullReceiptCopyConfig({
                custom_title: activeCfg.custom_title,
                section_order: [...DEFAULT_RECEIPT_SECTION_ORDER],
                section_align: { ...DEFAULT_RECEIPT_SECTION_ALIGN }
              });
              const defaultRows = buildDefaultReceiptLayoutRows(base);
              onChangeCopyConfig(activeCopyTab, () => syncLegacyFlagsFromLayoutRows(base, defaultRows));
              toast.info('Layout padrão completo restaurado!');
            }}
            className="h-7 text-[11px] font-semibold gap-1 rounded-lg bg-white dark:bg-slate-900"
          >
            <CheckSquare className="w-3 h-3 text-emerald-500" />
            <span>Padrão Completo</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const compactRows = buildSideBySideCompactLayoutRows(activeCfg);
              applyRows(compactRows);
              toast.info('Layout compacto com campos lado a lado aplicado!');
            }}
            className="h-7 text-[11px] font-semibold gap-1 rounded-lg bg-white dark:bg-slate-900"
          >
            <Sparkles className="w-3 h-3 text-amber-500" />
            <span>Compacto Lado a Lado</span>
          </Button>
        </div>

        {/* Custom Label Input */}
        <div className="space-y-1">
          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
            Rótulo / Título Personalizado na Faixa da {activeCopyTab}ª Via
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

        {/* Inspetor do Elemento Selecionado */}
        {selectedEl && selectedRow && (
          <div className="p-3.5 rounded-xl border-2 border-indigo-400 dark:border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/30 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <div>
                  <span className="text-xs font-bold text-indigo-950 dark:text-indigo-100">
                    {RECEIPT_ELEMENT_META[selectedEl.id].label}
                  </span>
                  <span className="ml-2 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-200/70 dark:bg-indigo-900 text-indigo-800 dark:text-indigo-200">
                    {RECEIPT_ELEMENT_META[selectedEl.id].category}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyRows(updateReceiptElement(rows, selectedEl.id, { enabled: !selectedEl.enabled }))}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                    selectedEl.enabled
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {selectedEl.enabled ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  <span>{selectedEl.enabled ? 'Visível' : 'Oculto'}</span>
                </button>
              </div>
            </div>

            {/* Tamanho da Fonte Individual + Estilo + Alinhamento */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-indigo-200/70 dark:border-indigo-800/60">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Tamanho da Fonte deste Campo
                  </label>
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] font-mono font-bold text-indigo-700 dark:text-indigo-300">
                      {selectedEl.font_size_px ? `${selectedEl.font_size_px}px` : `Global (${receiptStyle.font_size_px}px)`}
                    </span>
                    {selectedEl.font_size_px !== undefined && (
                      <button
                        type="button"
                        onClick={() => applyRows(updateReceiptElement(rows, selectedEl.id, { font_size_px: undefined }))}
                        className="text-[10px] underline text-slate-500 hover:text-indigo-600"
                      >
                        Global
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const cur = selectedEl.font_size_px ?? receiptStyle.font_size_px;
                      applyRows(updateReceiptElement(rows, selectedEl.id, { font_size_px: Math.max(7, cur - 1) }));
                    }}
                    className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="range"
                    min={7}
                    max={26}
                    step={1}
                    value={selectedEl.font_size_px ?? receiptStyle.font_size_px}
                    onChange={(e) =>
                      applyRows(
                        updateReceiptElement(rows, selectedEl.id, { font_size_px: Number(e.target.value) })
                      )
                    }
                    className="w-full accent-indigo-600 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const cur = selectedEl.font_size_px ?? receiptStyle.font_size_px;
                      applyRows(updateReceiptElement(rows, selectedEl.id, { font_size_px: Math.min(26, cur + 1) }));
                    }}
                    className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 block">
                  Estilo &amp; Alinhamento
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyRows(updateReceiptElement(rows, selectedEl.id, { bold: !selectedEl.bold }))}
                    title="Negrito"
                    className={`px-2 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 ${
                      selectedEl.bold
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    <Bold className="w-3 h-3" />
                    <span>Negrito</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      applyRows(updateReceiptElement(rows, selectedEl.id, { uppercase: !selectedEl.uppercase }))
                    }
                    title="MAIÚSCULAS"
                    className={`px-2 py-1 rounded-lg border text-[11px] font-bold ${
                      selectedEl.uppercase
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    AA
                  </button>

                  <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
                    {(
                      [
                        { val: 'left', Icon: AlignLeft, title: 'Esquerda' },
                        { val: 'center', Icon: AlignCenter, title: 'Centro' },
                        { val: 'right', Icon: AlignRight, title: 'Direita' }
                      ] as const
                    ).map(({ val, Icon, title }) => (
                      <button
                        key={val}
                        type="button"
                        title={title}
                        onClick={() =>
                          applyRows(updateReceiptElement(rows, selectedEl.id, { align: val as ReceiptSectionAlign }))
                        }
                        className={`p-1 rounded ${
                          selectedEl.align === val
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Posicionamento Vertical & Horizontal (Lado a Lado) */}
            <div className="pt-2 border-t border-indigo-200/70 dark:border-indigo-800/60 flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={selectedRowIdx <= 0}
                onClick={() => applyRows(moveRowByStep(rows, selectedRow.id, 'up'))}
                className="h-7 text-[11px] font-semibold gap-1 rounded-lg bg-white dark:bg-slate-900"
              >
                <ArrowUp className="w-3 h-3" />
                <span>Subir</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={selectedRowIdx < 0 || selectedRowIdx >= rows.length - 1}
                onClick={() => applyRows(moveRowByStep(rows, selectedRow.id, 'down'))}
                className="h-7 text-[11px] font-semibold gap-1 rounded-lg bg-white dark:bg-slate-900"
              >
                <ArrowDown className="w-3 h-3" />
                <span>Descer</span>
              </Button>

              {selectedRow.elements.length === 1 && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={selectedRowIdx <= 0 || rows[selectedRowIdx - 1]?.elements.length >= 3}
                    onClick={() => applyRows(mergeElementWithAdjacentRow(rows, selectedEl.id, 'up'))}
                    className="h-7 text-[11px] font-semibold gap-1 rounded-lg bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800"
                    title="Colocar este campo ao lado do campo da linha de cima"
                  >
                    <Columns2 className="w-3 h-3" />
                    <span>Juntar na Linha de Cima (Lado a Lado)</span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={selectedRowIdx >= rows.length - 1 || rows[selectedRowIdx + 1]?.elements.length >= 3}
                    onClick={() => applyRows(mergeElementWithAdjacentRow(rows, selectedEl.id, 'down'))}
                    className="h-7 text-[11px] font-semibold gap-1 rounded-lg bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800"
                    title="Colocar este campo ao lado do campo da linha de baixo"
                  >
                    <Columns2 className="w-3 h-3" />
                    <span>Juntar na Linha de Baixo</span>
                  </Button>
                </>
              )}

              {selectedRow.elements.length > 1 && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={selectedElIdx <= 0}
                    onClick={() => applyRows(moveElementHorizontally(rows, selectedEl.id, 'left'))}
                    className="h-7 text-[11px] font-semibold gap-1 rounded-lg bg-white dark:bg-slate-900"
                  >
                    <ArrowLeft className="w-3 h-3" />
                    <span>Esq.</span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={selectedElIdx >= selectedRow.elements.length - 1}
                    onClick={() => applyRows(moveElementHorizontally(rows, selectedEl.id, 'right'))}
                    className="h-7 text-[11px] font-semibold gap-1 rounded-lg bg-white dark:bg-slate-900"
                  >
                    <span>Dir.</span>
                    <ArrowRight className="w-3 h-3" />
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => applyRows(splitElementToOwnRow(rows, selectedEl.id))}
                    className="h-7 text-[11px] font-semibold gap-1 rounded-lg bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300"
                    title="Colocar em linha própria separada abaixo"
                  >
                    <SplitSquareVertical className="w-3 h-3" />
                    <span>Separar p/ Própria Linha</span>
                  </Button>
                </>
              )}

              <button
                type="button"
                onClick={() => applyRows(toggleRowDivider(rows, selectedRow.id))}
                className={`px-2 py-1 rounded-lg border text-[10px] font-bold ${
                  selectedRow.divider_bottom
                    ? 'bg-slate-800 text-white border-slate-800 dark:bg-slate-200 dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                }`}
              >
                {selectedRow.divider_bottom ? '✓ Linha pontilhada abaixo' : '+ Linha pontilhada abaixo'}
              </button>
            </div>

            {/* Largura Exata (% + Arrastar Barra Divisória) para Campos Lado a Lado */}
            {(() => {
              const enabledInRow = selectedRow.elements.filter((e) => e.enabled);
              const selEnabledIdx = enabledInRow.findIndex((e) => e.id === selectedEl.id);
              if (enabledInRow.length < 2 || selEnabledIdx === -1) return null;

              const colWidths = resolveRowColumnWidths(enabledInRow);
              const currentPct = colWidths[selEnabledIdx];
              const maxPct = 100 - 15 * (enabledInRow.length - 1);

              return (
                <div className="pt-2.5 border-t border-indigo-200/70 dark:border-indigo-800/60 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                      Largura na Linha: <span className="text-indigo-600 dark:text-indigo-400">{RECEIPT_ELEMENT_META[selectedEl.id].shortLabel} ({currentPct}%)</span>
                    </label>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => applyRows(resizeRowElementWidth(rows, selectedEl.id, currentPct - 5))}
                        className="p-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100"
                        title="Diminuir 5%"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <Input
                        type="number"
                        min={15}
                        max={maxPct}
                        value={currentPct}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed)) {
                            applyRows(resizeRowElementWidth(rows, selectedEl.id, parsed));
                          }
                        }}
                        className="w-16 h-7 text-xs font-mono font-bold text-center bg-white dark:bg-slate-900"
                      />
                      <span className="text-[11px] font-mono font-bold text-slate-500">%</span>
                      <button
                        type="button"
                        onClick={() => applyRows(resizeRowElementWidth(rows, selectedEl.id, currentPct + 5))}
                        className="p-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100"
                        title="Aumentar 5%"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Slider contínuo */}
                  <input
                    type="range"
                    min={15}
                    max={maxPct}
                    step={1}
                    value={currentPct}
                    onChange={(e) => applyRows(resizeRowElementWidth(rows, selectedEl.id, Number(e.target.value)))}
                    className="w-full accent-indigo-600 cursor-pointer"
                  />

                  {/* Barra Proporcional Interativa (Arraste entre as colunas) */}
                  <div className="space-y-1">
                    <p className="text-[10px] text-slate-500">
                      Arraste a divisória verde abaixo ou digite a porcentagem:
                    </p>
                    <div className="relative flex h-7 w-full rounded-lg overflow-hidden border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 select-none">
                      {enabledInRow.map((colEl, cIdx) => {
                        const w = colWidths[cIdx];
                        const isSelCol = colEl.id === selectedEl.id;
                        return (
                          <div
                            key={colEl.id}
                            onClick={() => onSelectElement(colEl.id)}
                            style={{ width: `${w}%` }}
                            className={`flex items-center justify-center px-1.5 text-[10px] font-bold truncate cursor-pointer transition-colors border-r last:border-r-0 border-slate-300/70 dark:border-slate-700 ${
                              isSelCol
                                ? 'bg-indigo-600 text-white'
                                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                            }`}
                          >
                            <span className="truncate">{RECEIPT_ELEMENT_META[colEl.id].shortLabel}</span>
                            <span className="ml-1 font-mono opacity-90">{w}%</span>
                          </div>
                        );
                      })}

                      {enabledInRow.slice(0, -1).map((leftEl, dIdx) => {
                        const rightEl = enabledInRow[dIdx + 1];
                        const cumulativePct = colWidths.slice(0, dIdx + 1).reduce((a, b) => a + b, 0);
                        return (
                          <div
                            key={`bar-handle-${dIdx}`}
                            role="separator"
                            title="Arraste para redimensionar as colunas"
                            onPointerDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const container = e.currentTarget.parentElement;
                              const totalW = container?.getBoundingClientRect().width || 300;
                              const startX = e.clientX;
                              const startLeft = colWidths[dIdx];
                              const pairTotal = startLeft + colWidths[dIdx + 1];

                              const onMove = (ev: PointerEvent) => {
                                const deltaPct = ((ev.clientX - startX) / Math.max(120, totalW)) * 100;
                                const nextLeft = Math.min(
                                  pairTotal - 15,
                                  Math.max(15, Math.round(startLeft + deltaPct))
                                );
                                applyRows(
                                  resizeAdjacentRowElements(
                                    rows,
                                    selectedRow.id,
                                    leftEl.id,
                                    rightEl.id,
                                    nextLeft
                                  )
                                );
                              };

                              const onUp = () => {
                                window.removeEventListener('pointermove', onMove);
                                window.removeEventListener('pointerup', onUp);
                              };

                              window.addEventListener('pointermove', onMove);
                              window.addEventListener('pointerup', onUp);
                            }}
                            style={{ left: `calc(${cumulativePct}% - 5px)` }}
                            className="absolute inset-y-0 w-[10px] z-20 cursor-col-resize flex items-center justify-center touch-none"
                          >
                            <div className="w-[3px] h-5 rounded-full bg-emerald-500 shadow-xs" />
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Quick presets */}
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10px] font-bold text-slate-500 mr-1">Atalhos:</span>
                    {enabledInRow.length === 2 &&
                      ([
                        { label: '30 / 70', val: 30 },
                        { label: '35 / 65', val: 35 },
                        { label: '40 / 60', val: 40 },
                        { label: '50 / 50', val: 50 },
                        { label: '65 / 35', val: 65 }
                      ] as const).map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            applyRows(
                              resizeAdjacentRowElements(
                                rows,
                                selectedRow.id,
                                enabledInRow[0].id,
                                enabledInRow[1].id,
                                preset.val
                              )
                            )
                          }
                          className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                            colWidths[0] === preset.val
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-indigo-400'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={() => applyRows(resetRowColumnWidths(rows, selectedRow.id))}
                      className="px-2 py-0.5 rounded text-[10px] font-semibold border bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-indigo-400 ml-auto"
                    >
                      Igualar (Auto)
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Subcampos internos de Itens quando items_list selecionado */}
            {selectedEl.id === 'items_list' && (
              <div className="pt-2 border-t border-indigo-200/70 dark:border-indigo-800/60 space-y-1.5">
                <p className="text-[10px] font-bold uppercase text-indigo-800 dark:text-indigo-200">
                  Detalhes exibidos dentro de cada item da OS:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {(
                    [
                      { key: 'show_item_serial', label: 'Nº de Série / Etiqueta / SKU' },
                      { key: 'show_item_services', label: 'Serviços Executados por Item' },
                      { key: 'show_reported_issue', label: 'Defeito / Relato do Cliente' },
                      { key: 'show_checklist', label: 'Checklist de Conferência' },
                      { key: 'show_accessories', label: 'Acessórios Recebidos' },
                      { key: 'show_prices', label: 'Preços dos Itens & Serviços' }
                    ] as const
                  ).map((sub) => {
                    const checked = Boolean(activeCfg[sub.key]);
                    return (
                      <label
                        key={sub.key}
                        className="flex items-center gap-2 px-2 py-1 rounded-lg border border-indigo-200/70 dark:border-indigo-800 bg-white dark:bg-slate-900 cursor-pointer text-[11px]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            onChangeCopyConfig(activeCopyTab, (prev) => ({
                              ...prev,
                              [sub.key]: e.target.checked
                            }))
                          }
                          className="accent-indigo-600"
                        />
                        <span>{sub.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Mapa Visual de Linhas & Colunas (Drag Vertical & Horizontal) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
            <span>Estrutura da Bobina (Linhas Visíveis)</span>
            <span>Arraste para cima/baixo ou para a lateral de outro item</span>
          </div>

          {rows.map((row, rowIdx) => {
            const visibleEls = row.elements.filter((e) => e.enabled);
            if (visibleEls.length === 0) return null;

            return (
              <div
                key={row.id}
                className={`rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5 space-y-1 ${
                  row.divider_bottom ? 'border-b-2 border-b-slate-400 dark:border-b-slate-500' : ''
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <div className="flex flex-col shrink-0 px-0.5">
                    <button
                      type="button"
                      disabled={rowIdx === 0}
                      onClick={() => applyRows(moveRowByStep(rows, row.id, 'up'))}
                      className="text-slate-400 hover:text-indigo-600 disabled:opacity-20 leading-none"
                      title="Mover linha para cima"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={rowIdx === rows.length - 1}
                      onClick={() => applyRows(moveRowByStep(rows, row.id, 'down'))}
                      className="text-slate-400 hover:text-indigo-600 disabled:opacity-20 leading-none"
                      title="Mover linha para baixo"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Chips horizontais da linha */}
                  <div className="flex flex-wrap sm:flex-nowrap items-stretch gap-1.5 flex-1 min-w-0">
                    {(() => {
                      const chipWidths = resolveRowColumnWidths(visibleEls);
                      return visibleEls.map((el, elIdx) => {
                      const meta = RECEIPT_ELEMENT_META[el.id];
                      const isSelected = selectedElementId === el.id;
                      const isDragging = draggingElId === el.id;
                      const isTarget = dropState?.elementId === el.id;
                      const canJoinSide = row.elements.length < 3 || row.elements.some((x) => x.id === draggingElId);

                      const getPlacement = (e: React.DragEvent<HTMLDivElement>): DropPlacement => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
                        const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
                        if (canJoinSide) {
                          if (relX < 0.25) return 'left';
                          if (relX > 0.75) return 'right';
                        }
                        return relY < 0.5 ? 'above' : 'below';
                      };

                      return (
                        <div
                          key={el.id}
                          style={
                            visibleEls.length > 1
                              ? { width: `${chipWidths[elIdx]}%`, flex: `0 1 ${chipWidths[elIdx]}%` }
                              : undefined
                          }
                          draggable
                          onClick={() => onSelectElement(el.id)}
                          onDragStart={(e) => {
                            setDraggingElId(el.id);
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', el.id);
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            const placement = getPlacement(e);
                            if (
                              dropState?.elementId !== el.id ||
                              dropState?.rowId !== row.id ||
                              dropState?.placement !== placement
                            ) {
                              setDropState({ rowId: row.id, elementId: el.id, placement });
                            }
                          }}
                          onDragLeave={() => {
                            if (dropState?.elementId === el.id) setDropState(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const fromId = (e.dataTransfer.getData('text/plain') as ReceiptElementId) || draggingElId;
                            const placement = getPlacement(e);
                            setDropState(null);
                            setDraggingElId(null);
                            if (fromId && fromId !== el.id) {
                              applyRows(moveElementToRow(rows, fromId, row.id, placement));
                            }
                          }}
                          onDragEnd={() => {
                            setDraggingElId(null);
                            setDropState(null);
                          }}
                          className={`relative flex-1 min-w-0 flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg border cursor-pointer transition-all ${
                            isDragging
                              ? 'opacity-40'
                              : isSelected
                                ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-950 dark:text-indigo-100 ring-1 ring-indigo-400'
                                : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 hover:border-indigo-300'
                          }`}
                        >
                          {isTarget && dropState.placement === 'above' && (
                            <div className="pointer-events-none absolute -top-1 inset-x-0 h-[3px] rounded bg-indigo-600 z-20" />
                          )}
                          {isTarget && dropState.placement === 'below' && (
                            <div className="pointer-events-none absolute -bottom-1 inset-x-0 h-[3px] rounded bg-indigo-600 z-20" />
                          )}
                          {isTarget && dropState.placement === 'left' && (
                            <div className="pointer-events-none absolute inset-y-0 -left-1 w-[4px] rounded bg-emerald-600 z-20" />
                          )}
                          {isTarget && dropState.placement === 'right' && (
                            <div className="pointer-events-none absolute inset-y-0 -right-1 w-[4px] rounded bg-emerald-600 z-20" />
                          )}

                          <div className="flex items-center gap-1.5 min-w-0">
                            <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0 cursor-grab" />
                            <span className="text-[11px] font-bold truncate">{meta.label}</span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0 text-[9px] font-mono">
                            {visibleEls.length > 1 && (
                              <span className="px-1 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-bold">
                                {chipWidths[elIdx]}%
                              </span>
                            )}
                            <span className="px-1 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                              {el.font_size_px ?? receiptStyle.font_size_px}px
                            </span>
                            {el.bold && (
                              <span className="px-1 py-0.5 rounded bg-slate-800 text-white font-sans font-bold">B</span>
                            )}
                            <span className="uppercase text-slate-400">{(el.align || meta.defaultAlign)[0]}</span>
                          </div>
                        </div>
                      );
                    });
                    })()}
                  </div>

                  {/* Quick divider toggle button */}
                  <button
                    type="button"
                    onClick={() => applyRows(toggleRowDivider(rows, row.id))}
                    title={row.divider_bottom ? 'Remover linha pontilhada abaixo' : 'Adicionar linha pontilhada abaixo'}
                    className={`shrink-0 px-1.5 py-1 rounded text-[9px] font-mono font-bold border ${
                      row.divider_bottom
                        ? 'bg-slate-800 text-white border-slate-800 dark:bg-slate-200 dark:text-slate-900'
                        : 'text-slate-400 border-transparent hover:border-slate-300'
                    }`}
                  >
                    ---
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Elementos Ocultos (Catálogo rápido para reativar em 1 clique) */}
        {hiddenElements.length > 0 && (
          <div className="p-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30 space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Campos Ocultos ({hiddenElements.length}) — clique para exibir no cupom:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {hiddenElements.map((el) => (
                <button
                  key={el.id}
                  type="button"
                  onClick={() => {
                    applyRows(updateReceiptElement(rows, el.id, { enabled: true }));
                    onSelectElement(el.id);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-700"
                >
                  <Plus className="w-3 h-3 text-emerald-600" />
                  <span>{RECEIPT_ELEMENT_META[el.id].label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Columns3, ArrowUp, ArrowDown, GripVertical, RotateCcw, Eye, EyeOff } from 'lucide-react';
import { TableColumnConfig, normalizeTableColumnConfig } from '@/lib/user-ui-preferences';

export interface ColumnDefinition {
  id: string;
  label: string;
  locked?: boolean;
}

export interface ColumnCustomizerProps {
  columns: ColumnDefinition[];
  config?: TableColumnConfig;
  defaultHidden?: string[];
  onChange: (next: TableColumnConfig) => void;
  onReset: () => void;
}

export function ColumnCustomizer({
  columns,
  config,
  defaultHidden = [],
  onChange,
  onReset
}: ColumnCustomizerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const allowedIds = columns.map(c => c.id);
  const normalized = normalizeTableColumnConfig(config, allowedIds, defaultHidden);
  const hiddenSet = new Set(normalized.hidden);
  const colMap = new Map(columns.map(c => [c.id, c]));

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen]);

  const toggleVisibility = (id: string) => {
    const def = colMap.get(id);
    if (def?.locked) return;

    const currentlyHidden = hiddenSet.has(id);
    const unlockedVisibleCount = normalized.order.filter(cid => {
      const cdef = colMap.get(cid);
      return !cdef?.locked && !hiddenSet.has(cid);
    }).length;

    if (!currentlyHidden && unlockedVisibleCount <= 1) {
      return;
    }

    const nextHidden = currentlyHidden
      ? normalized.hidden.filter(h => h !== id)
      : [...normalized.hidden, id];

    onChange({
      order: normalized.order,
      hidden: nextHidden
    });
  };

  const moveColumn = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= normalized.order.length) return;
    const copy = [...normalized.order];
    const [moved] = copy.splice(index, 1);
    copy.splice(nextIdx, 0, moved);
    onChange({
      order: copy,
      hidden: normalized.hidden
    });
  };

  const handleDropOn = (targetId: string) => {
    if (!draggedId || draggedId === targetId) return;
    const fromIdx = normalized.order.indexOf(draggedId);
    const toIdx = normalized.order.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const copy = [...normalized.order];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    setDraggedId(null);
    onChange({
      order: copy,
      hidden: normalized.hidden
    });
  };

  const visibleCount = normalized.order.filter(id => !hiddenSet.has(id)).length;
  const hiddenCount = normalized.order.length - visibleCount;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen(v => !v)}
        className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl border text-xs font-bold transition-colors shadow-2xs ${
          isOpen || hiddenCount > 0
            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500'
        }`}
        title="Escolher colunas visíveis e alterar ordem da tabela (salvo para seu usuário)"
      >
        <Columns3 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
        <span>Colunas</span>
        {hiddenCount > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-emerald-600 text-white text-[10px] font-mono">
            {visibleCount}/{normalized.order.length}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 top-full mt-2 w-72 sm:w-80 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl z-40 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Columns3 className="w-3.5 h-3.5 text-emerald-600" />
                <span>Colunas &amp; Ordem</span>
              </h4>
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                Arraste ou use as setas para reordenar
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onReset();
              }}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-emerald-600 transition-colors"
              title="Voltar ordem e visibilidade padrão"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Padrão</span>
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto space-y-1 pr-0.5">
            {normalized.order.map((id, idx) => {
              const def = colMap.get(id);
              if (!def) return null;
              const isHidden = hiddenSet.has(id);
              const isLocked = Boolean(def.locked);

              return (
                <div
                  key={id}
                  draggable
                  onDragStart={() => setDraggedId(id)}
                  onDragOver={e => e.preventDefault()}
                  onDrop={() => handleDropOn(id)}
                  onDragEnd={() => setDraggedId(null)}
                  className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl border text-xs transition-colors ${
                    draggedId === id
                      ? 'opacity-50 border-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/30'
                      : isHidden
                        ? 'border-slate-200/70 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 text-slate-400'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <GripVertical className="w-3.5 h-3.5 text-slate-400 cursor-grab shrink-0" />
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => toggleVisibility(id)}
                      className={`flex items-center gap-1.5 min-w-0 flex-1 text-left ${
                        isLocked ? 'cursor-default' : 'cursor-pointer'
                      }`}
                      title={
                        isLocked
                          ? 'Coluna fixa (sempre visível)'
                          : isHidden
                            ? 'Clique para exibir coluna'
                            : 'Clique para ocultar coluna'
                      }
                    >
                      {isHidden ? (
                        <EyeOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )}
                      <span className={`truncate font-semibold ${isHidden ? 'line-through' : ''}`}>
                        {def.label}
                      </span>
                    </button>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveColumn(idx, -1)}
                      aria-label={`Mover ${def.label} para cima`}
                      className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 disabled:cursor-not-allowed"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === normalized.order.length - 1}
                      onClick={() => moveColumn(idx, 1)}
                      aria-label={`Mover ${def.label} para baixo`}
                      className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 disabled:cursor-not-allowed"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

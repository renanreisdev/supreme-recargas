'use client';

import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface PaginationBarProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
  pageSizeOptions?: number[];
  itemLabelPlural?: string;
}

export function PaginationBar({
  currentPage,
  totalPages,
  totalItems,
  startIndex,
  endIndex,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [25, 50, 100],
  itemLabelPlural = 'registros'
}: PaginationBarProps) {
  if (totalItems === 0) return null;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/60 dark:bg-slate-950/40 text-xs no-print">
      <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
        <span>
          Mostrando <strong className="text-slate-900 dark:text-white">{startIndex}–{endIndex}</strong> de{' '}
          <strong className="text-slate-900 dark:text-white">{totalItems}</strong> {itemLabelPlural}
        </span>

        <label className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
          <span>Por página:</span>
          <select
            value={pageSize}
            onChange={e => onPageSizeChange(Number(e.target.value))}
            className="h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs font-bold outline-none focus:border-emerald-500"
          >
            {pageSizeOptions.map(opt => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center gap-2 self-end sm:self-auto">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
          className="h-8 px-2.5 text-xs rounded-xl gap-1"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Anterior</span>
        </Button>

        <span className="text-xs font-bold text-slate-700 dark:text-slate-300 px-1.5 font-mono">
          {currentPage} / {totalPages}
        </span>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(currentPage + 1)}
          className="h-8 px-2.5 text-xs rounded-xl gap-1"
        >
          <span>Próxima</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </Button>
      </div>
    </div>
  );
}

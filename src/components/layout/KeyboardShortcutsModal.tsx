'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Keyboard, RotateCcw, X, Check } from 'lucide-react';
import {
  DEFAULT_KEYBOARD_SHORTCUTS,
  SHORTCUT_DEFINITIONS,
  ShortcutActionId,
  eventToShortcutCombo,
  findShortcutConflict,
  formatShortcutForDisplay
} from '@/lib/user-ui-preferences';
import { useUserUiPreferences } from '@/lib/use-user-shortcuts';
import { useEscapeKey } from '@/lib/use-escape-key';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/lib/toast';

export interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function KeyboardShortcutsModal({ isOpen, onClose }: KeyboardShortcutsModalProps) {
  const { uiPrefs, saveUiPrefs } = useUserUiPreferences();
  const [capturingId, setCapturingId] = useState<ShortcutActionId | null>(null);

  useEscapeKey(isOpen && !capturingId, onClose);

  useEffect(() => {
    if (!isOpen || !capturingId) return;

    const handleCaptureKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setCapturingId(null);
        return;
      }

      const combo = eventToShortcutCombo({
        key: e.key,
        code: e.code,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey
      });

      if (!combo) {
        toast.info('Use uma combinação com Ctrl, Alt ou tecla de função F1-F12.');
        return;
      }

      const conflict = findShortcutConflict(uiPrefs.shortcuts, capturingId, combo);
      if (conflict) {
        const conflictDef = SHORTCUT_DEFINITIONS.find(d => d.id === conflict);
        toast.warning(
          `O atalho "${formatShortcutForDisplay(combo)}" já está em uso por "${conflictDef?.label || conflict}".`
        );
        return;
      }

      saveUiPrefs({
        shortcuts: {
          [capturingId]: combo
        }
      });
      toast.success(`Atalho atualizado para ${formatShortcutForDisplay(combo)}!`);
      setCapturingId(null);
    };

    window.addEventListener('keydown', handleCaptureKeyDown, true);
    return () => window.removeEventListener('keydown', handleCaptureKeyDown, true);
  }, [isOpen, capturingId, uiPrefs.shortcuts, saveUiPrefs]);

  if (!isOpen || typeof document === 'undefined') return null;

  const categories: Array<'Geral' | 'Nova OS' | 'Bancada Técnica'> = [
    'Geral',
    'Nova OS',
    'Bancada Técnica'
  ];

  const handleRestoreDefaults = () => {
    saveUiPrefs({ shortcuts: { ...DEFAULT_KEYBOARD_SHORTCUTS } });
    setCapturingId(null);
    toast.success('Todos os atalhos foram restaurados para o padrão!');
  };

  return createPortal(
    <div
      data-shortcuts-modal="true"
      onClick={() => {
        if (!capturingId) onClose();
      }}
      className="fixed inset-0 z-[90] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh] animate-in zoom-in-95 duration-150"
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-950/40 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
              <Keyboard className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">
                Meus Atalhos de Teclado
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Personalize as teclas de atalho ao seu gosto (salvo apenas para o seu usuário).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar atalhos"
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {categories.map(cat => {
            const defs = SHORTCUT_DEFINITIONS.filter(d => d.category === cat);
            return (
              <div key={cat} className="space-y-2">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                  {cat}
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-950/40">
                  {defs.map(def => {
                    const isCapturing = capturingId === def.id;
                    const currentCombo = uiPrefs.shortcuts[def.id] ?? DEFAULT_KEYBOARD_SHORTCUTS[def.id];
                    return (
                      <div
                        key={def.id}
                        className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                          isCapturing ? 'bg-emerald-50/80 dark:bg-emerald-950/30' : 'hover:bg-slate-50/70 dark:hover:bg-slate-900/50'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-xs font-bold text-slate-900 dark:text-white">
                            {def.label}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {def.description}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isCapturing ? (
                            <>
                              <Badge className="bg-emerald-600 text-white text-[11px] font-mono px-2.5 py-1 animate-pulse">
                                Pressione a tecla...
                              </Badge>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setCapturingId(null)}
                                className="h-8 text-[11px] rounded-xl px-2.5"
                              >
                                Cancelar
                              </Button>
                            </>
                          ) : (
                            <>
                              <kbd className="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-xs font-bold text-slate-800 dark:text-slate-100 min-w-[92px] text-center shadow-2xs">
                                {formatShortcutForDisplay(currentCombo)}
                              </kbd>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setCapturingId(def.id)}
                                className="h-8 text-[11px] font-bold rounded-xl px-3 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-300"
                              >
                                Alterar
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRestoreDefaults}
            className="h-9 text-xs font-bold rounded-xl gap-1.5 text-slate-600 dark:text-slate-300"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restaurar Padrões</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onClose}
            className="h-9 text-xs font-bold rounded-xl px-4 bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Concluir</span>
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

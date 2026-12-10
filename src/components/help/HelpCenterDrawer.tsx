'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  HelpCircle,
  Search,
  X,
  Play,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Sparkles,
  BookOpen,
  Lightbulb,
  RotateCcw
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  TutorialGuide,
  getTutorialsForRoute,
  getTutorialById,
  getCompletedTutorialIds,
  markTutorialCompleted,
  resetTutorialProgress,
  sanitizeSafeUrl
} from '@/lib/tutorials';
import type { Profile } from '@/types';

interface HelpCenterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  pathname: string | null;
  currentUser: Profile | null;
  hasPermission: (perm: string) => boolean;
  initialTutorialId?: string | null;
  onStartInteractiveTour: (guide: TutorialGuide) => void;
}

const CATEGORY_LABELS: Record<TutorialGuide['category'], { label: string; badgeClass: string }> = {
  GERAL: {
    label: 'Geral',
    badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
  },
  ATENDIMENTO: {
    label: 'Balcão & OS',
    badgeClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
  },
  BANCADA: {
    label: 'Bancada',
    badgeClass: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
  },
  FINANCEIRO: {
    label: 'Caixa & Entrega',
    badgeClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
  },
  CONFIGURACAO: {
    label: 'Configuração',
    badgeClass: 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300'
  }
};

export function HelpCenterDrawer({
  isOpen,
  onClose,
  pathname,
  currentUser,
  hasPermission,
  initialTutorialId,
  onStartInteractiveTour
}: HelpCenterDrawerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGuideId, setSelectedGuideId] = useState<string | null>(null);
  const [completedIds, setCompletedIds] = useState<string[]>([]);

  useEffect(() => {
    if (isOpen && currentUser?.id) {
      setCompletedIds(getCompletedTutorialIds(currentUser.id));
    }
  }, [isOpen, currentUser?.id]);

  useEffect(() => {
    if (isOpen && initialTutorialId) {
      setSelectedGuideId(initialTutorialId);
    } else if (!isOpen) {
      setSelectedGuideId(null);
      setSearchQuery('');
    }
  }, [isOpen, initialTutorialId]);

  const { contextual, others } = useMemo(
    () => getTutorialsForRoute(pathname, currentUser, hasPermission),
    [pathname, currentUser, hasPermission]
  );

  const selectedGuide = useMemo(
    () => (selectedGuideId ? getTutorialById(selectedGuideId) || null : null),
    [selectedGuideId]
  );

  const filterList = (list: TutorialGuide[]) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (g) =>
        g.title.toLowerCase().includes(q) ||
        g.shortDescription.toLowerCase().includes(q) ||
        g.steps.some(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            s.description.toLowerCase().includes(q)
        )
    );
  };

  const filteredContextual = useMemo(() => filterList(contextual), [contextual, searchQuery]);
  const filteredOthers = useMemo(() => filterList(others), [others, searchQuery]);

  if (!isOpen) return null;

  const handleMarkDone = (guideId: string) => {
    if (!currentUser?.id) return;
    setCompletedIds(markTutorialCompleted(currentUser.id, guideId));
  };

  const handleResetProgress = () => {
    if (!currentUser?.id) return;
    resetTutorialProgress(currentUser.id);
    setCompletedIds([]);
  };

  const renderGuideCard = (guide: TutorialGuide, isContextual: boolean) => {
    const cat = CATEGORY_LABELS[guide.category];
    const done = completedIds.includes(guide.id);

    return (
      <div
        key={guide.id}
        className={`p-3.5 rounded-xl border transition-all ${
          isContextual
            ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/70'
            : 'bg-slate-50/70 dark:bg-slate-900 border-slate-200 dark:border-slate-800'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${cat.badgeClass}`}>
                {cat.label}
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                <Clock className="w-3 h-3" />
                {guide.estimatedMinutes} min
              </span>
              {done && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                  <CheckCircle2 className="w-3 h-3" />
                  Concluído
                </span>
              )}
            </div>
            <h4 className="text-xs font-extrabold text-slate-900 dark:text-slate-100 leading-snug">
              {guide.title}
            </h4>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              {guide.shortDescription}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 mt-3">
          <Button
            type="button"
            size="sm"
            onClick={() => onStartInteractiveTour(guide)}
            className="h-8 px-3 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg gap-1.5"
          >
            <Play className="w-3 h-3" />
            <span>Tour na Tela</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setSelectedGuideId(guide.id)}
            className="h-8 px-3 text-[11px] font-semibold rounded-lg border-slate-200 dark:border-slate-700"
          >
            <BookOpen className="w-3 h-3 mr-1" />
            <span>Ler Passos ({guide.steps.length})</span>
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end print:hidden" role="dialog" aria-modal="true" aria-label="Central de Ajuda e Tutoriais">
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
        onClick={onClose}
      />

      <aside className="relative z-10 w-full max-w-md bg-white dark:bg-[#0c1222] border-l border-slate-200 dark:border-slate-800 h-full flex flex-col shadow-2xl animate-in slide-in-from-right duration-200">
        {/* Header */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {selectedGuide ? (
              <button
                type="button"
                onClick={() => setSelectedGuideId(null)}
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300"
                title="Voltar para lista"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            ) : (
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <HelpCircle className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                {selectedGuide ? selectedGuide.title : 'Ajuda Rápida & Tutoriais'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {selectedGuide
                  ? `${selectedGuide.steps.length} passo(s) objetivo(s) • ${selectedGuide.estimatedMinutes} min`
                  : 'Guias práticos e tour guiado para sua equipe'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
            aria-label="Fechar ajuda"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {selectedGuide ? (
            <>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {selectedGuide.shortDescription}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => onStartInteractiveTour(selectedGuide)}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs gap-1.5 rounded-xl"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Iniciar Tour Interativo na Tela</span>
                  </Button>
                  {completedIds.includes(selectedGuide.id) ? (
                    <Badge className="bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 text-[11px] py-1">
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                      Tutorial concluído
                    </Badge>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleMarkDone(selectedGuide.id)}
                      className="text-xs rounded-xl"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                      Marcar como concluído
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                {selectedGuide.steps.map((step, index) => {
                  const safeImg = sanitizeSafeUrl(step.imageUrl);
                  return (
                    <div
                      key={step.id}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-2"
                    >
                      <div className="flex items-start gap-2.5">
                        <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                          {index + 1}
                        </span>
                        <div className="space-y-1 flex-1 min-w-0">
                          <h4 className="text-xs font-extrabold text-slate-900 dark:text-white">
                            {step.title}
                          </h4>
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {step.description}
                          </p>
                        </div>
                      </div>

                      {step.tip && (
                        <div className="ml-8 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-200">
                          <Lightbulb className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                          <span>{step.tip}</span>
                        </div>
                      )}

                      {safeImg && (
                        <div className="ml-8 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-950">
                          <img
                            src={safeImg}
                            alt={step.imageCaption || step.title}
                            className="w-full h-auto max-h-56 object-contain"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar tutorial (ex.: OS, bancada, Hub, e-mail)..."
                  className="pl-9 text-xs rounded-xl"
                />
              </div>

              {filteredContextual.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Recomendados para esta tela</span>
                  </div>
                  <div className="space-y-2.5">
                    {filteredContextual.map((g) => renderGuideCard(g, true))}
                  </div>
                </div>
              )}

              {filteredOthers.length > 0 && (
                <div className="space-y-2.5 pt-1">
                  <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Outros guias do sistema
                  </span>
                  <div className="space-y-2.5">
                    {filteredOthers.map((g) => renderGuideCard(g, false))}
                  </div>
                </div>
              )}

              {filteredContextual.length === 0 && filteredOthers.length === 0 && (
                <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  Nenhum tutorial encontrado para &ldquo;{searchQuery}&rdquo;.
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            {completedIds.length} tutorial(is) concluído(s)
          </span>
          {completedIds.length > 0 && (
            <button
              type="button"
              onClick={handleResetProgress}
              className="inline-flex items-center gap-1 font-semibold hover:text-emerald-600 dark:hover:text-emerald-400"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Limpar concluídos</span>
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}

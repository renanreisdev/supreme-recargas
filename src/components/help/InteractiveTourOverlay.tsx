'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { X, ChevronLeft, ChevronRight, CheckCircle2, Lightbulb, Compass } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TutorialGuide, sanitizeSafeUrl } from '@/lib/tutorials';

interface InteractiveTourOverlayProps {
  guide: TutorialGuide | null;
  onClose: () => void;
  onComplete: (guideId: string) => void;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function InteractiveTourOverlay({
  guide,
  onClose,
  onComplete
}: InteractiveTourOverlayProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({ w: 1280, h: 720 });

  useEffect(() => {
    setStepIndex(0);
  }, [guide?.id]);

  const currentStep = guide?.steps[stepIndex] || null;
  const totalSteps = guide?.steps.length || 0;

  const measureTarget = useCallback(() => {
    if (typeof window === 'undefined') return;
    setViewport({ w: window.innerWidth, h: window.innerHeight });

    if (!currentStep?.selector) {
      setTargetRect(null);
      return;
    }

    const el = document.querySelector<HTMLElement>(currentStep.selector);
    if (!el) {
      setTargetRect(null);
      return;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      setTargetRect(null);
      return;
    }

    setTargetRect({
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height
    });
  }, [currentStep?.selector]);

  useEffect(() => {
    if (!guide || !currentStep) return;

    let cancelled = false;
    let attempts = 0;

    const tryLocateAndScroll = () => {
      if (cancelled) return;
      if (currentStep.selector) {
        const el = document.querySelector<HTMLElement>(currentStep.selector);
        if (el) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 || r.height > 0) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
            window.setTimeout(() => {
              if (!cancelled) measureTarget();
            }, 180);
            return;
          }
        }
      }
      attempts += 1;
      if (attempts < 8) {
        window.setTimeout(tryLocateAndScroll, 150);
      } else {
        measureTarget();
      }
    };

    tryLocateAndScroll();

    const onViewportChange = () => measureTarget();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [guide, currentStep, measureTarget]);

  const handleNext = useCallback(() => {
    if (!guide) return;
    if (stepIndex + 1 < totalSteps) {
      setStepIndex((i) => i + 1);
    } else {
      onComplete(guide.id);
    }
  }, [guide, stepIndex, totalSteps, onComplete]);

  const handlePrev = useCallback(() => {
    setStepIndex((i) => Math.max(0, i - 1));
  }, []);

  useEffect(() => {
    if (!guide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [guide, onClose, handleNext, handlePrev]);

  if (!guide || !currentStep) return null;

  const pad = 6;
  const safeImg = sanitizeSafeUrl(currentStep.imageUrl);

  const cardWidth = Math.min(380, Math.max(280, viewport.w - 24));
  let cardStyle: React.CSSProperties;

  if (targetRect) {
    const spaceBelow = viewport.h - (targetRect.top + targetRect.height + pad);
    const spaceAbove = targetRect.top - pad;
    const placeBelow = spaceBelow >= 230 || spaceBelow >= spaceAbove;
    const rawTop = placeBelow
      ? targetRect.top + targetRect.height + pad + 12
      : Math.max(12, targetRect.top - pad - 240);
    const clampedTop = Math.min(Math.max(12, rawTop), Math.max(12, viewport.h - 260));
    const clampedLeft = Math.min(
      Math.max(12, targetRect.left),
      Math.max(12, viewport.w - cardWidth - 12)
    );
    cardStyle = {
      position: 'fixed',
      top: `${clampedTop}px`,
      left: `${clampedLeft}px`,
      width: `${cardWidth}px`
    };
  } else {
    cardStyle = {
      position: 'fixed',
      top: '50%',
      left: '50%',
      transform: 'translate(-50%, -50%)',
      width: `${cardWidth}px`
    };
  }

  return (
    <div
      className="fixed inset-0 z-[70] print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={`Tour guiado: ${guide.title}`}
    >
      {/* Click outside closes or pauses */}
      <div
        className={`fixed inset-0 ${targetRect ? 'bg-transparent' : 'bg-slate-950/75 backdrop-blur-[1px]'}`}
        onClick={onClose}
      />

      {/* Spotlight highlight box */}
      {targetRect && (
        <div
          className="fixed pointer-events-none rounded-xl border-2 border-emerald-400 transition-all duration-200"
          style={{
            top: Math.max(0, targetRect.top - pad),
            left: Math.max(0, targetRect.left - pad),
            width: targetRect.width + pad * 2,
            height: targetRect.height + pad * 2,
            boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.72), 0 0 24px rgba(16, 185, 129, 0.45)'
          }}
        />
      )}

      {/* Floating step card */}
      <div
        style={cardStyle}
        onClick={(e) => e.stopPropagation()}
        className="z-10 bg-white dark:bg-slate-900 border border-emerald-500/50 dark:border-emerald-500/40 rounded-2xl shadow-2xl p-4 space-y-3 animate-in fade-in zoom-in-95 duration-150"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Compass className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="block text-[10px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Passo {stepIndex + 1} de {totalSteps}
              </span>
              <h3 className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                {guide.title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Fechar tour"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            {currentStep.title}
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {currentStep.description}
          </p>
        </div>

        {currentStep.tip && (
          <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-200">
            <Lightbulb className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <span>{currentStep.tip}</span>
          </div>
        )}

        {safeImg && (
          <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-950">
            <img
              src={safeImg}
              alt={currentStep.imageCaption || currentStep.title}
              className="w-full h-auto max-h-44 object-contain"
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] font-semibold text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            Pular
          </button>

          <div className="flex items-center gap-1.5">
            {stepIndex > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handlePrev}
                className="h-8 px-2.5 text-xs rounded-xl"
              >
                <ChevronLeft className="w-3.5 h-3.5 mr-0.5" />
                Anterior
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={handleNext}
              className="h-8 px-3 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl"
            >
              {stepIndex + 1 < totalSteps ? (
                <>
                  Próximo
                  <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                  Concluir
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

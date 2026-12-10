'use client';

import React from 'react';
import {
  Sparkles,
  X,
  Check,
  CheckCircle2,
  Play,
  ArrowUpRight,
  Megaphone,
  AlertTriangle
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { AnnouncementCategory, SystemAnnouncement } from '@/types';
import { TutorialGuide, getTutorialById, sanitizeSafeUrl } from '@/lib/tutorials';
import { formatDate } from '@/lib/utils';

const CATEGORY_STYLE: Record<
  AnnouncementCategory,
  { label: string; badgeClass: string; icon: any }
> = {
  NOVIDADE: {
    label: 'Novidade',
    badgeClass: 'bg-emerald-600 text-white',
    icon: Sparkles
  },
  MELHORIA: {
    label: 'Melhoria',
    badgeClass: 'bg-sky-600 text-white',
    icon: Megaphone
  },
  IMPORTANTE: {
    label: 'Importante',
    badgeClass: 'bg-amber-500 text-slate-950',
    icon: AlertTriangle
  }
};

interface AnnouncementsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  announcements: SystemAnnouncement[];
  readIds: string[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenTutorial: (guide: TutorialGuide, announcementId?: string) => void;
  onNavigateAction: (url: string, announcementId?: string) => void;
}

export function AnnouncementsDrawer({
  isOpen,
  onClose,
  announcements,
  readIds,
  onMarkRead,
  onMarkAllRead,
  onOpenTutorial,
  onNavigateAction
}: AnnouncementsDrawerProps) {
  if (!isOpen) return null;

  const readSet = new Set(readIds);
  const unreadCount = announcements.filter((a) => !readSet.has(a.id)).length;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Novidades e atualizações do sistema"
    >
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
        onClick={onClose}
      />

      <aside className="relative z-10 w-full max-w-md bg-white dark:bg-[#0c1222] border-l border-slate-200 dark:border-slate-800 h-full flex flex-col shadow-2xl animate-in slide-in-from-right duration-200">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-500/15 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Novidades do Agil OS
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {unreadCount > 0
                  ? `${unreadCount} atualização(ões) ainda não lida(s)`
                  : 'Você está em dia com todas as novidades relevantes'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
            aria-label="Fechar novidades"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {unreadCount > 0 && (
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onMarkAllRead}
                className="h-7 px-2.5 text-[11px] font-bold rounded-lg gap-1"
              >
                <Check className="w-3 h-3" />
                Marcar todas como lidas
              </Button>
            </div>
          )}

          {announcements.length === 0 ? (
            <div className="p-8 text-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 space-y-2">
              <Sparkles className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Nenhuma novidade publicada no momento
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Sempre que houver mudanças relevantes para o seu dia a dia, elas aparecerão aqui.
              </p>
            </div>
          ) : (
            announcements.map((item) => {
              const isRead = readSet.has(item.id);
              const cat = CATEGORY_STYLE[item.category];
              const guide = item.tutorial_id ? getTutorialById(item.tutorial_id) : undefined;
              const safeImage = sanitizeSafeUrl(item.image_url);
              const safeAction = sanitizeSafeUrl(item.action_url);

              return (
                <div
                  key={item.id}
                  className={`p-4 rounded-2xl border space-y-2.5 transition-all ${
                    isRead
                      ? 'bg-slate-50/70 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800'
                      : 'bg-purple-50/40 dark:bg-purple-950/20 border-purple-300 dark:border-purple-800/70 ring-1 ring-purple-500/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <Badge className={`${cat.badgeClass} text-[10px] px-2 py-0.5`}>
                        {cat.label}
                      </Badge>
                      {item.version_tag && (
                        <span className="px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[10px] font-bold">
                          {item.version_tag}
                        </span>
                      )}
                      {!isRead && (
                        <span className="w-2 h-2 rounded-full bg-purple-500" title="Não lida" />
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400">
                      {formatDate(item.published_at || item.created_at)}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <h3 className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {item.summary}
                    </p>
                  </div>

                  {item.bullets.length > 0 && (
                    <ul className="space-y-1 pl-1">
                      {item.bullets.map((bullet, idx) => (
                        <li
                          key={idx}
                          className="text-[11px] text-slate-700 dark:text-slate-300 flex items-start gap-1.5"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                          <span>{bullet}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {safeImage && (
                    <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-950">
                      <img
                        src={safeImage}
                        alt={item.title}
                        className="w-full h-auto max-h-48 object-contain"
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {guide && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => onOpenTutorial(guide, item.id)}
                        className="h-8 px-3 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl gap-1.5"
                      >
                        <Play className="w-3 h-3" />
                        Ver como usar
                      </Button>
                    )}

                    {safeAction && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onNavigateAction(safeAction, item.id)}
                        className="h-8 px-3 text-[11px] font-semibold rounded-xl gap-1"
                      >
                        <span>{item.action_label || 'Abrir tela'}</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </Button>
                    )}

                    {!isRead && (
                      <button
                        type="button"
                        onClick={() => onMarkRead(item.id)}
                        className="ml-auto text-[11px] font-bold text-purple-600 dark:text-purple-400 hover:underline"
                      >
                        Entendi
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}

interface AnnouncementPopupModalProps {
  announcement: SystemAnnouncement | null;
  previewMode?: boolean;
  onDismiss: () => void;
  onOpenTutorial?: (guide: TutorialGuide, announcementId: string) => void;
  onNavigateAction?: (url: string, announcementId: string) => void;
}

export function AnnouncementPopupModal({
  announcement,
  previewMode = false,
  onDismiss,
  onOpenTutorial,
  onNavigateAction
}: AnnouncementPopupModalProps) {
  if (!announcement) return null;

  const cat = CATEGORY_STYLE[announcement.category];
  const CatIcon = cat.icon;
  const guide = announcement.tutorial_id ? getTutorialById(announcement.tutorial_id) : undefined;
  const safeImage = sanitizeSafeUrl(announcement.image_url);
  const safeAction = sanitizeSafeUrl(announcement.action_url);

  return (
    <div
      className="fixed inset-0 z-[65] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={announcement.title}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3 bg-gradient-to-r from-purple-500/10 via-emerald-500/5 to-transparent">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={`${cat.badgeClass} text-[10px] gap-1`}>
                <CatIcon className="w-3 h-3" />
                {cat.label}
              </Badge>
              {announcement.version_tag && (
                <span className="px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[10px] font-bold">
                  {announcement.version_tag}
                </span>
              )}
              {previewMode && (
                <Badge className="bg-slate-700 text-white text-[10px]">
                  PRÉVIA SUPER ADMIN
                </Badge>
              )}
            </div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white leading-snug">
              {announcement.title}
            </h3>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Fechar aviso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {announcement.summary}
          </p>

          {announcement.bullets.length > 0 && (
            <ul className="space-y-2 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              {announcement.bullets.map((b, idx) => (
                <li
                  key={idx}
                  className="text-xs text-slate-700 dark:text-slate-200 flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          )}

          {safeImage && (
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-950">
              <img
                src={safeImage}
                alt={announcement.title}
                className="w-full h-auto max-h-60 object-contain"
              />
            </div>
          )}
        </div>

        <div className="p-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2 bg-slate-50/70 dark:bg-slate-950/50">
          {guide && onOpenTutorial && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenTutorial(guide, announcement.id)}
              className="text-xs font-bold border-emerald-500/50 text-emerald-700 dark:text-emerald-300 rounded-xl gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              Ver como usar
            </Button>
          )}

          {safeAction && onNavigateAction && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onNavigateAction(safeAction, announcement.id)}
              className="text-xs font-semibold rounded-xl gap-1"
            >
              <span>{announcement.action_label || 'Abrir recurso'}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Button>
          )}

          <Button
            type="button"
            size="sm"
            onClick={onDismiss}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-4 rounded-xl"
          >
            Entendi
          </Button>
        </div>
      </div>
    </div>
  );
}

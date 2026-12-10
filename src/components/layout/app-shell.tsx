'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { AppStore, SYSTEM_MODULES } from '@/lib/store';
import { Sidebar } from './sidebar';
import { Header } from './header';
import { BottomNav } from './bottom-nav';
import { MustChangePasswordModal } from '@/components/auth/MustChangePasswordModal';
import { PresetCatalogWizard } from '@/components/presets/PresetCatalogWizard';
import { BrandIcon } from '@/components/ui/brand-logo';
import { HelpCenterDrawer } from '@/components/help/HelpCenterDrawer';
import { InteractiveTourOverlay } from '@/components/help/InteractiveTourOverlay';
import { AnnouncementsDrawer, AnnouncementPopupModal } from '@/components/help/AnnouncementsModal';
import { TutorialGuide, markTutorialCompleted } from '@/lib/tutorials';
import {
  ANNOUNCEMENTS_UPDATED_EVENT,
  fetchPublishedAnnouncements,
  fetchUserReadAnnouncementIds,
  getCachedUserReadIds,
  getNextAutoPopupAnnouncement,
  isAnnouncementVisibleForUser,
  markAllAnnouncementsAsRead,
  markAnnouncementAsRead
} from '@/lib/announcements';
import type { SystemAnnouncement } from '@/types';
import { applyAccessibilityToDocument, resetAccessibilityOnDocument } from '@/lib/accessibility';
import {
  SidebarMode,
  cycleSidebarMode,
  matchesShortcutEvent
} from '@/lib/user-ui-preferences';
import { useUserUiPreferences } from '@/lib/use-user-shortcuts';
import { toast } from '@/lib/toast';
import { Zap, Crown, Megaphone, X, ArrowLeft, Lock, Sparkles } from 'lucide-react';

const ROUTE_MODULE_MAP: Array<{ prefix: string; moduleKey: string }> = [
  { prefix: '/entradas', moduleKey: 'balcao_os' },
  { prefix: '/retiradas', moduleKey: 'balcao_os' },
  { prefix: '/caixa', moduleKey: 'frente_caixa' },
  { prefix: '/bancada', moduleKey: 'bancada_kanban' },
  { prefix: '/clientes', moduleKey: 'clientes_whatsapp' },
  { prefix: '/modelos', moduleKey: 'catalogo_modelos' },
  { prefix: '/impressao', moduleKey: 'comandas_qr' },
  { prefix: '/relatorios', moduleKey: 'relatorios_financeiros' },
  { prefix: '/auditoria', moduleKey: 'auditoria_lgpd' },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated, isLoading, currentCompany, currentUser, impersonatedTenantId, impersonateCompany, hasPermission } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [platformSettings, setPlatformSettings] = useState(() => AppStore.getPlatformSettings());
  const [announcementDismissed, setAnnouncementDismissed] = useState(false);
  const [showPresetWizard, setShowPresetWizard] = useState(false);
  const [showHelpDrawer, setShowHelpDrawer] = useState(false);
  const [helpInitialTutorialId, setHelpInitialTutorialId] = useState<string | null>(null);
  const [showAnnouncementsDrawer, setShowAnnouncementsDrawer] = useState(false);
  const [activeTour, setActiveTour] = useState<TutorialGuide | null>(null);
  const [announcements, setAnnouncements] = useState<SystemAnnouncement[]>([]);
  const [readAnnouncementIds, setReadAnnouncementIds] = useState<string[]>([]);
  const [, setStoreVersion] = useState(0);
  const { uiPrefs, saveUiPrefs } = useUserUiPreferences();

  useEffect(() => {
    const syncPlatformBanner = () => {
      setPlatformSettings(AppStore.getPlatformSettings());
      setAnnouncementDismissed(false);
      setStoreVersion((v) => v + 1);
    };
    window.addEventListener('supreme_store_updated', syncPlatformBanner);
    return () => window.removeEventListener('supreme_store_updated', syncPlatformBanner);
  }, []);

  const isGlobalSuperAdmin = currentUser?.role === 'SUPER_ADMIN' && !impersonatedTenantId;
  const matchedRouteRule = pathname
    ? ROUTE_MODULE_MAP.find((rule) => pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`))
    : undefined;
  const isRouteModuleBlocked = Boolean(
    matchedRouteRule &&
      currentCompany &&
      currentUser &&
      !isGlobalSuperAdmin &&
      !AppStore.isModuleEnabledForTenant(currentCompany.id, matchedRouteRule.moduleKey)
  );
  const blockedModuleDef = isRouteModuleBlocked && matchedRouteRule
    ? SYSTEM_MODULES.find((mod) => mod.key === matchedRouteRule.moduleKey)
    : undefined;
  const blockedTenantPlan = isRouteModuleBlocked && currentCompany
    ? AppStore.getEffectiveLimits(currentCompany.id).plan
    : undefined;

  const isPublicPage = pathname === '/' ||
                       pathname === '/login' ||
                       pathname === '/cadastro' ||
                       pathname?.startsWith('/acompanhar');

  // Automatically close mobile menu when navigating to a new route
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  // Initialize Supabase Cloud Sync, LAN Hub & Realtime Channel + Offline PWA Service Worker
  useEffect(() => {
    if (typeof window !== 'undefined' && currentCompany?.id) {
      AppStore.initRealtime(currentCompany.id);
    }
  }, [currentCompany?.id]);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      (window.location.protocol === 'https:' || window.location.hostname === 'localhost')
    ) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!isLoading && !isAuthenticated && !isPublicPage) {
      router.replace('/login');
    }
  }, [isLoading, isAuthenticated, isPublicPage, router]);

  // Apply per-user accessibility zoom & legibility settings
  useEffect(() => {
    if (isAuthenticated && !isPublicPage && currentCompany?.id && currentUser?.id) {
      applyAccessibilityToDocument(
        AppStore.getUserAccessibilityPreferences(currentCompany.id, currentUser.id)
      );
    } else {
      resetAccessibilityOnDocument();
    }
  }, [isAuthenticated, isPublicPage, currentCompany?.id, currentUser?.id]);

  const handleChangeSidebarMode = (nextMode: SidebarMode, announce = false) => {
    if (currentCompany?.id && currentUser?.id) {
      saveUiPrefs({ sidebarMode: nextMode });
      if (nextMode !== 'HIDDEN') {
        setMobileMenuOpen(false);
      }
      if (announce) {
        const label =
          nextMode === 'EXPANDED'
            ? 'Menu lateral: Expandido'
            : nextMode === 'COMPACT'
              ? 'Menu lateral: Compacto (Somente ícones)'
              : 'Menu lateral: Oculto (Largura total)';
        toast.info(label);
      }
    }
  };

  // Global user-customizable shortcuts: Toggle Sidebar Mode & Global Save/Finalize (default Ctrl+Enter)
  useEffect(() => {
    if (!isAuthenticated || isPublicPage) return;

    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      if (matchesShortcutEvent(e, uiPrefs.shortcuts.toggle_sidebar)) {
        e.preventDefault();
        const nextMode = cycleSidebarMode(uiPrefs.sidebarMode);
        handleChangeSidebarMode(nextMode, true);
        return;
      }

      if (matchesShortcutEvent(e, uiPrefs.shortcuts.global_save)) {
        // 1. Prefer form/save button inside the topmost visible fixed modal
        const openModals = Array.from(document.querySelectorAll<HTMLElement>('div.fixed.inset-0')).filter(
          el => el.offsetParent !== null && !el.closest('[data-shortcuts-modal="true"]')
        );
        const topModal = openModals.length > 0 ? openModals[openModals.length - 1] : null;
        if (topModal) {
          const modalForm = topModal.querySelector<HTMLFormElement>('form:not([data-ignore-save-shortcut="true"])');
          if (modalForm) {
            e.preventDefault();
            modalForm.requestSubmit();
            return;
          }
          const modalSaveBtn = topModal.querySelector<HTMLButtonElement>(
            '[data-save-shortcut="true"]:not(:disabled), button[type="submit"]:not(:disabled)'
          );
          if (modalSaveBtn) {
            e.preventDefault();
            modalSaveBtn.click();
            return;
          }
          return;
        }

        // 2. Active element inside a regular page form (excluding header omnibar search)
        const activeEl = document.activeElement as HTMLElement | null;
        const activeForm = activeEl?.closest?.('form:not([data-ignore-save-shortcut="true"])') as HTMLFormElement | null;
        if (activeForm) {
          e.preventDefault();
          activeForm.requestSubmit();
          return;
        }

        // 3. Explicit save button or primary form inside <main>
        const mainEl = document.querySelector<HTMLElement>('main');
        if (!mainEl) return;
        const saveBtn = mainEl.querySelector<HTMLButtonElement>('[data-save-shortcut="true"]:not(:disabled)');
        if (saveBtn) {
          e.preventDefault();
          saveBtn.click();
          return;
        }
        const mainForm = mainEl.querySelector<HTMLFormElement>('form:not([data-ignore-save-shortcut="true"])');
        if (mainForm) {
          e.preventDefault();
          mainForm.requestSubmit();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalShortcuts);
    return () => window.removeEventListener('keydown', handleGlobalShortcuts);
  }, [
    isAuthenticated,
    isPublicPage,
    uiPrefs.sidebarMode,
    uiPrefs.shortcuts.toggle_sidebar,
    uiPrefs.shortcuts.global_save,
    currentCompany?.id,
    currentUser?.id
  ]);

  // Trigger Flexible Catalog Presets Wizard on Administrator's 1st access for clean stores
  useEffect(() => {
    if (
      isLoading ||
      !isAuthenticated ||
      isPublicPage ||
      currentUser?.role !== 'ADMINISTRADOR' ||
      currentUser?.must_change_password ||
      impersonatedTenantId ||
      !currentCompany?.id
    ) {
      setShowPresetWizard(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        await AppStore.syncFromSupabase(currentCompany.id).catch(() => null);
        if (cancelled) return;
        const freshComp = AppStore.getCompany(currentCompany.id);
        if (freshComp.presets_configured_at || freshComp.presets_dismissed_at) {
          setShowPresetWizard(false);
          return;
        }
        const hasCatalog =
          AppStore.getCategories(currentCompany.id).length > 0 ||
          AppStore.getBrands(currentCompany.id).length > 0 ||
          AppStore.getServices(currentCompany.id).length > 0 ||
          AppStore.getModels(currentCompany.id).length > 0;

        if (!hasCatalog) {
          setShowPresetWizard(true);
        }
      } catch {
        // Ignore silent background sync errors
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    isLoading,
    isAuthenticated,
    isPublicPage,
    currentUser?.id,
    currentUser?.role,
    currentUser?.must_change_password,
    impersonatedTenantId,
    currentCompany?.id
  ]);

  const loadAnnouncementsState = useCallback(async () => {
    if (!isAuthenticated || !currentUser?.id) {
      setAnnouncements([]);
      setReadAnnouncementIds([]);
      return;
    }
    setReadAnnouncementIds(getCachedUserReadIds(currentUser.id));
    const [published, reads] = await Promise.all([
      fetchPublishedAnnouncements(),
      fetchUserReadAnnouncementIds(currentUser.id)
    ]);
    setAnnouncements(published);
    setReadAnnouncementIds(reads);
  }, [isAuthenticated, currentUser?.id]);

  useEffect(() => {
    if (!isAuthenticated || isPublicPage || !currentUser?.id) return;
    loadAnnouncementsState();
    const onUpdated = () => {
      loadAnnouncementsState();
    };
    window.addEventListener(ANNOUNCEMENTS_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(ANNOUNCEMENTS_UPDATED_EVENT, onUpdated);
  }, [isAuthenticated, isPublicPage, currentUser?.id, loadAnnouncementsState]);

  const visibleAnnouncements = useMemo(
    () => announcements.filter((a) => isAnnouncementVisibleForUser(a, currentUser, hasPermission)),
    [announcements, currentUser, hasPermission]
  );

  const unreadAnnouncementsCount = useMemo(() => {
    const readSet = new Set(readAnnouncementIds);
    return visibleAnnouncements.filter((a) => !readSet.has(a.id)).length;
  }, [visibleAnnouncements, readAnnouncementIds]);

  const autoPopupAnnouncement = useMemo(() => {
    if (
      isLoading ||
      !isAuthenticated ||
      isPublicPage ||
      currentUser?.must_change_password ||
      showPresetWizard ||
      showHelpDrawer ||
      showAnnouncementsDrawer ||
      Boolean(activeTour)
    ) {
      return null;
    }
    return getNextAutoPopupAnnouncement(visibleAnnouncements, readAnnouncementIds, currentUser, hasPermission);
  }, [
    isLoading,
    isAuthenticated,
    isPublicPage,
    currentUser,
    hasPermission,
    showPresetWizard,
    showHelpDrawer,
    showAnnouncementsDrawer,
    activeTour,
    visibleAnnouncements,
    readAnnouncementIds
  ]);

  const handleMarkAnnouncementRead = async (announcementId: string) => {
    if (!currentUser?.id) return;
    const next = await markAnnouncementAsRead(currentUser.id, announcementId);
    setReadAnnouncementIds(next);
  };

  const handleMarkAllAnnouncementsRead = async () => {
    if (!currentUser?.id) return;
    const next = await markAllAnnouncementsAsRead(
      currentUser.id,
      visibleAnnouncements.map((a) => a.id)
    );
    setReadAnnouncementIds(next);
  };

  const handleLaunchTutorial = async (
    guide: TutorialGuide,
    startInteractiveTour = true,
    announcementId?: string
  ) => {
    if (announcementId && currentUser?.id) {
      await handleMarkAnnouncementRead(announcementId);
    }
    setShowAnnouncementsDrawer(false);
    setShowHelpDrawer(false);

    if (!startInteractiveTour) {
      setHelpInitialTutorialId(guide.id);
      setShowHelpDrawer(true);
      return;
    }

    const targetBase = guide.targetRoute.split('?')[0];
    if (guide.targetRoute && guide.targetRoute !== '*' && pathname !== targetBase) {
      router.push(guide.targetRoute);
      window.setTimeout(() => {
        setActiveTour(guide);
      }, 320);
      return;
    }

    setActiveTour(guide);
  };

  const handleNavigateAnnouncementAction = async (url: string, announcementId?: string) => {
    if (announcementId && currentUser?.id) {
      await handleMarkAnnouncementRead(announcementId);
    }
    setShowAnnouncementsDrawer(false);
    if (url.startsWith('/')) {
      router.push(url);
    } else if (typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  if (isPublicPage) {
    return <main className="min-h-screen bg-slate-950 text-slate-100">{children}</main>;
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center space-y-4 text-white">
        <BrandIcon className="w-12 h-12 animate-pulse" />
        <p className="text-xs text-slate-400 font-mono tracking-wider">Carregando Agil OS...</p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 dark:bg-slate-950 print:h-auto print:min-h-0 print:overflow-visible print:bg-white print:block">
      {/* Sidebar (Desktop 3-mode + Slide-Over Drawer for Mobile or Hidden Desktop Mode) */}
      <Sidebar 
        mobileOpen={mobileMenuOpen} 
        onMobileClose={() => setMobileMenuOpen(false)}
        sidebarMode={uiPrefs.sidebarMode}
        onChangeSidebarMode={mode => handleChangeSidebarMode(mode, false)}
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden print:h-auto print:min-h-0 print:overflow-visible print:block">
        {/* Header with Menu Drawer Trigger, Shortcuts Modal & Accessibility */}
        <Header 
          onToggleMobileMenu={() => setMobileMenuOpen(!mobileMenuOpen)}
          sidebarMode={uiPrefs.sidebarMode}
          onChangeSidebarMode={mode => handleChangeSidebarMode(mode, false)}
          onOpenHelp={() => {
            setHelpInitialTutorialId(null);
            setShowHelpDrawer(true);
          }}
          onOpenAnnouncements={() => setShowAnnouncementsDrawer(true)}
          unreadAnnouncementsCount={unreadAnnouncementsCount}
        />

        {/* Super Admin Support Mode Banner */}
        {currentUser?.role === 'SUPER_ADMIN' && impersonatedTenantId && (
          <div className="bg-amber-500 text-slate-950 px-4 py-2 text-xs font-bold flex flex-wrap items-center justify-between gap-2 print:hidden shadow-xs">
            <div className="flex items-center gap-2">
              <Crown className="w-4 h-4 shrink-0" />
              <span>
                Modo Suporte Ativo: Inspecionando loja <strong className="underline">{currentCompany.trade_name}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                impersonateCompany(null);
                router.push('/super-admin');
              }}
              className="inline-flex items-center gap-1 bg-slate-950 text-white hover:bg-slate-800 px-3 py-1 rounded-lg text-[11px] font-bold transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar para Central Super Admin</span>
            </button>
          </div>
        )}

        {/* Global SaaS Broadcast Announcement Banner */}
        {platformSettings.global_announcement?.trim() && !announcementDismissed && (
          <div
            className={`px-4 py-2 text-xs font-semibold flex items-center justify-between gap-3 print:hidden border-b ${
              platformSettings.global_announcement_type === 'warning'
                ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800'
                : platformSettings.global_announcement_type === 'emerald'
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
                : 'bg-sky-50 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 border-sky-200 dark:border-sky-800'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Megaphone className="w-4 h-4 shrink-0" />
              <span className="truncate">{platformSettings.global_announcement}</span>
            </div>
            <button
              type="button"
              onClick={() => setAnnouncementDismissed(true)}
              className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
              aria-label="Fechar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Scrollable Main Content with responsive padding (bottom padding on mobile for BottomNav) */}
        <main className="flex-1 overflow-y-auto p-3 sm:p-5 lg:p-6 pb-20 lg:pb-6 print:p-0 print:m-0 print:overflow-visible print:h-auto print:block">
          {isRouteModuleBlocked ? (
            <div className="max-w-xl mx-auto mt-10 rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <Lock className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  Módulo não incluído no {blockedTenantPlan?.name || 'plano atual'}
                </p>
                <h2 className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                  {blockedModuleDef?.label || 'Recurso exclusivo de planos superiores'}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {blockedModuleDef?.description ||
                    'A assinatura ativa desta empresa não contempla o acesso direto a este módulo.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <Link
                  href="/empresa?tab=assinatura"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm transition-colors"
                >
                  <Sparkles className="w-4 h-4" />
                  Ver Planos &amp; Upgrade
                </Link>
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Voltar ao Painel
                </Link>
              </div>
            </div>
          ) : (
            children
          )}
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <BottomNav 
          onToggleMenu={() => setMobileMenuOpen(!mobileMenuOpen)} 
        />
      </div>

      {/* Mandatory Password Reset Modal on first login or after admin reset */}
      <MustChangePasswordModal />

      {/* First-Access Flexible Presets Wizard (Administrator Only) */}
      <PresetCatalogWizard
        mode="modal"
        isOpen={showPresetWizard}
        isFirstAccess={true}
        onClose={() => setShowPresetWizard(false)}
        onComplete={() => setShowPresetWizard(false)}
      />

      {/* Contextual Help Drawer & Interactive Spotlight Tour */}
      <HelpCenterDrawer
        isOpen={showHelpDrawer}
        onClose={() => {
          setShowHelpDrawer(false);
          setHelpInitialTutorialId(null);
        }}
        pathname={pathname}
        currentUser={currentUser}
        hasPermission={hasPermission}
        initialTutorialId={helpInitialTutorialId}
        onStartInteractiveTour={(guide) => handleLaunchTutorial(guide, true)}
      />

      <AnnouncementsDrawer
        isOpen={showAnnouncementsDrawer}
        onClose={() => setShowAnnouncementsDrawer(false)}
        announcements={visibleAnnouncements}
        readIds={readAnnouncementIds}
        onMarkRead={handleMarkAnnouncementRead}
        onMarkAllRead={handleMarkAllAnnouncementsRead}
        onOpenTutorial={(guide, announcementId) =>
          handleLaunchTutorial(guide, true, announcementId)
        }
        onNavigateAction={handleNavigateAnnouncementAction}
      />

      <AnnouncementPopupModal
        announcement={autoPopupAnnouncement}
        onDismiss={() => {
          if (autoPopupAnnouncement) {
            handleMarkAnnouncementRead(autoPopupAnnouncement.id);
          }
        }}
        onOpenTutorial={(guide, announcementId) =>
          handleLaunchTutorial(guide, true, announcementId)
        }
        onNavigateAction={handleNavigateAnnouncementAction}
      />

      <InteractiveTourOverlay
        guide={activeTour}
        onClose={() => setActiveTour(null)}
        onComplete={(guideId) => {
          if (currentUser?.id) {
            markTutorialCompleted(currentUser.id, guideId);
          }
          setActiveTour(null);
          toast.success('Tutorial concluído!');
        }}
      />
    </div>
  );
}

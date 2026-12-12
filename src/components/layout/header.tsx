'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Search, PlusCircle, ExternalLink, QrCode, LogOut, Menu, Zap, Cloud, Sparkles, Sun, Moon, CloudOff, RefreshCw, Server, AlertTriangle, X, ArrowRight, Eye, RotateCcw, Keyboard, PanelLeftOpen, HelpCircle } from 'lucide-react';
import { useRouter, usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/theme-context';
import { AppStore } from '@/lib/store';
import {
  DEFAULT_ACCESSIBILITY_PREFS,
  FONT_SCALE_PRESETS,
  UserAccessibilityPreferences
} from '@/lib/accessibility';
import { SidebarMode, formatShortcutForDisplay } from '@/lib/user-ui-preferences';
import { useUserUiPreferences } from '@/lib/use-user-shortcuts';
import { KeyboardShortcutsModal } from '@/components/layout/KeyboardShortcutsModal';
import { HubConnectionModal } from '@/components/layout/HubConnectionModal';
import { resolveHubReconnectState } from '@/lib/lan-hub-client';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { BrandIcon } from '@/components/ui/brand-logo';
import { formatCurrency, getRoleBadgeConfig, getStatusBadgeConfig, sanitizeSingleSpaceInput } from '@/lib/utils';
import {
  GLOBAL_SEARCH_SYNC_EVENT,
  GlobalSearchSyncDetail,
  dispatchGlobalSearchSync,
  matchesServiceOrderSearch
} from '@/lib/search-utils';

interface HeaderProps {
  onToggleMobileMenu?: () => void;
  sidebarMode?: SidebarMode;
  onChangeSidebarMode?: (mode: SidebarMode) => void;
  onOpenHelp?: () => void;
  onOpenAnnouncements?: () => void;
  unreadAnnouncementsCount?: number;
}

export function Header({
  onToggleMobileMenu,
  sidebarMode = 'EXPANDED',
  onChangeSidebarMode,
  onOpenHelp,
  onOpenAnnouncements,
  unreadAnnouncementsCount = 0
}: HeaderProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [storeRevision, setStoreRevision] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncState, setSyncState] = useState(() => AppStore.getSyncStatus());
  const [showA11yPopover, setShowA11yPopover] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [showHubModal, setShowHubModal] = useState(false);
  const [a11yPrefs, setA11yPrefs] = useState<UserAccessibilityPreferences>(DEFAULT_ACCESSIBILITY_PREFS);
  const { uiPrefs } = useUserUiPreferences();
  const searchBoxRef = useRef<HTMLFormElement | null>(null);
  const a11yBoxRef = useRef<HTMLDivElement | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const isOnEntriesPage = pathname === '/entradas';
  const { currentUser, currentCompany, logout, hasPermission } = useAuth();
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    if (currentCompany?.id && currentUser?.id) {
      setA11yPrefs(AppStore.getUserAccessibilityPreferences(currentCompany.id, currentUser.id));
    } else {
      setA11yPrefs(DEFAULT_ACCESSIBILITY_PREFS);
    }
  }, [currentCompany?.id, currentUser?.id, storeRevision]);

  useEffect(() => {
    if (pathname === '/entradas' && typeof window !== 'undefined') {
      const urlSearch = new URLSearchParams(window.location.search).get('search') || '';
      setSearchQuery(urlSearch);
    }
    setIsSearchFocused(false);
  }, [pathname]);

  useEffect(() => {
    const handleStatus = (e: any) => {
      if (e?.detail) {
        setSyncState(e.detail);
      } else {
        setSyncState(AppStore.getSyncStatus());
      }
    };
    const handleStoreUpdate = () => setStoreRevision(v => v + 1);
    const handleGlobalSearchSync = (e: Event) => {
      const detail = (e as CustomEvent<GlobalSearchSyncDetail>).detail;
      if (detail?.source === 'entradas') {
        setSearchQuery(detail.query || '');
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setIsSearchFocused(false);
      }
      if (a11yBoxRef.current && !a11yBoxRef.current.contains(e.target as Node)) {
        setShowA11yPopover(false);
      }
    };
    window.addEventListener('supreme_sync_status_updated', handleStatus);
    window.addEventListener('supreme_store_updated', handleStoreUpdate);
    window.addEventListener(GLOBAL_SEARCH_SYNC_EVENT, handleGlobalSearchSync);
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('online', handleStatus);
    window.addEventListener('offline', handleStatus);
    return () => {
      window.removeEventListener('supreme_sync_status_updated', handleStatus);
      window.removeEventListener('supreme_store_updated', handleStoreUpdate);
      window.removeEventListener(GLOBAL_SEARCH_SYNC_EVENT, handleGlobalSearchSync);
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('online', handleStatus);
      window.removeEventListener('offline', handleStatus);
    };
  }, []);

  const liveOrders = useMemo(() => {
    if (isOnEntriesPage || !searchQuery.trim() || !currentCompany?.id) return [];
    return AppStore.getServiceOrders(currentCompany.id)
      .filter(o => matchesServiceOrderSearch(o, searchQuery))
      .slice(0, 7);
  }, [isOnEntriesPage, searchQuery, currentCompany?.id, storeRevision]);

  const handleSearchInputChange = (nextValue: string) => {
    const cleanValue = sanitizeSingleSpaceInput(nextValue);
    setSearchQuery(cleanValue);
    if (isOnEntriesPage) {
      dispatchGlobalSearchSync(cleanValue, 'header');
      if (typeof window !== 'undefined') {
        const nextUrl = cleanValue.trim()
          ? `/entradas?search=${encodeURIComponent(cleanValue.trim())}`
          : '/entradas';
        window.history.replaceState(null, '', nextUrl);
      }
    } else {
      setIsSearchFocused(true);
    }
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setIsSearchFocused(false);
    if (isOnEntriesPage) {
      dispatchGlobalSearchSync('', 'header');
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', '/entradas');
      }
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    setIsSearchFocused(false);
    if (!trimmed) {
      if (isOnEntriesPage) {
        handleClearSearch();
      }
      return;
    }
    if (isOnEntriesPage) {
      dispatchGlobalSearchSync(trimmed, 'header');
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', `/entradas?search=${encodeURIComponent(trimmed)}`);
      }
    } else {
      router.push(`/entradas?search=${encodeURIComponent(trimmed)}`);
    }
  };

  const handleManualSync = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      const res = await AppStore.flushOfflineQueue();
      if (currentCompany?.id) {
        await AppStore.syncFromSupabase(currentCompany.id);
      }
      setSyncState(AppStore.getSyncStatus());
      if (res.processed > 0) {
        toast.success(`Sincronização concluída! ${res.processed} alteração(ões) enviada(s) à nuvem.`);
      } else {
        toast.success('Dados sincronizados com o servidor!');
      }
    } catch (err) {
      toast.error('Não foi possível sincronizar no momento. Os dados seguem salvos localmente.');
    } finally {
      setIsSyncing(false);
    }
  };

  const roleConfig = currentUser ? getRoleBadgeConfig(currentUser.role) : null;
  const companySettings = currentCompany?.id ? AppStore.getSettings(currentCompany.id) : null;
  const hubState = resolveHubReconnectState({
    syncMode: syncState.mode,
    printDispatchMode: companySettings?.print_dispatch_mode,
    companyHubUrl: companySettings?.lan_hub_url,
    lanHubConnected: syncState.lanHubConnected
  });

  return (
    <>
    <header className="h-16 bg-white/95 dark:bg-[#0c1222]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80 px-3 sm:px-6 flex items-center justify-between sticky top-0 z-20 shadow-xs gap-3 print:hidden transition-colors duration-150">
      {/* Mobile Hamburger Menu & Desktop Hidden-Sidebar Trigger */}
      <div className={sidebarMode === 'HIDDEN' ? 'flex items-center gap-2' : 'flex items-center gap-2 lg:hidden'}>
        <button
          type="button"
          onClick={onToggleMobileMenu}
          className={
            sidebarMode === 'HIDDEN'
              ? 'h-9 px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 flex items-center gap-2 transition-colors shadow-xs'
              : 'w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors shadow-xs'
          }
          title={`Abrir Menu Lateral (Atalho: ${formatShortcutForDisplay(uiPrefs.shortcuts.toggle_sidebar)})`}
        >
          <Menu className="w-4 h-4 shrink-0" />
          {sidebarMode === 'HIDDEN' && (
            <>
              <span className="text-xs font-bold hidden sm:inline">Menu</span>
              {uiPrefs.shortcuts.toggle_sidebar && (
                <kbd className="hidden md:inline-block px-1.5 py-0.2 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono text-[10px] font-bold text-slate-500 dark:text-slate-300">
                  {formatShortcutForDisplay(uiPrefs.shortcuts.toggle_sidebar)}
                </kbd>
              )}
            </>
          )}
        </button>

        {sidebarMode === 'HIDDEN' && onChangeSidebarMode && (
          <button
            type="button"
            onClick={() => onChangeSidebarMode('COMPACT')}
            className="hidden lg:inline-flex items-center gap-1 h-9 px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:border-emerald-500 text-slate-600 dark:text-slate-300 text-xs font-semibold shadow-xs transition-colors"
            title="Fixar barra compacta de ícones à esquerda"
          >
            <PanelLeftOpen className="w-3.5 h-3.5 text-emerald-600" />
            <span className="hidden xl:inline">Barra de Ícones</span>
          </button>
        )}

        <div className="flex items-center gap-1.5 sm:hidden">
          <BrandIcon className="w-8 h-8" />
        </div>
      </div>

      {/* Global Omnibar Search */}
      <form ref={searchBoxRef} onSubmit={handleSearch} data-ignore-save-shortcut="true" data-tour="header-search" className="relative flex-1 max-w-[220px] sm:max-w-xs md:max-w-md">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        <input
          type="text"
          placeholder="Buscar comanda, cliente, serial ou OS..."
          value={searchQuery}
          onFocus={() => {
            if (!isOnEntriesPage) setIsSearchFocused(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              if (isSearchFocused && !isOnEntriesPage) {
                setIsSearchFocused(false);
              } else if (searchQuery) {
                handleClearSearch();
              }
            }
          }}
          onChange={(e) => handleSearchInputChange(e.target.value)}
          className="w-full pl-9 pr-9 py-2 text-xs font-medium bg-slate-100/80 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700/80 focus:border-emerald-500 focus:bg-white dark:focus:bg-slate-900 rounded-xl outline-none transition-all placeholder:text-slate-400 text-slate-900 dark:text-slate-100 shadow-inner"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={handleClearSearch}
            aria-label="Limpar busca"
            title="Limpar busca"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        {!isOnEntriesPage && isSearchFocused && searchQuery.trim().length > 0 && currentCompany?.id && (
          <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden">
            {liveOrders.length === 0 ? (
              <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                Nenhuma OS encontrada para &ldquo;{searchQuery.trim()}&rdquo;.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                {liveOrders.map(order => {
                  const statusCfg = getStatusBadgeConfig(order.status);
                  const firstItem = order.items?.[0];
                  return (
                    <button
                      key={order.id}
                      type="button"
                      onClick={() => {
                        setIsSearchFocused(false);
                        router.push(`/entradas?search=${encodeURIComponent(order.order_number)}`);
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-xs text-emerald-700 dark:text-emerald-400">
                            OS #{order.order_number}
                          </span>
                          <Badge className={`${statusCfg.className} text-[10px] px-1.5 py-0`}>
                            {statusCfg.label}
                          </Badge>
                        </div>
                        <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300 truncate mt-0.5">
                          {order.customer?.name || 'Cliente'}
                          {firstItem ? ` • ${firstItem.model?.name || firstItem.internal_identifier}` : ''}
                          {(order.items?.length || 0) > 1 ? ` (+${(order.items?.length || 0) - 1})` : ''}
                        </div>
                      </div>
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200 shrink-0">
                        {formatCurrency(order.total_amount)}
                      </span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setIsSearchFocused(false);
                    router.push(`/entradas?search=${encodeURIComponent(searchQuery.trim())}`);
                  }}
                  className="w-full px-3.5 py-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 bg-slate-50/80 dark:bg-slate-950/60 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 flex items-center justify-between transition-colors"
                >
                  <span>Ver todos os resultados em Entradas</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </form>

      {/* Header Actions */}
      <div className="flex items-center gap-2 sm:gap-3">
        {/* Announcements / What's New Trigger */}
        {currentUser?.id && onOpenAnnouncements && (
          <button
            type="button"
            data-tour="header-announcements"
            onClick={onOpenAnnouncements}
            className="relative h-9 px-2.5 rounded-xl border bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 flex items-center gap-1.5 text-xs font-bold transition-all shadow-xs"
            title="Novidades e atualizações relevantes do Agil OS"
          >
            <Sparkles className="w-4 h-4 text-purple-600 dark:text-purple-400" />
            <span className="hidden xl:inline">Novidades</span>
            {unreadAnnouncementsCount > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-purple-600 text-white text-[10px] font-black flex items-center justify-center leading-none shadow-xs">
                {unreadAnnouncementsCount > 9 ? '9+' : unreadAnnouncementsCount}
              </span>
            )}
          </button>
        )}

        {/* Contextual Help & Interactive Tutorials Trigger */}
        {currentUser?.id && onOpenHelp && (
          <button
            type="button"
            data-tour="header-help"
            onClick={onOpenHelp}
            className="h-9 px-2.5 rounded-xl border bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 flex items-center gap-1.5 text-xs font-bold transition-all shadow-xs"
            title="Tutoriais rápidos e tour guiado desta tela"
          >
            <HelpCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span className="hidden xl:inline">Ajuda</span>
          </button>
        )}

        {/* Per-User Custom Keyboard Shortcuts Trigger */}
        {currentUser?.id && currentCompany?.id && (
          <button
            type="button"
            onClick={() => setShowShortcutsModal(true)}
            className="h-9 px-2.5 rounded-xl border bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 flex items-center gap-1.5 text-xs font-bold transition-all shadow-xs"
            title="Personalizar atalhos de teclado do meu usuário"
          >
            <Keyboard className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span className="hidden xl:inline">Atalhos</span>
          </button>
        )}

        {/* Per-User Accessibility (Font Zoom & High Legibility) */}
        {currentUser?.id && currentCompany?.id && (
          <div ref={a11yBoxRef} className="relative">
            <button
              type="button"
              onClick={() => setShowA11yPopover(v => !v)}
              className={`h-9 px-2.5 rounded-xl border flex items-center gap-1 text-xs font-black transition-all shadow-xs ${
                a11yPrefs.fontScale !== 100 || a11yPrefs.highLegibility
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80'
              }`}
              title="Acessibilidade: aumentar tamanho das fontes / zoom (salvo apenas para seu usuário)"
            >
              <span>A+</span>
              {(a11yPrefs.fontScale !== 100 || a11yPrefs.highLegibility) && (
                <span className="text-[10px] font-mono hidden sm:inline">
                  {a11yPrefs.fontScale}%
                </span>
              )}
            </button>

            {showA11yPopover && (
              <div className="absolute right-0 top-full mt-2 w-72 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl z-50 space-y-3.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-white">
                    <Eye className="w-4 h-4 text-emerald-600" />
                    <span>Acessibilidade &amp; Zoom</span>
                  </div>
                  <span className="text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {a11yPrefs.fontScale}%
                  </span>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block">
                    Tamanho do texto na tela
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {FONT_SCALE_PRESETS.map(preset => {
                      const active = a11yPrefs.fontScale === preset.value;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() => {
                            const updated = AppStore.saveUserAccessibilityPreferences(
                              currentCompany.id,
                              currentUser.id,
                              { fontScale: preset.value }
                            );
                            setA11yPrefs(updated);
                          }}
                          className={`py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                            active
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                          }`}
                        >
                          {preset.short}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const updated = AppStore.saveUserAccessibilityPreferences(
                          currentCompany.id,
                          currentUser.id,
                          { fontScale: Math.max(90, a11yPrefs.fontScale - 5) }
                        );
                        setA11yPrefs(updated);
                      }}
                      className="px-2.5 py-1 rounded-lg text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-emerald-500"
                    >
                      A-
                    </button>
                    <input
                      type="range"
                      min={90}
                      max={150}
                      step={5}
                      value={a11yPrefs.fontScale}
                      onChange={e => {
                        const updated = AppStore.saveUserAccessibilityPreferences(
                          currentCompany.id,
                          currentUser.id,
                          { fontScale: Number(e.target.value) }
                        );
                        setA11yPrefs(updated);
                      }}
                      className="flex-1 accent-emerald-600 cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const updated = AppStore.saveUserAccessibilityPreferences(
                          currentCompany.id,
                          currentUser.id,
                          { fontScale: Math.min(150, a11yPrefs.fontScale + 5) }
                        );
                        setA11yPrefs(updated);
                      }}
                      className="px-2.5 py-1 rounded-lg text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-emerald-500"
                    >
                      A+
                    </button>
                  </div>
                </div>

                <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={a11yPrefs.highLegibility}
                    onChange={e => {
                      const updated = AppStore.saveUserAccessibilityPreferences(
                        currentCompany.id,
                        currentUser.id,
                        { highLegibility: e.target.checked }
                      );
                      setA11yPrefs(updated);
                    }}
                    className="mt-0.5 w-4 h-4 rounded text-emerald-600"
                  />
                  <span className="text-[11px] leading-snug">
                    <strong className="block text-slate-900 dark:text-white">Alto Destaque &amp; Contraste</strong>
                    <span className="text-slate-500 dark:text-slate-400">Escurece rótulos e reforça nomes de clientes e Nº de Série</span>
                  </span>
                </label>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      const updated = AppStore.saveUserAccessibilityPreferences(
                        currentCompany.id,
                        currentUser.id,
                        DEFAULT_ACCESSIBILITY_PREFS
                      );
                      setA11yPrefs(updated);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-emerald-600"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Restaurar (100%)</span>
                  </button>
                  <span className="text-[10px] text-slate-400 text-right truncate max-w-[140px]" title={`Salvo apenas para ${currentUser.full_name}. Não afeta impressão.`}>
                    Só p/ {currentUser.full_name.split(' ')[0]}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Light / Dark Mode Toggle Button */}
        <button
          type="button"
          onClick={toggleTheme}
          className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 flex items-center justify-center transition-all shadow-xs"
          title={theme === 'dark' ? 'Mudar para Modo Claro' : 'Mudar para Modo Escuro'}
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400 animate-in spin-in-180 duration-200" />
          ) : (
            <Moon className="w-4 h-4 text-slate-600 animate-in spin-in-180 duration-200" />
          )}
        </button>

        {/* Cloud & LAN Hub Sync Status Indicator */}
        <button
          type="button"
          data-tour="header-sync"
          onClick={() => {
            if (syncState.conflictCount > 0 && hasPermission('manage_company')) {
              router.push('/empresa?tab=sincronizacao');
              return;
            }
            if (hubState.usesHub) {
              setShowHubModal(true);
              return;
            }
            handleManualSync();
          }}
          disabled={isSyncing && !hubState.usesHub}
          className={`${hubState.needsHubAttention ? 'flex' : 'hidden sm:flex'} items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold transition-all shadow-xs ${
            syncState.conflictCount > 0
              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/40 hover:bg-rose-500/25'
              : !syncState.isOnline && syncState.lanHubConnected
              ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/40 hover:bg-purple-500/25'
              : !syncState.isOnline
              ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/30 hover:bg-amber-500/20'
              : (syncState.isSyncing || isSyncing)
              ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/30'
              : syncState.pendingCount > 0
              ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-800/60 hover:bg-amber-100'
              : hubState.needsHubAttention
              ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-700 hover:bg-amber-100'
              : syncState.mode === 'HYBRID_LAN_HUB' && syncState.lanHubConnected
              ? 'bg-purple-50 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200 dark:border-purple-800/60 hover:bg-purple-100'
              : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 hover:bg-emerald-100'
          }`}
          title={
            syncState.conflictCount > 0
              ? `${syncState.conflictCount} conflito(s) aguardando revisão. Clique para abrir Sincronização.`
              : !syncState.isOnline && syncState.lanHubConnected
              ? `Sem internet externa, mas conectado ao Hub Local LAN (${syncState.lanHubClients} terminal(is)). ${syncState.pendingCount} pendente(s) para a nuvem.`
              : !syncState.isOnline
              ? `Sem internet externa. ${syncState.pendingCount} mutações salvas localmente. Clique para tentar reconectar.`
              : (syncState.isSyncing || isSyncing)
              ? 'Transmitindo alterações para a nuvem...'
              : syncState.pendingCount > 0
              ? `${syncState.pendingCount} operações pendentes para subir. Clique para sincronizar agora.`
              : hubState.needsHubAttention
              ? 'Nuvem online, mas o Hub Local está desconectado neste PC. Clique para liberar o certificado e reconectar.'
              : syncState.mode === 'HYBRID_LAN_HUB' && syncState.lanHubConnected
              ? `Nível 2 ativo: Nuvem + Hub Local LAN sincronizando (${syncState.lanHubClients} PCs). Clique para ver status ou testar.`
              : 'Nuvem conectada e sincronizada. Clique para forçar atualização imediata.'
          }
        >
          {syncState.conflictCount > 0 ? (
            <>
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
              <span>Conflito ({syncState.conflictCount})</span>
            </>
          ) : !syncState.isOnline && syncState.lanHubConnected ? (
            <>
              <Server className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
              <span>Hub LAN Ativo ({syncState.pendingCount})</span>
            </>
          ) : !syncState.isOnline ? (
            <>
              <CloudOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>Offline ({syncState.pendingCount})</span>
            </>
          ) : (syncState.isSyncing || isSyncing) ? (
            <>
              <RefreshCw className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 animate-spin" />
              <span>Sincronizando...</span>
            </>
          ) : syncState.pendingCount > 0 ? (
            <>
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shadow-sm" />
              <span>{syncState.pendingCount} Pendente{syncState.pendingCount > 1 ? 's' : ''}</span>
            </>
          ) : hubState.needsHubAttention ? (
            <>
              <Server className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>Hub Desconectado</span>
            </>
          ) : syncState.mode === 'HYBRID_LAN_HUB' && syncState.lanHubConnected ? (
            <>
              <span className="w-2 h-2 rounded-full bg-purple-500 animate-pulse shadow-sm shadow-purple-500/50" />
              <span>Hub LAN + Nuvem</span>
            </>
          ) : (
            <>
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shadow-sm shadow-emerald-500/50" />
              <span>Nuvem Online</span>
            </>
          )}
        </button>

        {/* Public Tracking Link */}
        <Button
          variant="outline"
          size="sm"
          onClick={() => router.push('/acompanhar')}
          className="text-xs text-slate-600 dark:text-slate-300 gap-1.5 h-9 rounded-xl border-slate-200 dark:border-slate-700/80 hover:border-emerald-400 hidden md:flex font-semibold shadow-xs"
        >
          <QrCode className="w-3.5 h-3.5 text-emerald-600" />
          <span>Rastreio Online</span>
          <ExternalLink className="w-3 h-3 text-slate-400" />
        </Button>

        {/* Quick New Entry Primary Button */}
        {hasPermission('create_entry') && (
          <Button
            size="sm"
            data-tour="header-new-os"
            onClick={() => router.push('/entradas/nova')}
            className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 font-bold text-xs h-9 rounded-xl text-white shadow-md shadow-emerald-950/30 px-3 sm:px-4 transition-all hover:scale-[1.02]"
          >
            <PlusCircle className="w-4 h-4" />
            <span className="hidden md:inline">+ Nova Entrada / OS</span>
            <span className="md:hidden">+ Nova OS</span>
          </Button>
        )}

        {/* User Identity Header Pill */}
        {currentUser && (
          <div className="flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-slate-800">
            <div className="text-right hidden lg:block">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-tight">
                {currentUser.full_name}
              </p>
              {roleConfig && (
                <span className="text-[10px] text-slate-400 font-medium">
                  {roleConfig.label}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => logout()}
              className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-600 hover:text-rose-600 dark:text-slate-300 dark:hover:text-rose-400 border border-slate-200 dark:border-slate-700/80 flex items-center justify-center transition-colors shadow-xs"
              title="Sair do Sistema (Logout)"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

    </header>

      <KeyboardShortcutsModal
        isOpen={showShortcutsModal}
        onClose={() => setShowShortcutsModal(false)}
      />

      <HubConnectionModal
        isOpen={showHubModal}
        onClose={() => setShowHubModal(false)}
        syncState={syncState}
        companyId={currentCompany?.id || ''}
        companySettings={companySettings}
        onSyncCloudNow={handleManualSync}
        isSyncingCloud={isSyncing}
      />
    </>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { AppStore } from '@/lib/store';
import {
  DEFAULT_USER_UI_PREFS,
  DashboardWidgetsConfig,
  ShortcutActionId,
  SidebarMode,
  TableColumnConfig,
  UserUiPreferences,
  matchesShortcutEvent
} from '@/lib/user-ui-preferences';
import type { KanbanCardLayoutConfig } from '@/lib/kanban-card-layout';

export function useUserUiPreferences() {
  const { currentUser, currentCompany } = useAuth();
  const [uiPrefs, setUiPrefs] = useState<UserUiPreferences>(DEFAULT_USER_UI_PREFS);

  const reload = useCallback(() => {
    if (currentCompany?.id && currentUser?.id) {
      setUiPrefs(AppStore.getUserUiPreferences(currentCompany.id, currentUser.id));
    } else {
      setUiPrefs(DEFAULT_USER_UI_PREFS);
    }
  }, [currentCompany?.id, currentUser?.id]);

  useEffect(() => {
    reload();
    window.addEventListener('supreme_store_updated', reload);
    return () => window.removeEventListener('supreme_store_updated', reload);
  }, [reload]);

  const saveUiPrefs = useCallback(
    (patch: {
      sidebarMode?: SidebarMode;
      shortcuts?: Partial<Record<ShortcutActionId, string>>;
      tableColumns?: { entradas?: TableColumnConfig; dashboard?: TableColumnConfig };
      dashboardWidgets?: Partial<DashboardWidgetsConfig>;
      kanbanCardLayout?: KanbanCardLayoutConfig | null;
    }) => {
      if (!currentCompany?.id || !currentUser?.id) return DEFAULT_USER_UI_PREFS;
      const next = AppStore.saveUserUiPreferences(currentCompany.id, currentUser.id, patch);
      setUiPrefs(next);
      return next;
    },
    [currentCompany?.id, currentUser?.id]
  );

  return { uiPrefs, saveUiPrefs };
}

export function useSaveShortcut(enabled: boolean, onTrigger: () => void) {
  const { uiPrefs } = useUserUiPreferences();

  useEffect(() => {
    if (!enabled) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (matchesShortcutEvent(e, uiPrefs.shortcuts.global_save)) {
        e.preventDefault();
        onTrigger();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, onTrigger, uiPrefs.shortcuts.global_save]);
}

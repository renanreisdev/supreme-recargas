'use client';

import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { Profile, Company, UserRole } from '@/types';
import { MOCK_PROFILES, MOCK_COMPANY_SUPREME, AppStore } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { logoutViaAuthBridge, syncUserAuthViaBridge } from '@/lib/auth-bridge';
import { toast } from '@/lib/toast';

const AUTH_STORAGE_KEY = 'supreme_auth_user';
const AUTH_SESSION_KEY = 'supreme_session_token';
const IMPERSONATION_STORAGE_KEY = 'agilos_impersonated_tenant';

export function evaluateUserPermission(
  user: Profile | null | undefined,
  permission: string
): boolean {
  if (!user) return false;
  if (user.role === 'SUPER_ADMIN') return true;

  // 1. Check if user has explicit granular override in custom_permissions
  if (user.custom_permissions && typeof user.custom_permissions[permission] === 'boolean') {
    return user.custom_permissions[permission];
  }

  // 2. Check if user belongs to a permission group
  if (user.group_id) {
    try {
      const groups = AppStore.getPermissionGroups(user.tenant_id);
      const group = groups.find(g => g.id === user.group_id);
      if (group && group.permissions && typeof group.permissions[permission] === 'boolean') {
        return group.permissions[permission];
      }
    } catch {
      // fallback to role
    }
  }

  // 3. Fallback to base role permissions
  switch (permission) {
    case 'manage_company':
    case 'manage_users':
    case 'manage_models':
    case 'manage_services':
    case 'manage_prices':
    case 'customize_kanban':
    case 'view_financial_reports':
    case 'view_revenue_dashboard':
    case 'view_audit_logs':
    case 'edit_entry':
    case 'edit_delivered_order':
    case 'reopen_entry':
    case 'delete_entry':
    case 'close_uncompleted_entry':
    case 'apply_discount_on_delivery':
    case 'change_assigned_technician':
    case 'transfer_assigned_tech_order':
    case 'edit_other_technician_orders':
    case 'adjust_item_services':
    case 'change_item_model':
    case 'orders_edit':
    case 'orders_cancel':
    case 'orders_reopen':
    case 'orders_discount':
    case 'catalog_manage':
    case 'allow_zero_value_delivery':
    case 'cash_register_view_expected':
    case 'manage_pickup_reminders':
      return user.role === 'ADMINISTRADOR';

    case 'view_dashboard':
      return ['ADMINISTRADOR', 'ATENDENTE', 'TECNICO'].includes(user.role);

    case 'create_entry':
    case 'view_entries':
    case 'view_pickup_reminders':
    case 'register_delivery':
    case 'print_ticket':
    case 'view_customers':
    case 'create_customer':
    case 'edit_customer':
    case 'orders_view':
    case 'orders_create':
    case 'orders_print':
    case 'cash_register_operate':
    case 'cash_register_sangria':
    case 'cash_register_close':
      return ['ADMINISTRADOR', 'ATENDENTE'].includes(user.role);

    case 'technical_workbench':
    case 'register_weight':
    case 'register_diagnosis':
    case 'update_tech_status':
    case 'technical_update':
      return ['ADMINISTRADOR', 'TECNICO'].includes(user.role);

    default:
      return false;
  }
}

export function resolveDefaultHomeRoute(
  user: Profile | null | undefined,
  checkPerm?: (permission: string) => boolean
): string {
  if (!user) return '/login';
  if (user.role === 'SUPER_ADMIN') return '/super-admin';

  const check = checkPerm || ((perm: string) => evaluateUserPermission(user, perm));

  if (check('view_dashboard')) return '/dashboard';
  if (check('view_entries') || check('orders_view')) return '/entradas';
  if (check('create_entry') || check('orders_create')) return '/entradas/nova';
  if (check('technical_workbench')) return '/bancada';
  if (check('view_pickup_reminders') || check('register_delivery')) return '/retiradas';
  if (check('view_customers')) return '/clientes';
  if (check('cash_register_operate')) return '/caixa';
  if (check('view_financial_reports')) return '/relatorios';
  if (check('manage_company') || check('manage_users')) return '/empresa';

  return '/entradas';
}

export function getBrowserDeviceDescription(): string {
  if (typeof window === 'undefined') return 'Dispositivo Web';
  const ua = window.navigator.userAgent;
  let browser = 'Navegador Web';
  let os = 'Desktop';

  if (ua.includes('Win')) os = 'Windows';
  else if (ua.includes('Mac')) os = 'macOS';
  else if (ua.includes('Linux')) os = 'Linux';
  else if (ua.includes('Android')) os = 'Android';
  else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS (Apple)';

  if (ua.includes('Edg/')) browser = 'Edge';
  else if (ua.includes('Chrome/')) browser = 'Chrome';
  else if (ua.includes('Safari/') && !ua.includes('Chrome')) browser = 'Safari';
  else if (ua.includes('Firefox/')) browser = 'Firefox';

  return `${os} • ${browser}`;
}

export type LogoutReason = 'manual' | 'concurrent_session' | 'inactivity';

interface AuthContextType {
  currentUser: Profile | null;
  currentCompany: Company;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string, force?: boolean) => Promise<{
    success: boolean;
    user?: Profile;
    error?: string;
    requiresConfirmation?: boolean;
    activeDevice?: string;
    activeAt?: string;
  }>;
  logout: (reason?: LogoutReason) => void;
  changePassword: (newPassword: string, resetMustChange?: boolean, currentPassword?: string) => { success: boolean; error?: string };
  updateMyInactivityTimeout: (minutes: number) => boolean;
  setCurrentUser: (user: Profile | null) => void;
  hasPermission: (permission: string) => boolean;
  refreshUser: () => void;
  impersonatedTenantId: string | null;
  impersonateCompany: (tenantId: string | null) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUserState] = useState<Profile | null>(null);
  const [impersonatedTenantId, setImpersonatedTenantId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  const lastActivityRef = useRef<number>(Date.now());
  const isLoggingOutRef = useRef<boolean>(false);

  const impersonateCompany = useCallback((tenantId: string | null) => {
    setImpersonatedTenantId(tenantId);
    if (typeof window !== 'undefined') {
      if (tenantId) {
        sessionStorage.setItem(IMPERSONATION_STORAGE_KEY, tenantId);
        AppStore.initRealtime(tenantId);
        AppStore.syncFromSupabase(tenantId);
      } else {
        sessionStorage.removeItem(IMPERSONATION_STORAGE_KEY);
      }
    }
  }, []);

  const currentCompany: Company = React.useMemo(() => {
    if (currentUser?.role === 'SUPER_ADMIN' && impersonatedTenantId) {
      return AppStore.getCompany(impersonatedTenantId);
    }
    if (currentUser?.tenant_id) {
      return AppStore.getCompany(currentUser.tenant_id);
    }
    return MOCK_COMPANY_SUPREME;
  }, [currentUser, impersonatedTenantId]);

  const setCurrentUser = useCallback((user: Profile | null) => {
    setCurrentUserState(user);
    if (typeof window !== 'undefined') {
      if (user) {
        const safeUser = { ...user };
        delete safeUser.password;
        localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(safeUser));
        if (user.active_session_token) {
          localStorage.setItem(AUTH_SESSION_KEY, user.active_session_token);
        }
        if (user.tenant_id) {
          AppStore.initRealtime(user.tenant_id);
        }
      } else {
        localStorage.removeItem(AUTH_STORAGE_KEY);
        localStorage.removeItem(AUTH_SESSION_KEY);
      }
    }
  }, []);

  const logout = useCallback((reason: LogoutReason = 'manual') => {
    if (isLoggingOutRef.current) return;
    isLoggingOutRef.current = true;

    if (currentUser && reason === 'manual') {
      AppStore.logLogout(currentUser);
      void logoutViaAuthBridge();
    }
    void supabase.auth.signOut().catch(() => {});

    setCurrentUser(null);
    setImpersonatedTenantId(null);

    if (typeof window !== 'undefined') {
      localStorage.removeItem(AUTH_STORAGE_KEY);
      localStorage.removeItem(AUTH_SESSION_KEY);
      sessionStorage.removeItem(IMPERSONATION_STORAGE_KEY);
    }

    if (reason === 'concurrent_session') {
      toast.warning('Esta conta foi conectada em outro dispositivo. Sessão encerrada.');
      router.push('/login?reason=concurrent_session');
    } else if (reason === 'inactivity') {
      toast.info('Sua sessão foi encerrada automaticamente por inatividade.');
      router.push('/login?reason=inactivity');
    } else {
      router.push('/login');
    }

    setTimeout(() => {
      isLoggingOutRef.current = false;
    }, 1000);
  }, [currentUser, router, setCurrentUser]);

  // Load session from localStorage on boot
  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        const stored = localStorage.getItem(AUTH_STORAGE_KEY);
        const storedToken = localStorage.getItem(AUTH_SESSION_KEY);

        if (stored) {
          const parsed: Profile = JSON.parse(stored);
          const all = AppStore.getAllProfiles();
          const fresh = all.find(u => u.id === parsed.id || u.email.toLowerCase() === parsed.email?.toLowerCase()) || parsed;

          if (fresh && fresh.is_active !== false) {
            // Check if concurrent session invalidation occurred while offline
            if (storedToken && fresh.active_session_token && fresh.active_session_token !== storedToken) {
              localStorage.removeItem(AUTH_STORAGE_KEY);
              localStorage.removeItem(AUTH_SESSION_KEY);
              router.replace('/login?reason=concurrent_session');
              return;
            }

            // Also check remote database session token immediately
            AppStore.fetchRemoteProfileSession(fresh.id).then(remote => {
              if (remote) {
                if (remote.is_active === false) {
                  localStorage.removeItem(AUTH_STORAGE_KEY);
                  localStorage.removeItem(AUTH_SESSION_KEY);
                  router.replace('/login');
                  return;
                }
                if (storedToken && remote.active_session_token && remote.active_session_token !== storedToken) {
                  localStorage.removeItem(AUTH_STORAGE_KEY);
                  localStorage.removeItem(AUTH_SESSION_KEY);
                  router.replace('/login?reason=concurrent_session');
                }
              }
            }).catch(() => {});

            setCurrentUserState(fresh);
            if (typeof navigator === 'undefined' || navigator.onLine !== false) {
              supabase.auth.getSession().then(({ data: sessionData }) => {
                if (!sessionData?.session) {
                  localStorage.removeItem(AUTH_STORAGE_KEY);
                  localStorage.removeItem(AUTH_SESSION_KEY);
                  sessionStorage.removeItem(IMPERSONATION_STORAGE_KEY);
                  setCurrentUserState(null);
                  toast.info('Atualização de segurança aplicada. Faça login novamente para continuar.');
                  router.replace('/login');
                }
              }).catch(() => {});
            }
            if (fresh.role === 'SUPER_ADMIN') {
              const savedImpersonation = sessionStorage.getItem(IMPERSONATION_STORAGE_KEY);
              if (savedImpersonation) {
                setImpersonatedTenantId(savedImpersonation);
                AppStore.initRealtime(savedImpersonation);
                AppStore.syncFromSupabase(savedImpersonation);
              } else {
                AppStore.syncFromSupabase();
              }
            } else if (fresh.tenant_id) {
              AppStore.initRealtime(fresh.tenant_id);
              AppStore.syncFromSupabase(fresh.tenant_id);
            } else {
              AppStore.syncFromSupabase();
            }
          } else {
            localStorage.removeItem(AUTH_STORAGE_KEY);
            localStorage.removeItem(AUTH_SESSION_KEY);
          }
        }
      }
    } catch (e) {
      console.error('Error loading session:', e);
    } finally {
      setIsLoading(false);
    }
  }, [router]);

  // User activity tracker for inactivity auto-logout
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const recordActivity = () => {
      lastActivityRef.current = Date.now();
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'];
    events.forEach(evt => window.addEventListener(evt, recordActivity, { passive: true }));

    return () => {
      events.forEach(evt => window.removeEventListener(evt, recordActivity));
    };
  }, []);

  // Periodic Watchdog: Single Active Session Enforcement & Inactivity Timeout
  useEffect(() => {
    if (!currentUser || typeof window === 'undefined') return;

    const interval = setInterval(() => {
      if (isLoggingOutRef.current) return;

      // 1. Inactivity Timeout Check
      const timeoutMinutes = AppStore.getUserInactivityTimeout(currentUser.id);
      if (timeoutMinutes > 0) {
        const idleMs = Date.now() - lastActivityRef.current;
        const maxIdleMs = timeoutMinutes * 60 * 1000;
        if (idleMs >= maxIdleMs) {
          logout('inactivity');
          return;
        }
      }

      // 2. Single Active Session Check (Concurrent Login Detection)
      const localToken = localStorage.getItem(AUTH_SESSION_KEY);
      if (localToken) {
        // Fast in-memory check
        const all = AppStore.getAllProfiles();
        const fresh = all.find(p => p.id === currentUser.id);
        if (fresh && fresh.active_session_token && fresh.active_session_token !== localToken) {
          logout('concurrent_session');
          return;
        }

        // Direct real-time check against Supabase database
        AppStore.fetchRemoteProfileSession(currentUser.id).then(remote => {
          if (!remote) return;
          if (remote.is_active === false) {
            logout('manual');
            return;
          }
          if (remote.active_session_token && remote.active_session_token !== localToken) {
            logout('concurrent_session');
          }
        }).catch(() => {});
      }
    }, 2500);

    return () => clearInterval(interval);
  }, [currentUser, logout]);

  const login = async (
    email: string,
    password: string,
    force: boolean = false
  ): Promise<{
    success: boolean;
    user?: Profile;
    error?: string;
    requiresConfirmation?: boolean;
    activeDevice?: string;
    activeAt?: string;
  }> => {
    try {
      const deviceInfo = {
        device: getBrowserDeviceDescription()
      };
      const res = await AppStore.authenticateAsync(email, password, deviceInfo, force);
      
      if (res.requiresConfirmation) {
        return {
          success: false,
          requiresConfirmation: true,
          user: res.user,
          activeDevice: res.activeDevice,
          activeAt: res.activeAt
        };
      }

      const user = res.user;
      setCurrentUser(user);
      lastActivityRef.current = Date.now();

      if (user.tenant_id) {
        AppStore.syncFromSupabase(user.tenant_id);
      } else {
        AppStore.syncFromSupabase();
      }
      return { success: true, user };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Falha ao autenticar.' };
    }
  };

  const changePassword = (
    newPassword: string,
    resetMustChange: boolean = false,
    currentPassword?: string
  ): { success: boolean; error?: string } => {
    if (!currentUser) return { success: false, error: 'Usuário não autenticado.' };
    try {
      const localProfile = AppStore.getAllProfiles().find(p => p.id === currentUser.id);
      if (!localProfile?.password) {
        if (!resetMustChange && (!currentPassword || !currentPassword.trim())) {
          return { success: false, error: 'Informe a sua senha atual para confirmar a alteração.' };
        }
        if (!newPassword || newPassword.trim().length < 6) {
          return { success: false, error: 'A nova senha deve ter no mínimo 6 caracteres.' };
        }
        void syncUserAuthViaBridge({
          targetUserId: currentUser.id,
          currentPassword,
          password: newPassword,
          mustChangePassword: false
        }).catch((err) => {
          toast.error(err?.message || 'Não foi possível atualizar a senha no servidor.');
        });
        const updatedLocal = { ...currentUser, must_change_password: false };
        setCurrentUser(updatedLocal);
        return { success: true };
      }

      const updated = resetMustChange
        ? AppStore.changeUserPassword(currentUser.id, newPassword, currentUser.full_name, true)
        : AppStore.changeOwnPassword(currentUser.id, currentPassword || '', newPassword);
      setCurrentUser(updated);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erro ao alterar senha.' };
    }
  };

  const updateMyInactivityTimeout = useCallback((minutes: number): boolean => {
    if (!currentUser) return false;
    try {
      AppStore.updateUserInactivityTimeout(currentUser.id, minutes, currentUser.full_name);
      setCurrentUserState(prev => prev ? { ...prev, inactivity_timeout_minutes: minutes } : null);
      if (typeof window !== 'undefined') {
        const stored = localStorage.getItem(AUTH_STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          parsed.inactivity_timeout_minutes = minutes;
          localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(parsed));
        }
      }
      return true;
    } catch (e) {
      console.error('Error updating my inactivity timeout:', e);
      return false;
    }
  }, [currentUser]);

  const refreshUser = () => {
    if (!currentUser) return;
    try {
      const all = AppStore.getAllProfiles();
      const found = all.find(p => p.id === currentUser.id);
      if (found) {
        setCurrentUser(found);
      }
    } catch (e) {
      // fallback
    }
  };

  const hasPermission = (permission: string): boolean => {
    return evaluateUserPermission(currentUser, permission);
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        currentCompany,
        isAuthenticated: !!currentUser,
        isLoading,
        login,
        logout,
        changePassword,
        updateMyInactivityTimeout,
        setCurrentUser,
        hasPermission,
        refreshUser,
        impersonatedTenantId,
        impersonateCompany
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth deve ser usado dentro de um AuthProvider');
  }
  return context;
}

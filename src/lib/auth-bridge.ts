import { supabase } from '@/lib/supabase';
import {
  Company,
  CompanySettings,
  Plan,
  Profile,
  Subscription
} from '@/types';

export interface AuthBridgeSession {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
}

export interface LoginViaAuthBridgeResult {
  ok: boolean;
  requiresConfirmation?: boolean;
  activeDevice?: string;
  activeAt?: string | null;
  session?: AuthBridgeSession;
  user?: Profile;
  company?: Company | null;
  plans?: Plan[];
  subscription?: Subscription | null;
  settings?: CompanySettings | null;
  error?: string;
}

export interface RegisterCompanyViaAuthBridgeResult {
  ok: boolean;
  session?: AuthBridgeSession | null;
  user?: Profile;
  company?: Company;
  subscription?: Subscription | null;
  plans?: Plan[];
  error?: string;
}

export class AuthBridgeHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'AuthBridgeHttpError';
    this.status = status;
  }
}

function getAuthEndpointConfig(): { endpointUrl: string; anonKey: string } | null {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return null;
  return {
    endpointUrl: `${supabaseUrl}/functions/v1/agilos-auth`,
    anonKey
  };
}

function getStoredSessionToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem('supreme_session_token');
  } catch {
    return null;
  }
}

async function postAuthBridge<T = any>(
  payload: Record<string, unknown>,
  bearerJwt?: string,
  extraHeaders?: Record<string, string>
): Promise<T> {
  const cfg = getAuthEndpointConfig();
  if (!cfg) {
    throw new Error('Configuração Supabase indisponível.');
  }

  const resp = await fetch(cfg.endpointUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: cfg.anonKey,
      Authorization: `Bearer ${bearerJwt || cfg.anonKey}`,
      ...(extraHeaders || {})
    },
    body: JSON.stringify(payload)
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data?.ok === false) {
    throw new AuthBridgeHttpError(
      data?.error || `Falha na autenticação (HTTP ${resp.status}).`,
      resp.status
    );
  }
  return data as T;
}

export async function loginViaAuthBridge(params: {
  email: string;
  password: string;
  device?: string;
  force?: boolean;
}): Promise<LoginViaAuthBridgeResult> {
  return postAuthBridge<LoginViaAuthBridgeResult>({
    action: 'login',
    email: params.email,
    password: params.password,
    device: params.device || 'Navegador Web',
    force: Boolean(params.force)
  });
}

export async function registerCompanyViaAuthBridge(params: {
  tradeName: string;
  corporateName?: string;
  cnpj?: string;
  phone: string;
  city?: string;
  state?: string;
  segment: string;
  adminName?: string;
  adminEmail: string;
  adminPassword: string;
  planId?: string;
  device?: string;
}): Promise<RegisterCompanyViaAuthBridgeResult> {
  return postAuthBridge<RegisterCompanyViaAuthBridgeResult>({
    action: 'register_company',
    ...params
  });
}

export async function requestPasswordResetViaAuthBridge(params: {
  email: string;
  redirectTo?: string;
}): Promise<{ ok: boolean; message?: string }> {
  return postAuthBridge<{ ok: boolean; message?: string }>({
    action: 'request_password_reset',
    email: params.email,
    redirectTo: params.redirectTo
  });
}

export async function syncUserAuthViaBridge(params: {
  targetUserId: string;
  email?: string;
  password?: string;
  currentPassword?: string;
  isActive?: boolean;
  mustChangePassword?: boolean;
}): Promise<{ ok: boolean; emailChanged?: boolean; user?: Profile; error?: string }> {
  if (typeof window === 'undefined') return { ok: false };
  const { data } = await supabase.auth.getSession();
  const jwt = data?.session?.access_token;
  if (!jwt) return { ok: false, error: 'Sessão JWT indisponível.' };

  const sessionToken = getStoredSessionToken();
  return postAuthBridge<{ ok: boolean; emailChanged?: boolean; user?: Profile; error?: string }>(
    {
      action: 'sync_user_auth',
      ...params
    },
    jwt,
    sessionToken ? { 'x-agilos-session-token': sessionToken } : undefined
  );
}

export async function logoutViaAuthBridge(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const { data } = await supabase.auth.getSession();
    const jwt = data?.session?.access_token;
    const sessionToken = getStoredSessionToken();
    if (jwt) {
      await postAuthBridge(
        { action: 'logout' },
        jwt,
        sessionToken ? { 'x-agilos-session-token': sessionToken } : undefined
      ).catch(() => {});
    }
  } catch {
    // ignore network errors on logout
  }
}

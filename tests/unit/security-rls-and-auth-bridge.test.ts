import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { AppStore, MOCK_COMPANY_SUPREME } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { loginViaAuthBridge } from '@/lib/auth-bridge';

describe('Parte 1 AppSec: Supabase Auth JWT Bridge, RLS Estrito, Anti-Escalonamento e Auditoria Imutável', () => {
  const memStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;
  const origFetch = globalThis.fetch;
  const origUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const origAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    memStorage.clear();
    const fakeStorage = {
      getItem: (k: string) => memStorage.get(k) ?? null,
      setItem: (k: string, v: string) => memStorage.set(k, String(v)),
      removeItem: (k: string) => memStorage.delete(k),
      clear: () => memStorage.clear()
    };

    (globalThis as any).window = {
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      localStorage: fakeStorage,
      location: {
        protocol: 'https:',
        hostname: 'agilos.supremeapps.com.br',
        origin: 'https://agilos.supremeapps.com.br'
      }
    };
    (globalThis as any).localStorage = fakeStorage;
    if (typeof (globalThis as any).CustomEvent === 'undefined') {
      (globalThis as any).CustomEvent = class CustomEvent {
        type: string;
        detail: any;
        constructor(type: string, init?: any) {
          this.type = type;
          this.detail = init?.detail;
        }
      };
    }
    vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
    globalThis.fetch = origFetch;
    if (origUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = origUrl;
    if (origAnon === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = origAnon;
  });

  it('deve conter todas as travas de RLS estrito, anti-escalonamento e auditoria imutável nas migrations 0028 e 0029', () => {
    const mig0028 = fs.readFileSync(
      path.join(process.cwd(), 'supabase', 'migrations', '0028_strict_rls_auth_rbac_audit_immutability.sql'),
      'utf8'
    );
    const mig0029 = fs.readFileSync(
      path.join(process.cwd(), 'supabase', 'migrations', '0029_strict_rls_tenant_tables.sql'),
      'utf8'
    );

    expect(mig0028).toContain('CREATE OR REPLACE FUNCTION public.current_tenant_id()');
    expect(mig0028).toContain('CREATE OR REPLACE FUNCTION public.current_user_role()');
    expect(mig0028).toContain('CREATE OR REPLACE FUNCTION public.current_user_has_permission(p_perm TEXT)');
    expect(mig0028).toContain('CREATE OR REPLACE FUNCTION public.enforce_profile_security_and_plan_limit()');
    expect(mig0028).toContain('CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()');
    expect(mig0028).toContain('CREATE OR REPLACE FUNCTION public.stamp_audit_log_actor()');
    expect(mig0028).toContain('REVOKE ALL ON FUNCTION public.generate_next_service_order_number(UUID) FROM PUBLIC, anon;');
    expect(mig0028).toContain('audit_logs_insert_strict');
    expect(mig0028).toContain('audit_logs_select_authorized');
    expect(mig0029).toContain('tenant_strict_');
    expect(mig0029).toContain("'service_orders'");
    expect(mig0029).toContain("'customers'");
    expect(mig0029).toContain("'cash_registers'");
  });

  it('deve autenticar via agilos-auth, hidratar sessão JWT no Supabase e bloquear fallback local em erro 401', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key-test';

    const setSessionSpy = vi
      .spyOn(supabase.auth, 'setSession')
      .mockResolvedValue({ data: { session: null, user: null }, error: null } as any);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        session: {
          access_token: 'jwt-access-123',
          refresh_token: 'jwt-refresh-456',
          expires_at: 9999999999
        },
        user: {
          id: 'd4000000-0000-0000-0000-000000000001',
          tenant_id: MOCK_COMPANY_SUPREME.id,
          full_name: 'Carlos Oliveira (Admin)',
          email: 'admin@supreme.com.br',
          role: 'ADMINISTRADOR',
          is_active: true,
          active_session_token: 'sess-tok-777',
          created_at: '2026-01-01T00:00:00Z'
        },
        company: MOCK_COMPANY_SUPREME,
        plans: [],
        subscription: null,
        settings: null
      })
    });
    globalThis.fetch = fetchMock as any;

    const directRes = await loginViaAuthBridge({
      email: 'admin@supreme.com.br',
      password: 'Password123!',
      device: 'Vitest',
      force: true
    });
    expect(directRes.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.supabase.co/functions/v1/agilos-auth',
      expect.objectContaining({ method: 'POST' })
    );

    const authRes = await AppStore.authenticateAsync(
      'admin@supreme.com.br',
      'Password123!',
      { device: 'Vitest' },
      true
    );
    expect(setSessionSpy).toHaveBeenCalledWith({
      access_token: 'jwt-access-123',
      refresh_token: 'jwt-refresh-456'
    });
    expect(authRes.user.active_session_token).toBe('sess-tok-777');
    expect((authRes.user as any).password).toBeUndefined();

    // Em caso de HTTP 401 do agilos-auth, não deve fazer fallback local mesmo se houver cache
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ ok: false, error: 'E-mail ou senha incorretos.' })
    });

    await expect(
      AppStore.authenticateAsync('admin@supreme.com.br', 'admin123', { device: 'Vitest' }, true)
    ).rejects.toThrow('E-mail ou senha incorretos.');
  });
});

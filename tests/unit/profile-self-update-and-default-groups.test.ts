import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { AppStore, buildDefaultPermissionGroupsForTenant } from '@/lib/store';
import { evaluateUserPermission } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';

const ROOT = process.cwd();

describe('Correção profiles UPDATE (42501), fila offline e grupos padrão Administrador/Atendente/Técnico', () => {
  const memStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;
  const origFetch = globalThis.fetch;
  const origUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const origAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const origNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    memStorage.clear();
    const fakeStorage = {
      getItem: (k: string) => memStorage.get(k) ?? null,
      setItem: (k: string, v: string) => memStorage.set(k, String(v)),
      removeItem: (k: string) => memStorage.delete(k),
      clear: () => memStorage.clear(),
    };

    (globalThis as any).window = {
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      localStorage: fakeStorage,
      location: {
        protocol: 'https:',
        hostname: 'agilos.supremeapps.com.br',
        origin: 'https://agilos.supremeapps.com.br',
      },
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
    (process.env as any).NODE_ENV = origNodeEnv;
  });

  it('1. Migration 0037 refina enforce_profile_security_and_plan_limit e garante seed dos grupos base', () => {
    const migSql = fs.readFileSync(
      path.join(ROOT, 'supabase', 'migrations', '0037_profile_self_update_and_default_groups.sql'),
      'utf8'
    );

    expect(migSql).toContain('CREATE OR REPLACE FUNCTION public.enforce_profile_security_and_plan_limit()');
    expect(migSql).toContain("v_caller_role IS DISTINCT FROM 'ADMINISTRADOR'");
    expect(migSql).toContain('NEW.role IS DISTINCT FROM OLD.role');
    expect(migSql).toContain('NEW.email IS DISTINCT FROM OLD.email');
    expect(migSql).toContain('NEW.password IS DISTINCT FROM OLD.password');
    expect(migSql).toContain('NEW.must_change_password IS DISTINCT FROM OLD.must_change_password');
    expect(migSql).toContain('NEW.tenant_id IS DISTINCT FROM OLD.tenant_id');
    expect(migSql).toContain('NEW.is_active IS DISTINCT FROM OLD.is_active');
    expect(migSql).toContain('NEW.active_session_token IS NOT NULL');
    expect(migSql).toContain('NEW.custom_permissions IS DISTINCT FROM OLD.custom_permissions');
    expect(migSql).toContain('NEW.group_id IS DISTINCT FROM OLD.group_id');
    expect(migSql).toContain('NEW.max_discount_percent IS DISTINCT FROM OLD.max_discount_percent');
    expect(migSql).toContain('CREATE OR REPLACE FUNCTION public.seed_default_permission_groups_for_tenant(p_tenant_id UUID)');
    expect(migSql).toContain('CREATE TRIGGER trg_seed_company_default_permission_groups');

    const agilosAuthSrc = fs.readFileSync(
      path.join(ROOT, 'supabase', 'functions', 'agilos-auth', 'index.ts'),
      'utf8'
    );
    expect(agilosAuthSrc).toContain('seed_default_permission_groups_for_tenant');
    expect(agilosAuthSrc).toContain('group_id: tenantAdminGroup?.id || null');
  });

  it('2. buildDefaultPermissionGroupsForTenant cria Administrador, Atendente e Técnico vinculados ao tenant', () => {
    const groups = buildDefaultPermissionGroupsForTenant('tenant-xyz-123');
    expect(groups).toHaveLength(3);

    const adminGroup = groups.find(g => g.default_role === 'ADMINISTRADOR');
    const attendantGroup = groups.find(g => g.default_role === 'ATENDENTE');
    const techGroup = groups.find(g => g.default_role === 'TECNICO');

    expect(adminGroup).toBeDefined();
    expect(adminGroup?.id).toBe('default-admin-tenant-xyz-123');
    expect(adminGroup?.tenant_id).toBe('tenant-xyz-123');
    expect(adminGroup?.is_system_default).toBe(true);
    expect(adminGroup?.default_max_discount_percent).toBe(100);
    expect(adminGroup?.permissions.view_dashboard).toBe(true);
    expect(adminGroup?.permissions.manage_company).toBe(true);
    expect(adminGroup?.permissions.manage_users).toBe(true);

    expect(attendantGroup?.default_role).toBe('ATENDENTE');
    expect(attendantGroup?.is_system_default).toBe(true);
    expect(techGroup?.default_role).toBe('TECNICO');
    expect(techGroup?.is_system_default).toBe(true);
  });

  it('3. AppStore.addCompany semeia os 3 grupos base da empresa e vincula o admin inicial ao grupo Administrador', () => {
    vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);

    const company = AppStore.addCompany(
      { trade_name: 'Loja Teste RBAC', corporate_name: 'Loja Teste LTDA' },
      { fullName: 'Admin Loja', email: 'admin@lojateste.com.br', password: 'Password@123' }
    );

    const tenantGroups = AppStore.getPermissionGroups(company.id).filter(g => g.tenant_id === company.id);
    expect(tenantGroups.map(g => g.default_role).sort()).toEqual([
      'ADMINISTRADOR',
      'ATENDENTE',
      'TECNICO',
    ]);

    const adminProfile = AppStore.getAllProfiles().find(p => p.email === 'admin@lojateste.com.br');
    expect(adminProfile?.group_id).toBe(`default-admin-${company.id}`);
    expect(adminProfile?.group_name).toBe('Administrador');
  });

  it('4. changeOwnPassword e updateUser não enfileiram UPDATE direto de credenciais quando agilos-auth está ativo', async () => {
    const enqueueSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);
    const company = AppStore.addCompany(
      { trade_name: 'Loja Auth Bridge' },
      { fullName: 'Fabio Admin', email: 'fabio@bridge.com.br', password: 'OldPassword@1' }
    );
    const adminUser = AppStore.getAllProfiles().find(p => p.email === 'fabio@bridge.com.br')!;
    enqueueSpy.mockClear();

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    (process.env as any).NODE_ENV = 'production';

    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { access_token: 'jwt-token-abc' } },
      error: null,
    } as any);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
    });
    globalThis.fetch = fetchMock as any;

    AppStore.changeOwnPassword(adminUser.id, 'OldPassword@1', 'NewPassword@2');
    await Promise.resolve();

    const directPasswordUpdateCalls = enqueueSpy.mock.calls.filter(
      c => c[0]?.table === 'profiles' && c[0]?.action === 'UPDATE'
    );
    expect(directPasswordUpdateCalls).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, reqInit] = fetchMock.mock.calls[0];
    const body = JSON.parse(String(reqInit?.body || '{}'));
    expect(body.action).toBe('sync_user_auth');
    expect(body.currentPassword).toBe('OldPassword@1');
    expect(body.password).toBe('NewPassword@2');
    expect(body.mustChangePassword).toBe(false);

    enqueueSpy.mockClear();
    AppStore.updateUser(
      adminUser.id,
      { full_name: 'Fabio Atualizado', email: 'fabio2@bridge.com.br', password: 'NewPassword@3' },
      'Fabio Admin'
    );

    const profileUpdateCalls = enqueueSpy.mock.calls.filter(c => c[0]?.table === 'profiles' && c[0]?.action === 'UPDATE');
    expect(profileUpdateCalls).toHaveLength(1);
    expect(profileUpdateCalls[0][0].payload).toEqual({ full_name: 'Fabio Atualizado' });
    expect(profileUpdateCalls[0][0].payload.password).toBeUndefined();
    expect(profileUpdateCalls[0][0].payload.email).toBeUndefined();
    expect(company.id).toBeTruthy();
  });

  it('5. flushOfflineQueue descarta mutações legadas de credenciais presas em 42501 e recupera update de permissões de Admin', async () => {
    const queue = [
      {
        id: 'mut-auth-stuck',
        table: 'profiles',
        action: 'UPDATE',
        payload: { password: 'pbkdf2_sha256:600000:aa:bb', must_change_password: false },
        matchField: 'id',
        matchValue: 'user-1',
        created_at: '2026-12-09T00:00:00Z',
        retry_count: 10,
        status: 'CONFLICT',
        last_error: 'Auto-escalonamento ou alteração própria de credenciais/privilégios bloqueado',
      },
      {
        id: 'mut-admin-perms-stuck',
        table: 'profiles',
        action: 'UPDATE',
        payload: { custom_permissions: { view_dashboard: true } },
        matchField: 'id',
        matchValue: 'user-1',
        created_at: '2026-12-09T00:01:00Z',
        retry_count: 10,
        status: 'CONFLICT',
        last_error: 'Auto-escalonamento ou alteração própria de credenciais/privilégios bloqueado',
      },
      {
        id: 'mut-non-admin-denied',
        table: 'profiles',
        action: 'UPDATE',
        payload: { custom_permissions: { manage_company: true } },
        matchField: 'id',
        matchValue: 'user-2',
        created_at: '2026-12-09T00:02:00Z',
        retry_count: 0,
        status: 'PENDING',
      },
    ];
    localStorage.setItem('supreme_recargas_offline_queue_v1', JSON.stringify(queue));

    const eqSpy = vi.fn((_field: string, val: string) => {
      if (val === 'user-1') return Promise.resolve({ error: null });
      return Promise.resolve({
        error: {
          code: '42501',
          message: 'Auto-escalonamento ou alteração própria de credenciais/privilégios bloqueado',
        },
      });
    });
    const updateSpy = vi.fn(() => ({ eq: eqSpy }));
    const fromSpy = vi.spyOn(supabase, 'from').mockImplementation(((table: string) => {
      if (table === 'profiles') return { update: updateSpy } as any;
      return {} as any;
    }) as any);

    const res = await AppStore.flushOfflineQueue();
    expect(fromSpy).toHaveBeenCalledWith('profiles');
    expect(res.processed).toBe(2); // mut-auth-stuck descartada + mut-admin-perms-stuck recuperada e executada
    expect(res.failed).toBe(1);

    const remaining = AppStore.getOfflineQueue();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe('mut-non-admin-denied');
    expect(remaining[0].status).toBe('CONFLICT');
    expect(remaining[0].retry_count).toBe(1);
  });

  it('6. updateUserPermissions permite editar o grupo do usuário atomicamente, atualizando role e herdando permissões do novo grupo', () => {
    const enqueueSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);
    const company = AppStore.addCompany(
      { trade_name: 'Loja Edição Grupo' },
      { fullName: 'Admin Principal', email: 'admin@edicaogrupo.com.br', password: 'Password@123' }
    );

    const attendantGroup = AppStore.getPermissionGroups(company.id).find(
      g => g.tenant_id === company.id && g.default_role === 'ATENDENTE'
    )!;
    const adminGroup = AppStore.getPermissionGroups(company.id).find(
      g => g.tenant_id === company.id && g.default_role === 'ADMINISTRADOR'
    )!;

    const worker = AppStore.addUser(
      {
        tenant_id: company.id,
        full_name: 'Colaborador Balcão',
        email: 'balcao@edicaogrupo.com.br',
        role: 'ATENDENTE',
        group_id: attendantGroup.id,
        group_name: attendantGroup.name,
        is_active: true,
      },
      'Admin Principal'
    );

    expect(evaluateUserPermission(worker, 'manage_company')).toBe(false);
    expect(evaluateUserPermission(worker, 'manage_users')).toBe(false);
    expect(evaluateUserPermission(worker, 'view_financial_reports')).toBe(false);

    enqueueSpy.mockClear();

    const updated = AppStore.updateUserPermissions(
      worker.id,
      {},
      'Admin Principal',
      100,
      30,
      {
        group_id: adminGroup.id,
        group_name: adminGroup.name,
        role: adminGroup.default_role,
      }
    );

    expect(updated.group_id).toBe(adminGroup.id);
    expect(updated.group_name).toBe(adminGroup.name);
    expect(updated.role).toBe('ADMINISTRADOR');
    expect(updated.custom_permissions).toEqual({});
    expect(updated.max_discount_percent).toBe(100);
    expect(updated.inactivity_timeout_minutes).toBe(30);

    expect(evaluateUserPermission(updated, 'manage_company')).toBe(true);
    expect(evaluateUserPermission(updated, 'manage_users')).toBe(true);
    expect(evaluateUserPermission(updated, 'view_financial_reports')).toBe(true);

    const profileUpdateCall = enqueueSpy.mock.calls.find(
      c => c[0]?.table === 'profiles' && c[0]?.action === 'UPDATE'
    );
    expect(profileUpdateCall?.[0].payload).toEqual({
      custom_permissions: {},
      max_discount_percent: 100,
      inactivity_timeout_minutes: 30,
      group_id: adminGroup.id,
      group_name: adminGroup.name,
      role: 'ADMINISTRADOR',
    });

    const auditCall = enqueueSpy.mock.calls.find(
      c => c[0]?.table === 'audit_logs' && c[0]?.action === 'INSERT'
    );
    expect(auditCall?.[0].payload.details).toContain(`Grupo: "${attendantGroup.name}" → "${adminGroup.name}"`);
    expect(auditCall?.[0].payload.details).toContain('Função: ATENDENTE → ADMINISTRADOR');

    enqueueSpy.mockClear();
    AppStore.updateUserPermissions(
      updated.id,
      { view_dashboard: false },
      'Admin Principal',
      100,
      30,
      {
        group_id: adminGroup.id,
        group_name: adminGroup.name,
        role: 'ADMINISTRADOR',
      }
    );

    const sameRoleUpdateCall = enqueueSpy.mock.calls.find(
      c => c[0]?.table === 'profiles' && c[0]?.action === 'UPDATE'
    );
    expect(sameRoleUpdateCall?.[0].payload.role).toBeUndefined();
    expect(sameRoleUpdateCall?.[0].payload.group_id).toBe(adminGroup.id);
  });
});

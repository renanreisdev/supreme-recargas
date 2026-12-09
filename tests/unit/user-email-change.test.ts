import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppStore, DEFAULT_PERMISSION_GROUPS, MOCK_COMPANY_SUPREME } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { canManageUserEmail, normalizeUserEmail, validateUserEmail } from '@/lib/user-email';
import { Profile } from '@/types';

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'user-default',
    tenant_id: MOCK_COMPANY_SUPREME.id,
    full_name: 'Usuário Teste',
    email: 'usuario@supreme.com.br',
    role: 'ATENDENTE',
    is_active: true,
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides
  };
}

describe('Troca de e-mail de funcionários por administrador ou usuário autorizado', () => {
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

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key-test';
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

  it('1. normalizeUserEmail e validateUserEmail validam e normalizam e-mails corretamente', () => {
    expect(normalizeUserEmail('  Maria.Silva@Empresa.COM.BR  ')).toBe('maria.silva@empresa.com.br');

    expect(validateUserEmail('')).toEqual({
      valid: false,
      normalized: '',
      error: 'Informe o novo endereço de e-mail.'
    });

    expect(validateUserEmail('a'.repeat(250) + '@x.com').valid).toBe(false);
    expect(validateUserEmail('invalido-sem-arroba').valid).toBe(false);
    expect(validateUserEmail('joao@dominio').valid).toBe(false);
    expect(validateUserEmail('joao silva@dominio.com').valid).toBe(false);

    expect(validateUserEmail('  Novo.Email@Supreme.com.br ')).toEqual({
      valid: true,
      normalized: 'novo.email@supreme.com.br'
    });
  });

  it('2. canManageUserEmail aplica corretamente a matriz RBAC e grupos padrão incluem manage_users', () => {
    const adminGroup = DEFAULT_PERMISSION_GROUPS.find(g => g.default_role === 'ADMINISTRADOR');
    const attendantGroup = DEFAULT_PERMISSION_GROUPS.find(g => g.default_role === 'ATENDENTE');
    const techGroup = DEFAULT_PERMISSION_GROUPS.find(g => g.default_role === 'TECNICO');

    expect(adminGroup?.permissions.manage_users).toBe(true);
    expect(attendantGroup?.permissions.manage_users).toBe(false);
    expect(techGroup?.permissions.manage_users).toBe(false);

    const superAdmin = makeProfile({ id: 'sa-1', role: 'SUPER_ADMIN' });
    const admin = makeProfile({ id: 'adm-1', role: 'ADMINISTRADOR', tenant_id: 'tenant-1' });
    const otherAdmin = makeProfile({ id: 'adm-2', role: 'ADMINISTRADOR', tenant_id: 'tenant-1' });
    const managerAttendant = makeProfile({ id: 'att-mgr', role: 'ATENDENTE', tenant_id: 'tenant-1' });
    const employee = makeProfile({ id: 'emp-1', role: 'TECNICO', tenant_id: 'tenant-1' });
    const otherTenantEmp = makeProfile({ id: 'emp-2', role: 'TECNICO', tenant_id: 'tenant-2' });

    expect(canManageUserEmail(superAdmin, admin, true).allowed).toBe(true);
    expect(canManageUserEmail(admin, employee, true).allowed).toBe(true);
    expect(canManageUserEmail(admin, admin, true).allowed).toBe(true);
    expect(canManageUserEmail(admin, superAdmin, true).allowed).toBe(false);
    expect(canManageUserEmail(admin, otherTenantEmp, true).allowed).toBe(false);

    expect(canManageUserEmail(managerAttendant, employee, true).allowed).toBe(true);
    expect(canManageUserEmail(managerAttendant, managerAttendant, true).allowed).toBe(false);
    expect(canManageUserEmail(managerAttendant, otherAdmin, true).allowed).toBe(false);
    expect(canManageUserEmail(managerAttendant, employee, false).allowed).toBe(false);
  });

  it('3. AppStore.changeUserEmailAsync atualiza e-mail de funcionário via agilos-auth, limpa sessão do alvo, grava auditoria local e evita escrita duplicada', async () => {
    const mutationSpy = vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { access_token: 'jwt-admin-123' } }
    } as any);

    const admin = makeProfile({
      id: 'adm-1',
      full_name: 'Carlos Admin',
      email: 'carlos@supreme.com.br',
      role: 'ADMINISTRADOR',
      active_session_token: 'adm-session-tok'
    });
    const employee = makeProfile({
      id: 'emp-1',
      full_name: 'João Técnico',
      email: 'joao.errado@supreme.com.br',
      role: 'TECNICO',
      active_session_token: 'emp-session-tok',
      active_session_device: 'Windows • Chrome',
      active_session_at: '2026-06-01T10:00:00.000Z'
    });

    const data = (AppStore as any).getStoreData();
    data.profiles = [admin, employee];
    (AppStore as any).saveStoreData(data);

    localStorage.setItem('supreme_session_token', 'adm-session-tok');

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        emailChanged: true,
        user: {
          ...employee,
          email: 'joao.correto@supreme.com.br'
        }
      })
    });
    globalThis.fetch = fetchMock as any;

    mutationSpy.mockClear();

    const updated = await AppStore.changeUserEmailAsync({
      targetUserId: employee.id,
      newEmail: '  Joao.Correto@Supreme.com.br ',
      actor: admin,
      hasManageUsersPermission: true
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://example.supabase.co/functions/v1/agilos-auth');
    expect(JSON.parse(init.body)).toEqual({
      action: 'sync_user_auth',
      targetUserId: employee.id,
      email: 'joao.correto@supreme.com.br'
    });
    expect(init.headers.Authorization).toBe('Bearer jwt-admin-123');
    expect(init.headers['x-agilos-session-token']).toBe('adm-session-tok');

    expect(updated.email).toBe('joao.correto@supreme.com.br');
    expect(updated.active_session_token).toBeUndefined();
    expect(updated.active_session_device).toBeUndefined();

    const savedProfiles = AppStore.getAllProfiles();
    const storedEmp = savedProfiles.find((p: Profile) => p.id === employee.id);
    expect(storedEmp?.email).toBe('joao.correto@supreme.com.br');
    expect(storedEmp?.active_session_token).toBeUndefined();

    const savedLogs = AppStore.getAuditLogs(MOCK_COMPANY_SUPREME.id);
    expect(savedLogs[0]?.action).toBe('ALTERACAO_EMAIL_USUARIO');
    expect(savedLogs[0]?.resource_id).toBe(employee.id);
    expect(savedLogs[0]?.details).toContain('joao.errado@supreme.com.br');
    expect(savedLogs[0]?.details).toContain('joao.correto@supreme.com.br');

    // agilos-auth já persiste profiles e audit_logs no servidor
    expect(mutationSpy).not.toHaveBeenCalled();
  });

  it('4. AppStore.changeUserEmailAsync preserva active_session_token quando administrador altera o próprio e-mail', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { access_token: 'jwt-admin-123' } }
    } as any);

    const admin = makeProfile({
      id: 'adm-self',
      full_name: 'Carlos Admin',
      email: 'carlos.antigo@supreme.com.br',
      role: 'ADMINISTRADOR',
      active_session_token: 'adm-self-session'
    });

    const data = (AppStore as any).getStoreData();
    data.profiles = [admin];
    (AppStore as any).saveStoreData(data);

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        emailChanged: true,
        user: {
          ...admin,
          email: 'carlos.novo@supreme.com.br'
        }
      })
    }) as any;

    const updated = await AppStore.changeUserEmailAsync({
      targetUserId: admin.id,
      newEmail: 'carlos.novo@supreme.com.br',
      actor: admin,
      hasManageUsersPermission: true
    });

    expect(updated.email).toBe('carlos.novo@supreme.com.br');
    expect(updated.active_session_token).toBe('adm-self-session');
  });

  it('5. Rejeita e-mail igual, duplicado local/409, erro 403 ou não autorizado sem mutar store local', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { access_token: 'jwt-token' } }
    } as any);

    const admin = makeProfile({ id: 'adm-1', email: 'admin@supreme.com.br', role: 'ADMINISTRADOR' });
    const emp1 = makeProfile({ id: 'emp-1', email: 'emp1@supreme.com.br', role: 'TECNICO' });
    const emp2 = makeProfile({ id: 'emp-2', email: 'emp2@supreme.com.br', role: 'ATENDENTE' });

    const data = (AppStore as any).getStoreData();
    data.profiles = [admin, emp1, emp2];
    (AppStore as any).saveStoreData(data);

    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as any;

    // Igual ao atual -> não chama servidor
    await expect(
      AppStore.changeUserEmailAsync({
        targetUserId: emp1.id,
        newEmail: 'EMP1@supreme.com.br',
        actor: admin,
        hasManageUsersPermission: true
      })
    ).rejects.toThrow('igual ao e-mail atual');
    expect(fetchMock).not.toHaveBeenCalled();

    // Duplicado no cache local -> não chama servidor
    await expect(
      AppStore.changeUserEmailAsync({
        targetUserId: emp1.id,
        newEmail: 'emp2@supreme.com.br',
        actor: admin,
        hasManageUsersPermission: true
      })
    ).rejects.toThrow('já está em uso');
    expect(fetchMock).not.toHaveBeenCalled();

    // Não admin tentando alterar admin -> bloqueado antes da chamada
    await expect(
      AppStore.changeUserEmailAsync({
        targetUserId: admin.id,
        newEmail: 'novo@supreme.com.br',
        actor: emp2,
        hasManageUsersPermission: true
      })
    ).rejects.toThrow('Somente um Administrador');
    expect(fetchMock).not.toHaveBeenCalled();

    // Servidor retorna HTTP 409 (conflito cross-tenant) -> não muta store local
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({ ok: false, error: 'Este endereço de e-mail já está em uso por outro usuário.' })
    });
    await expect(
      AppStore.changeUserEmailAsync({
        targetUserId: emp1.id,
        newEmail: 'outra.loja@supreme.com.br',
        actor: admin,
        hasManageUsersPermission: true
      })
    ).rejects.toThrow('já está em uso');
    expect(AppStore.getAllProfiles().find((p: Profile) => p.id === emp1.id)?.email).toBe('emp1@supreme.com.br');

    // Servidor retorna HTTP 403 -> não muta store local
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({ ok: false, error: 'Sem permissão para sincronizar este usuário.' })
    });
    await expect(
      AppStore.changeUserEmailAsync({
        targetUserId: emp1.id,
        newEmail: 'permitido.teste@supreme.com.br',
        actor: admin,
        hasManageUsersPermission: true
      })
    ).rejects.toThrow('Sem permissão');
    expect(AppStore.getAllProfiles().find((p: Profile) => p.id === emp1.id)?.email).toBe('emp1@supreme.com.br');
  });

  it('6. agilos-auth implementa validação de e-mail, conflito 409, atualização em profiles, rollback e auditoria', () => {
    const authSrc = fs.readFileSync(
      path.join(process.cwd(), 'supabase', 'functions', 'agilos-auth', 'index.ts'),
      'utf8'
    );

    expect(authSrc).toContain('isValidEmail');
    expect(authSrc).toContain('conflictProfile');
    expect(authSrc).toContain('patch.email = effectiveEmail');
    expect(authSrc).toContain('auth_sync_profile_update_failed');
    expect(authSrc).toContain('ALTERACAO_EMAIL_USUARIO');
  });
});

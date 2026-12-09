import { Profile } from '@/types';

const EMAIL_FORMAT_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Normalizes a user email address by trimming whitespace and lowercasing.
 */
export function normalizeUserEmail(email: string): string {
  return (email || '').trim().toLowerCase();
}

/**
 * Validates a user email address and returns its normalized representation.
 */
export function validateUserEmail(email: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = normalizeUserEmail(email);

  if (!normalized) {
    return {
      valid: false,
      normalized,
      error: 'Informe o novo endereço de e-mail.'
    };
  }

  if (normalized.length > 255) {
    return {
      valid: false,
      normalized,
      error: 'O endereço de e-mail é muito longo.'
    };
  }

  if (/\s/.test(normalized) || !EMAIL_FORMAT_RE.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Informe um endereço de e-mail válido.'
    };
  }

  return { valid: true, normalized };
}

/**
 * Checks whether an actor is allowed to change the login email of a target user,
 * matching the RBAC hierarchy enforced by `agilos-auth` and database triggers.
 */
export function canManageUserEmail(
  actor: Profile | null | undefined,
  target: Profile | null | undefined,
  hasManageUsersPermission: boolean
): { allowed: boolean; reason?: string } {
  if (!actor || !target || !hasManageUsersPermission) {
    return {
      allowed: false,
      reason: 'Você não possui permissão para alterar o e-mail de colaboradores.'
    };
  }

  if (actor.role === 'SUPER_ADMIN') {
    return { allowed: true };
  }

  if (target.role === 'SUPER_ADMIN') {
    return {
      allowed: false,
      reason: 'Somente SUPER_ADMIN pode alterar o e-mail de um Super Administrador.'
    };
  }

  if (!actor.tenant_id || actor.tenant_id !== target.tenant_id) {
    return {
      allowed: false,
      reason: 'Não é permitido alterar usuários de outra empresa.'
    };
  }

  if (actor.role === 'ADMINISTRADOR') {
    return { allowed: true };
  }

  if (target.role === 'ADMINISTRADOR') {
    return {
      allowed: false,
      reason: 'Somente um Administrador pode alterar o e-mail de outro Administrador.'
    };
  }

  if (actor.id === target.id) {
    return {
      allowed: false,
      reason: 'Solicite a um administrador a alteração do seu próprio e-mail.'
    };
  }

  return { allowed: true };
}

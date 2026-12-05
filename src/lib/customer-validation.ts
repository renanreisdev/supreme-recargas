import { Customer } from '@/types';
import { normalizeSingleSpaceText } from '@/lib/utils';

export function onlyDigits(value?: string | null): string {
  return (value || '').replace(/\D/g, '');
}

/**
 * Normalizes Brazilian phone numbers to 10 or 11 digits by stripping country code +55 when present.
 */
export function normalizePhoneDigits(value?: string | null): string {
  const digits = onlyDigits(value);
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
    return digits.slice(2);
  }
  return digits;
}

export function normalizeDocumentDigits(value?: string | null): string {
  return onlyDigits(value);
}

/**
 * Formats input strictly as (00) 0000-0000 or (00) 00000-0000, accepting digits only (max 11).
 */
export function formatPhoneMask(value?: string | null): string {
  const digits = normalizePhoneDigits(value).slice(0, 11);
  if (digits.length === 0) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

/**
 * Formats input strictly as CPF (000.000.000-00) or CNPJ (00.000.000/0000-00), accepting digits only (max 14).
 */
export function formatCpfCnpjMask(value?: string | null): string {
  const digits = onlyDigits(value).slice(0, 14);
  if (digits.length === 0) return '';
  if (digits.length <= 11) {
    if (digits.length <= 3) return digits;
    if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
    if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
  }
  if (digits.length <= 12) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  }
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

export function isValidBrazilPhone(value?: string | null): boolean {
  const digits = normalizePhoneDigits(value);
  if (digits.length !== 10 && digits.length !== 11) return false;
  if (/^(\d)\1+$/.test(digits)) return false;
  if (digits.slice(0, 2) === '00') return false;
  return true;
}

export function isValidCpf(value?: string | null): boolean {
  const digits = onlyDigits(value);
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(digits[i]) * (10 - i);
  }
  let remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  if (remainder !== Number(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(digits[i]) * (11 - i);
  }
  remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  return remainder === Number(digits[10]);
}

export function isValidCnpj(value?: string | null): boolean {
  const digits = onlyDigits(value);
  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return false;

  const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(digits[i]) * weights1[i];
  }
  let mod = sum % 11;
  const check1 = mod < 2 ? 0 : 11 - mod;
  if (check1 !== Number(digits[12])) return false;

  sum = 0;
  for (let i = 0; i < 13; i++) {
    sum += Number(digits[i]) * weights2[i];
  }
  mod = sum % 11;
  const check2 = mod < 2 ? 0 : 11 - mod;
  return check2 === Number(digits[13]);
}

export function validateCpfCnpjOptional(value?: string | null): { valid: boolean; error?: string } {
  const digits = onlyDigits(value);
  if (!digits) return { valid: true };
  if (digits.length === 11) {
    return isValidCpf(digits)
      ? { valid: true }
      : { valid: false, error: 'CPF inválido. Verifique os dígitos informados.' };
  }
  if (digits.length === 14) {
    return isValidCnpj(digits)
      ? { valid: true }
      : { valid: false, error: 'CNPJ inválido. Verifique os dígitos informados.' };
  }
  return {
    valid: false,
    error: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) completo, ou deixe em branco.'
  };
}

export interface CustomerDuplicateConflict {
  field: 'phone' | 'secondary_phone' | 'document';
  message: string;
  existingCustomer?: Customer;
}

export function findCustomerDuplicateConflict(
  existingCustomers: Customer[],
  candidate: { phone?: string | null; secondary_phone?: string | null; document?: string | null },
  excludeCustomerId?: string
): CustomerDuplicateConflict | null {
  const primaryDigits = normalizePhoneDigits(candidate.phone);
  const secondaryDigits = normalizePhoneDigits(candidate.secondary_phone);
  const docDigits = normalizeDocumentDigits(candidate.document);

  if (primaryDigits && secondaryDigits && primaryDigits === secondaryDigits) {
    return {
      field: 'secondary_phone',
      message: 'O Telefone Secundário não pode ser igual ao Telefone Principal.'
    };
  }

  for (const c of existingCustomers) {
    if (excludeCustomerId && c.id === excludeCustomerId) continue;
    if (c.is_anonymized === true) continue;

    const cPhone1 = normalizePhoneDigits(c.phone);
    const cPhone2 = normalizePhoneDigits(c.secondary_phone);
    const cDoc = normalizeDocumentDigits(c.document);
    const codeTag = c.internal_code ? ` — Cód. #${c.internal_code}` : '';

    if (primaryDigits && (primaryDigits === cPhone1 || primaryDigits === cPhone2)) {
      return {
        field: 'phone',
        existingCustomer: c,
        message: `Já existe um cliente cadastrado com o telefone ${formatPhoneMask(primaryDigits) || primaryDigits} (${c.name}${codeTag}).`
      };
    }

    if (secondaryDigits && (secondaryDigits === cPhone1 || secondaryDigits === cPhone2)) {
      return {
        field: 'secondary_phone',
        existingCustomer: c,
        message: `Já existe um cliente cadastrado com o telefone secundário ${formatPhoneMask(secondaryDigits) || secondaryDigits} (${c.name}${codeTag}).`
      };
    }

    if (docDigits && cDoc && docDigits === cDoc) {
      return {
        field: 'document',
        existingCustomer: c,
        message: `Já existe um cliente cadastrado com o CPF/CNPJ ${formatCpfCnpjMask(docDigits) || docDigits} (${c.name}${codeTag}).`
      };
    }
  }

  return null;
}

export interface CustomerQuickPrefill {
  name: string;
  phone: string;
  document: string;
}

/**
 * Classifies a search query typed by the user into Name, Phone, or CPF/CNPJ
 * so quick registration can pre-fill the corresponding masked field without retyping.
 */
export function inferCustomerPrefillFromQuery(rawQuery?: string | null): CustomerQuickPrefill {
  const empty: CustomerQuickPrefill = { name: '', phone: '', document: '' };
  const trimmed = (rawQuery || '').trim();
  if (!trimmed) return empty;

  if (/[a-zA-ZÀ-ÿ]/.test(trimmed)) {
    return { name: normalizeSingleSpaceText(trimmed), phone: '', document: '' };
  }

  const digits = onlyDigits(trimmed);
  if (!digits) return empty;

  if (trimmed.includes('.') || trimmed.includes('/')) {
    return { name: '', phone: '', document: formatCpfCnpjMask(digits) };
  }

  if (trimmed.includes('(') || trimmed.includes(')') || trimmed.startsWith('+')) {
    return { name: '', phone: formatPhoneMask(digits), document: '' };
  }

  if (digits.length === 14) {
    return { name: '', phone: '', document: formatCpfCnpjMask(digits) };
  }

  if (digits.length === 12 || digits.length === 13) {
    if (digits.startsWith('55')) {
      return { name: '', phone: formatPhoneMask(digits), document: '' };
    }
    return { name: '', phone: '', document: formatCpfCnpjMask(digits) };
  }

  if (digits.length === 11) {
    if (/^\d{2}[\s-]\d{5}-\d{4}$/.test(trimmed)) {
      return { name: '', phone: formatPhoneMask(digits), document: '' };
    }
    if (/^\d{9}-\d{2}$/.test(trimmed)) {
      return { name: '', phone: '', document: formatCpfCnpjMask(digits) };
    }
    if (isValidCpf(digits)) {
      return { name: '', phone: '', document: formatCpfCnpjMask(digits) };
    }
    if (digits[0] !== '0' && digits[2] === '9' && isValidBrazilPhone(digits)) {
      return { name: '', phone: formatPhoneMask(digits), document: '' };
    }
    return { name: '', phone: '', document: formatCpfCnpjMask(digits) };
  }

  return { name: '', phone: formatPhoneMask(digits), document: '' };
}

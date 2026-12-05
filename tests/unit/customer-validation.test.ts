import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppStore, MOCK_COMPANY_SUPREME } from '@/lib/store';
import {
  findCustomerDuplicateConflict,
  formatCpfCnpjMask,
  formatPhoneMask,
  inferCustomerPrefillFromQuery,
  isValidBrazilPhone,
  validateCpfCnpjOptional
} from '@/lib/customer-validation';

describe('Máscaras e Unicidade de Cadastro de Clientes (Telefone Principal/Secundário e CPF/CNPJ)', () => {
  const tenantId = MOCK_COMPANY_SUPREME.id;
  const memStorage = new Map<string, string>();
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;

  // CPFs matematicamente válidos apenas para testes
  const VALID_CPF_1 = '52998224725';
  const VALID_CPF_2 = '11144477735';
  const VALID_CNPJ_1 = '11222333000181';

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
      location: { protocol: 'https:', hostname: 'agilos.supremeapps.com.br', origin: 'https://agilos.supremeapps.com.br' }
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

    const data = (AppStore as any).getStoreData();
    data.customers = [];
    (AppStore as any).saveStoreData(data, false);
    vi.spyOn(AppStore, 'enqueueOrExecuteMutation').mockResolvedValue(undefined as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
  });

  it('1. Máscara de telefone e CPF/CNPJ remove letras, limita quantidade e formata fixo/celular/CPF/CNPJ corretamente', () => {
    expect(formatPhoneMask('48abc33445566xyz')).toBe('(48) 3344-5566');
    expect(formatPhoneMask('48999887766999')).toBe('(48) 99988-7766');
    expect(formatPhoneMask('+55 (48) 99988-7766')).toBe('(48) 99988-7766');
    expect(isValidBrazilPhone('(48) 99988-7766')).toBe(true);
    expect(isValidBrazilPhone('(48) 3344-5566')).toBe(true);
    expect(isValidBrazilPhone('(48) 9998-877')).toBe(false);
    expect(isValidBrazilPhone('(00) 00000-0000')).toBe(false);

    expect(formatCpfCnpjMask('abc52998224725')).toBe('529.982.247-25');
    expect(formatCpfCnpjMask('11222333000181999')).toBe('11.222.333/0001-81');

    expect(validateCpfCnpjOptional('')).toEqual({ valid: true });
    expect(validateCpfCnpjOptional('529.982.247-25')).toEqual({ valid: true });
    expect(validateCpfCnpjOptional('11.222.333/0001-81')).toEqual({ valid: true });
    expect(validateCpfCnpjOptional('529.982.247-20').valid).toBe(false);
    expect(validateCpfCnpjOptional('123456').valid).toBe(false);
  });

  it('2. Permite cadastrar nomes idênticos quando telefones forem distintos e CPF em branco', () => {
    const c1 = AppStore.addCustomer({
      tenant_id: tenantId,
      name: 'Maria da Silva',
      phone: '48999110001'
    });
    const c2 = AppStore.addCustomer({
      tenant_id: tenantId,
      name: 'Maria da Silva',
      phone: '48999110002',
      document: ''
    });
    const c3 = AppStore.addCustomer({
      tenant_id: tenantId,
      name: 'Maria da Silva',
      phone: '48999110003',
      document: ''
    });

    expect(c1.phone).toBe('(48) 99911-0001');
    expect(c2.phone).toBe('(48) 99911-0002');
    expect(c3.phone).toBe('(48) 99911-0003');
    expect(AppStore.getCustomers(tenantId)).toHaveLength(3);
  });

  it('3. Bloqueia cadastro duplicado por Telefone Principal ou Secundário (em qualquer combinação e formato)', () => {
    AppStore.addCustomer({
      tenant_id: tenantId,
      name: 'Carlos Pereira',
      phone: '(48) 99988-1111',
      secondary_phone: '(48) 3344-2222'
    });

    // Principal igual ao principal existente (mesmo sem máscara ou com +55)
    expect(() =>
      AppStore.addCustomer({
        tenant_id: tenantId,
        name: 'Outro Nome',
        phone: '+55 48 999881111'
      })
    ).toThrow(/Já existe um cliente cadastrado com o telefone/);

    // Principal igual ao secundário existente
    expect(() =>
      AppStore.addCustomer({
        tenant_id: tenantId,
        name: 'Outro Nome',
        phone: '4833442222'
      })
    ).toThrow(/Já existe um cliente cadastrado com o telefone/);

    // Secundário igual ao principal existente
    expect(() =>
      AppStore.addCustomer({
        tenant_id: tenantId,
        name: 'Outro Nome',
        phone: '(48) 99988-9999',
        secondary_phone: '48999881111'
      })
    ).toThrow(/telefone secundário/);

    // Secundário igual ao secundário existente
    expect(() =>
      AppStore.addCustomer({
        tenant_id: tenantId,
        name: 'Outro Nome',
        phone: '(48) 99988-9999',
        secondary_phone: '(48) 3344-2222'
      })
    ).toThrow(/telefone secundário/);

    // Mesmo número no Principal e Secundário do mesmo cliente
    expect(() =>
      AppStore.addCustomer({
        tenant_id: tenantId,
        name: 'Mesmo Numero',
        phone: '(48) 99977-1234',
        secondary_phone: '48999771234'
      })
    ).toThrow(/não pode ser igual/);
  });

  it('4. Bloqueia CPF/CNPJ duplicado (se informado) e valida também na edição sem bloquear o próprio registro', () => {
    const first = AppStore.addCustomer({
      tenant_id: tenantId,
      name: 'Ana Paula',
      phone: '(48) 99911-3333',
      document: VALID_CPF_1
    });

    const second = AppStore.addCustomer({
      tenant_id: tenantId,
      name: 'Bruno Santos',
      phone: '(48) 99911-4444',
      document: VALID_CPF_2
    });

    // Novo cliente tentando usar CPF do primeiro
    expect(() =>
      AppStore.addCustomer({
        tenant_id: tenantId,
        name: 'Terceiro',
        phone: '(48) 99911-5555',
        document: '52998224725'
      })
    ).toThrow(/CPF\/CNPJ/);

    // Editar o próprio registro mantendo telefone e CPF funciona normalmente
    const editedFirst = AppStore.updateCustomer(first.id, {
      name: 'Ana Paula Editada',
      phone: '(48) 99911-3333',
      document: VALID_CPF_1
    });
    expect(editedFirst.name).toBe('Ana Paula Editada');
    expect(editedFirst.document).toBe('529.982.247-25');

    // Editar segundo tentando usar telefone ou CPF do primeiro falha
    expect(() =>
      AppStore.updateCustomer(second.id, { phone: '48999113333' })
    ).toThrow(/telefone/);

    expect(() =>
      AppStore.updateCustomer(second.id, { document: VALID_CPF_1 })
    ).toThrow(/CPF\/CNPJ/);

    // CNPJ formatado normalmente quando não duplicado
    const editedSecond = AppStore.updateCustomer(second.id, { document: VALID_CNPJ_1 });
    expect(editedSecond.document).toBe('11.222.333/0001-81');
  });

  it('5. findCustomerDuplicateConflict retorna existingCustomer nos conflitos de telefone/CPF e undefined quando principal == secundário no formulário', () => {
    const existing = AppStore.addCustomer({
      tenant_id: tenantId,
      name: 'Joana Darc',
      phone: '(48) 99922-1010',
      document: VALID_CPF_1
    });
    const list = AppStore.getCustomers(tenantId);

    const byPhone = findCustomerDuplicateConflict(list, { phone: '48999221010' });
    expect(byPhone?.field).toBe('phone');
    expect(byPhone?.existingCustomer).toMatchObject({
      id: existing.id,
      name: 'Joana Darc',
      phone: '(48) 99922-1010',
      document: '529.982.247-25'
    });

    const bySecondaryPhone = findCustomerDuplicateConflict(list, {
      phone: '(48) 99922-9999',
      secondary_phone: '(48) 99922-1010'
    });
    expect(bySecondaryPhone?.field).toBe('secondary_phone');
    expect(bySecondaryPhone?.existingCustomer?.id).toBe(existing.id);

    const byDocument = findCustomerDuplicateConflict(list, {
      phone: '(48) 99922-9999',
      document: VALID_CPF_1
    });
    expect(byDocument?.field).toBe('document');
    expect(byDocument?.existingCustomer?.id).toBe(existing.id);

    const selfDuplicatePhones = findCustomerDuplicateConflict(list, {
      phone: '(48) 99955-1234',
      secondary_phone: '48999551234'
    });
    expect(selfDuplicatePhones?.field).toBe('secondary_phone');
    expect(selfDuplicatePhones?.existingCustomer).toBeUndefined();
  });

  it('6. inferCustomerPrefillFromQuery classifica corretamente nome, telefone e CPF/CNPJ mantendo a máscara', () => {
    expect(inferCustomerPrefillFromQuery('')).toEqual({ name: '', phone: '', document: '' });
    expect(inferCustomerPrefillFromQuery('   ')).toEqual({ name: '', phone: '', document: '' });

    // Nomes (inclusive com números, como nome de empresa)
    expect(inferCustomerPrefillFromQuery('Maria da Silva')).toEqual({
      name: 'Maria da Silva',
      phone: '',
      document: ''
    });
    expect(inferCustomerPrefillFromQuery('Oficina 24h LTDA')).toEqual({
      name: 'Oficina 24h LTDA',
      phone: '',
      document: ''
    });

    // Telefones (sem máscara, mascarado, +55, fixo, parcial)
    expect(inferCustomerPrefillFromQuery('48999887766')).toEqual({
      name: '',
      phone: '(48) 99988-7766',
      document: ''
    });
    expect(inferCustomerPrefillFromQuery('(48) 99988-7766')).toEqual({
      name: '',
      phone: '(48) 99988-7766',
      document: ''
    });
    expect(inferCustomerPrefillFromQuery('48 99988-7766')).toEqual({
      name: '',
      phone: '(48) 99988-7766',
      document: ''
    });
    expect(inferCustomerPrefillFromQuery('+5548999887766')).toEqual({
      name: '',
      phone: '(48) 99988-7766',
      document: ''
    });
    expect(inferCustomerPrefillFromQuery('4833445566')).toEqual({
      name: '',
      phone: '(48) 3344-5566',
      document: ''
    });
    expect(inferCustomerPrefillFromQuery('999887766')).toEqual({
      name: '',
      phone: '(99) 9887-766',
      document: ''
    });

    // CPF/CNPJ (válido sem máscara, mascarado, parcial com ponto, CNPJ e CPF inválido começando com 0)
    expect(inferCustomerPrefillFromQuery(VALID_CPF_1)).toEqual({
      name: '',
      phone: '',
      document: '529.982.247-25'
    });
    expect(inferCustomerPrefillFromQuery('529.982.247-25')).toEqual({
      name: '',
      phone: '',
      document: '529.982.247-25'
    });
    expect(inferCustomerPrefillFromQuery('123.456')).toEqual({
      name: '',
      phone: '',
      document: '123.456'
    });
    expect(inferCustomerPrefillFromQuery(VALID_CNPJ_1)).toEqual({
      name: '',
      phone: '',
      document: '11.222.333/0001-81'
    });
    expect(inferCustomerPrefillFromQuery('01234567890')).toEqual({
      name: '',
      phone: '',
      document: '012.345.678-90'
    });
  });
});

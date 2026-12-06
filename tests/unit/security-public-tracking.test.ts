import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { AppStore } from '@/lib/store';
import { supabase } from '@/lib/supabase';

describe('Parte 2 AppSec: Portal Público /acompanhar/[token], RPCs Seguras e CSP Estrita', () => {
  const tenantId = 'b2000000-0000-0000-0000-000000000001';

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('deve conter RPCs get_public_order_tracking e submit_public_quality_decision seguras na migration 0030', () => {
    const mig0030 = fs.readFileSync(
      path.join(process.cwd(), 'supabase', 'migrations', '0030_public_tracking_rpcs.sql'),
      'utf8'
    );

    expect(mig0030).toContain('CREATE OR REPLACE FUNCTION public.mask_public_customer_name');
    expect(mig0030).toContain('CREATE OR REPLACE FUNCTION public.get_public_order_tracking');
    expect(mig0030).toContain('CREATE OR REPLACE FUNCTION public.submit_public_quality_decision');
    expect(mig0030).toContain('SECURITY DEFINER');
    expect(mig0030).toContain('SET search_path = public, pg_temp');
    expect(mig0030).toContain("^[0-9a-f]{32}$");
    expect(mig0030).toContain('request_approval');
    expect(mig0030).toContain('GRANT EXECUTE ON FUNCTION public.get_public_order_tracking(TEXT) TO anon, authenticated');
    expect(mig0030).toContain('GRANT EXECUTE ON FUNCTION public.submit_public_quality_decision(TEXT, UUID, TEXT, TEXT) TO anon, authenticated');
    expect(mig0030).not.toMatch(/\bDROP\s+(FUNCTION|POLICY|TRIGGER|TABLE)\b/i);
  });

  it('deve rejeitar busca por order.id e order_number em getServiceOrderByTrackingToken e getEntryByToken', () => {
    const cust = AppStore.addCustomer({
      tenant_id: tenantId,
      name: 'Maria Clara Souza',
      phone: '(11) 98888-7777'
    });
    const order = AppStore.addServiceOrder({
      tenant_id: tenantId,
      customer_id: cust.id,
      opened_by: 'd4000000-0000-0000-0000-000000000002',
      items: [{ model_id: 'mod-test', internal_identifier: 'SN-SEC-01', services: [] }]
    });

    expect(order.tracking_token).toMatch(/^[0-9a-f]{32}$/);
    expect(AppStore.getServiceOrderByTrackingToken(order.tracking_token)?.id).toBe(order.id);
    expect(AppStore.getEntryByToken(order.tracking_token)?.id).toBe(order.id);

    // Nunca deve resolver pelo UUID interno ou pelo número sequencial
    expect(AppStore.getServiceOrderByTrackingToken(order.id)).toBeNull();
    expect(AppStore.getEntryByToken(order.id)).toBeNull();
    expect(AppStore.getServiceOrderByTrackingToken(order.order_number)).toBeNull();
    expect(AppStore.getEntryByToken(order.order_number)).toBeNull();
  });

  it('deve consultar get_public_order_tracking via RPC para token 32-hex e recusar UUID sem chamar Supabase', async () => {
    const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValue({
      data: {
        company: {
          id: tenantId,
          trade_name: 'Oficina Segura',
          city: 'São Paulo',
          state: 'SP',
          phone: '(11) 3333-4444',
          whatsapp: '(11) 99999-0000',
          logo_url: null
        },
        order: {
          id: '11111111-1111-1111-1111-111111111111',
          tenant_id: tenantId,
          order_number: '2026-000999',
          tracking_token: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          status: 'EM_EXECUCAO',
          financial_status: 'PENDENTE',
          opened_at: '2026-12-01T10:00:00Z',
          subtotal_amount: 120,
          discount_amount: 0,
          surcharge_amount: 0,
          total_amount: 120,
          notes: 'Nota pública',
          customer: { name: 'João S.' },
          items: [
            {
              id: '22222222-2222-2222-2222-222222222222',
              item_index: 1,
              internal_identifier: 'SN-PUB-01',
              status: 'EM_EXECUCAO',
              model: { name: 'Cartucho Teste' },
              services: [],
              quality_review: null,
              custom_field_values: null
            }
          ]
        }
      },
      error: null
    } as any);

    // UUID deve ser ignorado sem sequer acionar RPC
    const byUuid = await AppStore.fetchRemoteServiceOrderByTrackingToken(
      '11111111-1111-1111-1111-111111111111',
      true
    );
    expect(byUuid).toBeNull();
    expect(rpcSpy).not.toHaveBeenCalled();

    const byToken = await AppStore.fetchRemoteServiceOrderByTrackingToken(
      'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      true
    );
    expect(rpcSpy).toHaveBeenCalledWith('get_public_order_tracking', {
      p_token: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    });
    expect(byToken).not.toBeNull();
    expect(byToken?.order_number).toBe('2026-000999');
    expect((byToken as any)?.public_company?.trade_name).toBe('Oficina Segura');
    expect((byToken as any)?.internal_notes).toBeUndefined();
  });

  it('deve enviar decisão de qualidade via submit_public_quality_decision e propagar erro SQL sem fallback local', async () => {
    const rpcSpy = vi.spyOn(supabase, 'rpc').mockResolvedValue({
      data: null,
      error: {
        code: '42501',
        message: 'Aprovação de qualidade não solicitada para este item.'
      }
    } as any);

    await expect(
      AppStore.submitCustomerQualityDecisionAsync(
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        '33333333-3333-3333-3333-333333333333',
        'APPROVED',
        'Ok'
      )
    ).rejects.toThrow('Aprovação de qualidade não solicitada para este item.');

    expect(rpcSpy).toHaveBeenCalledWith('submit_public_quality_decision', {
      p_token: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      p_item_id: '33333333-3333-3333-3333-333333333333',
      p_decision: 'APPROVED',
      p_feedback: 'Ok'
    });
  });

  it('deve remover wildcard https: wss: do CSP e aplicar Referrer-Policy no-referrer em /acompanhar', () => {
    const workerSrc = fs.readFileSync(path.join(process.cwd(), 'cloudflare-worker.mjs'), 'utf8');
    const nextCfgSrc = fs.readFileSync(path.join(process.cwd(), 'next.config.ts'), 'utf8');
    const publicHeadersSrc = fs.readFileSync(path.join(process.cwd(), 'public', '_headers'), 'utf8');

    expect(workerSrc).not.toContain('https: wss:');
    expect(nextCfgSrc).not.toContain('https: wss:');
    expect(publicHeadersSrc).not.toContain('https: wss:');
    expect(publicHeadersSrc).toContain('dmtdzdwrwjyjircccyfw.supabase.co');
    expect(workerSrc).toContain('no-referrer');
    expect(workerSrc).toContain('PUBLIC_TRACKING_HEADERS');
    expect(workerSrc).toContain('dmtdzdwrwjyjircccyfw.supabase.co');
  });
});

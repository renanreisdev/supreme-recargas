import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { MOCK_COMPANY_SUPREME } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { fetchWhatsAppOfficialConfig } from '@/lib/whatsapp-official';
import { generateLanHubScript } from '@/lib/lan-hub-generator';

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

async function waitForHttpReady(url: string, timeoutMs = 5000): Promise<Response> {
  const deadline = Date.now() + timeoutMs;
  let lastErr: any;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
    } catch (e) {
      lastErr = e;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw lastErr || new Error(`Timeout aguardando ${url}`);
}

describe('Parte 3 AppSec: Edge Function whatsapp-official (HMAC/JWT/Plano) e Hub Local LAN (CORS/Auth/XSS)', () => {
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

  it('deve validar HMAC X-Hub-Signature-256, JWT real, regex e plano na Edge Function whatsapp-official', () => {
    const edgeSrc = fs.readFileSync(
      path.join(process.cwd(), 'supabase', 'functions', 'whatsapp-official', 'index.ts'),
      'utf8'
    );
    const mig0031 = fs.readFileSync(
      path.join(process.cwd(), 'supabase', 'migrations', '0031_whatsapp_app_secret_hardening.sql'),
      'utf8'
    );

    expect(mig0031).toContain('ADD COLUMN IF NOT EXISTS app_secret TEXT');
    expect(edgeSrc).not.toContain('"Access-Control-Allow-Origin": "*"');
    expect(edgeSrc).toContain('x-hub-signature-256');
    expect(edgeSrc).toContain('verifyMetaHmacSha256');
    expect(edgeSrc).toContain('admin.auth.getUser(jwt)');
    expect(edgeSrc).toContain('API_VERSION_RE');
    expect(edgeSrc).toContain('META_NUMERIC_ID_RE');
    expect(edgeSrc).toContain('hasWhatsAppApiEntitlement');
    expect(edgeSrc).toContain('timingSafeEqualStrings');
  });

  it('deve enviar JWT ativo do Supabase Auth no cabeçalho Authorization de whatsapp-official', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key-test';

    window.localStorage.setItem(
      'supreme_auth_user',
      JSON.stringify({ id: 'user-wa-1', tenant_id: MOCK_COMPANY_SUPREME.id })
    );
    window.localStorage.setItem('supreme_session_token', 'sess-wa-1');

    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: {
        session: {
          access_token: 'real-jwt-user-token'
        }
      },
      error: null
    } as any);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        config: {
          tenant_id: MOCK_COMPANY_SUPREME.id,
          enabled: false,
          phone_number_id: '',
          waba_id: '',
          has_access_token: false,
          access_token_masked: '',
          webhook_verify_token: '',
          webhook_url: 'https://example.supabase.co/functions/v1/whatsapp-official',
          api_version: 'v21.0',
          trigger_on_open: false,
          trigger_on_ready: true,
          trigger_on_quality_review: true,
          trigger_on_delivered: false,
          template_order_opened: 'agilos_os_aberta',
          template_order_ready: 'agilos_os_pronta',
          template_quality_review: 'agilos_aprovacao_qualidade',
          template_order_delivered: 'agilos_os_entregue',
          template_language: 'pt_BR'
        },
        logs: []
      })
    });
    globalThis.fetch = fetchMock as any;

    await fetchWhatsAppOfficialConfig(MOCK_COMPANY_SUPREME.id);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sentHeaders = fetchMock.mock.calls[0][1].headers;
    expect(sentHeaders.Authorization).toBe('Bearer real-jwt-user-token');
    expect(sentHeaders['x-agilos-user-id']).toBe('user-wa-1');
  });

  it('deve blindar o Hub Node.js gerado contra CORS arbitrário, fail-open com token vazio e XSS', async () => {
    const tempDir1 = fs.mkdtempSync(path.join(os.tmpdir(), 'agilos-hub-sec1-'));
    const tempDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'agilos-hub-sec2-'));
    let child1: ChildProcess | null = null;
    let child2: ChildProcess | null = null;

    try {
      const port1 = await getFreePort();
      const httpsPort1 = await getFreePort();
      const script1 = path.join(tempDir1, 'agilos-lan-hub.mjs');
      fs.writeFileSync(
        script1,
        generateLanHubScript({
          tenantId: 't-sec-1',
          companyName: 'Loja <script>alert(1)</script>',
          token: 'agilos_hub_secret_999',
          port: port1,
          httpsPort: httpsPort1
        }),
        'utf8'
      );

      child1 = spawn(process.execPath, [script1], {
        env: {
          ...process.env,
          AGILOS_HUB_PORT: String(port1),
          AGILOS_HUB_HTTPS_PORT: String(httpsPort1),
          AGILOS_HUB_DATA_DIR: tempDir1,
          AGILOS_DISABLE_HTTPS: '1'
        },
        stdio: 'ignore'
      });

      const base1 = `http://127.0.0.1:${port1}`;
      await waitForHttpReady(`${base1}/api/health`);

      const evilRes = await fetch(`${base1}/api/health`, {
        headers: { Origin: 'https://evil.com' }
      });
      expect(evilRes.status).toBe(403);
      expect(evilRes.headers.get('access-control-allow-origin')).toBeNull();

      const goodRes = await fetch(`${base1}/api/health`, {
        headers: { Origin: 'https://agilos.supremeapps.com.br' }
      });
      expect(goodRes.status).toBe(200);
      expect(goodRes.headers.get('access-control-allow-origin')).toBe('https://agilos.supremeapps.com.br');

      const pageRes = await fetch(`${base1}/`);
      expect(pageRes.status).toBe(200);
      expect(pageRes.headers.get('x-frame-options')).toBe('DENY');
      const htmlBody = await pageRes.text();
      expect(htmlBody).not.toContain('<script>alert(1)</script>');
      expect(htmlBody).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');

      // Instância sem token deve falhar fechada (401 e tokenValid=false)
      const port2 = await getFreePort();
      const httpsPort2 = await getFreePort();
      const script2 = path.join(tempDir2, 'agilos-lan-hub.mjs');
      fs.writeFileSync(
        script2,
        generateLanHubScript({
          tenantId: 't-sec-2',
          companyName: 'Loja Sem Token',
          token: '',
          port: port2,
          httpsPort: httpsPort2
        }),
        'utf8'
      );

      child2 = spawn(process.execPath, [script2], {
        env: {
          ...process.env,
          AGILOS_HUB_PORT: String(port2),
          AGILOS_HUB_HTTPS_PORT: String(httpsPort2),
          AGILOS_HUB_DATA_DIR: tempDir2,
          AGILOS_DISABLE_HTTPS: '1',
          AGILOS_HUB_TOKEN: ''
        },
        stdio: 'ignore'
      });

      const base2 = `http://127.0.0.1:${port2}`;
      const h2Res = await waitForHttpReady(`${base2}/api/health`);
      const h2Json = await h2Res.json();
      expect(h2Json.tokenValid).toBe(false);
      expect(h2Json.paired).toBe(false);

      const syncEmptyTok = await fetch(`${base2}/api/sync/state`);
      expect(syncEmptyTok.status).toBe(401);
    } finally {
      if (child1) try { child1.kill(); } catch {}
      if (child2) try { child2.kill(); } catch {}
      await new Promise((r) => setTimeout(r, 150));
      try { fs.rmSync(tempDir1, { recursive: true, force: true }); } catch {}
      try { fs.rmSync(tempDir2, { recursive: true, force: true }); } catch {}
    }
  }, 15000);
});

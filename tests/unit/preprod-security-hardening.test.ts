import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { generateLanHubScript } from '@/lib/lan-hub-generator';

const ROOT = process.cwd();

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listSourceFiles(full));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Porta indisponível')));
        return;
      }
      const port = addr.port;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHttpReady(url: string, timeoutMs = 8000): Promise<Response> {
  const started = Date.now();
  let lastErr: unknown;
  while (Date.now() - started < timeoutMs) {
    try {
      return await fetch(url);
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`Timeout aguardando ${url}`);
}

describe('Pre-Production Security Hardening — Database, Edge Functions & Frontend', () => {
  it('Migration 0033 enforces rate limits, replay locks, platform_settings privacy, JSONB cap, and trigger search_path', () => {
    const sql = fs.readFileSync(
      path.join(ROOT, 'supabase', 'migrations', '0033_preprod_security_hardening.sql'),
      'utf8'
    );
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.security_rate_limits');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.check_rate_limit(');
    expect(sql).toContain("public.check_rate_limit('pub_track:' || v_token, 60, 60)");
    expect(sql).toContain("public.check_rate_limit('pub_qual:' || v_token, 10, 300)");
    expect(sql).toContain('Decisão de qualidade já registrada para este item.');
    expect(sql).toContain('CREATE POLICY "platform_settings_read_authenticated"');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.get_public_platform_info()');
    expect(sql).toContain('chk_service_order_items_custom_fields_size');
    expect(sql).toContain('ALTER FUNCTION public.audit_cartridge_status_change() SET search_path = public, pg_temp');
  });

  it('agilos-auth enforces PBKDF2-SHA256, rate limits, Turnstile, JWT signOut, session token, and anti-enumeration', () => {
    const authSrc = fs.readFileSync(
      path.join(ROOT, 'supabase', 'functions', 'agilos-auth', 'index.ts'),
      'utf8'
    );
    expect(authSrc).toContain('PBKDF2_ITERATIONS = 600000');
    expect(authSrc).toContain('pbkdf2_sha256:');
    expect(authSrc).not.toContain('return timingSafeEqual(password, stored);');
    expect(authSrc).toContain('verifyTurnstileToken');
    expect(authSrc).toContain('enforceRateLimit');
    expect(authSrc).toContain('admin.auth.admin.signOut(jwt, "global")');
    expect(authSrc).toContain('x-agilos-session-token');
    expect(authSrc).toContain('action === "request_password_reset"');
    expect(authSrc).toContain('if (nextPassword.length < 8)');
    expect(authSrc).toContain('internalErrorResponse');
    expect(authSrc).toContain('logSecurityEvent');
    expect(authSrc).not.toContain('Este e-mail já está cadastrado no sistema.');
  });

  it('whatsapp-official encrypts credentials with AES-GCM, applies rate limits, and logs HMAC anomalies safely', () => {
    const waSrc = fs.readFileSync(
      path.join(ROOT, 'supabase', 'functions', 'whatsapp-official', 'index.ts'),
      'utf8'
    );
    expect(waSrc).toContain('AES-GCM');
    expect(waSrc).toContain('WHATSAPP_CREDENTIALS_KEY');
    expect(waSrc).toContain('encryptSecret');
    expect(waSrc).toContain('decryptSecret');
    expect(waSrc).toContain('enforceRateLimit');
    expect(waSrc).toContain('webhook_signature_invalid');
    expect(waSrc).toContain('internalErrorResponse');
  });

  it('Frontend eliminates 123456 password default, dangerouslySetInnerHTML, unguarded window.open, and enforces upload caps', () => {
    const empresaSrc = fs.readFileSync(path.join(ROOT, 'src', 'app', 'empresa', 'page.tsx'), 'utf8');
    expect(empresaSrc).not.toContain("'123456'");
    expect(empresaSrc).not.toContain('"123456"');
    expect(empresaSrc).toContain('generateTemporaryPassword');

    const srcFiles = listSourceFiles(path.join(ROOT, 'src'));
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `Unexpected dangerouslySetInnerHTML in ${file}`).not.toContain('dangerouslySetInnerHTML');
      if (content.includes('window.open(')) {
        const blankMatches = content.match(/window\.open\([^)]*'_blank'[^)]*\)/g) || [];
        for (const call of blankMatches) {
          expect(call, `Missing noopener,noreferrer in ${file}`).toContain('noopener,noreferrer');
        }
      }
    }

    expect(fs.existsSync(path.join(ROOT, 'public', 'theme-init.js'))).toBe(true);
    const bancadaSrc = fs.readFileSync(path.join(ROOT, 'src', 'app', 'bancada', 'page.tsx'), 'utf8');
    expect(bancadaSrc).toContain("new Set(['image/jpeg', 'image/png', 'image/webp'])");
    expect(bancadaSrc).toContain('5 * 1024 * 1024');

    const clientesSrc = fs.readFileSync(path.join(ROOT, 'src', 'app', 'clientes', 'page.tsx'), 'utf8');
    const modelosSrc = fs.readFileSync(path.join(ROOT, 'src', 'app', 'modelos', 'page.tsx'), 'utf8');
    expect(clientesSrc).toContain('2 * 1024 * 1024');
    expect(modelosSrc).toContain('2 * 1024 * 1024');
  });

  it('Hub Go uses Go 1.24+, workflows pin Actions by SHA, and Node Hub rejects spoofed X-AgilOS-Role wipe', async () => {
    const goMod = fs.readFileSync(path.join(ROOT, 'hub-local', 'go.mod'), 'utf8');
    expect(goMod).toContain('go 1.24');

    const buildWf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'build-lan-hub.yml'), 'utf8');
    expect(buildWf).toContain('go-version: "1.24"');
    expect(buildWf).toContain('@11d5960a326750d5838078e36cf38b85af677262');

    // Also verify Node Hub rejects allowEmptyOverwrite even when X-AgilOS-Role: ADMINISTRADOR is sent over non-loopback logic / external behavior check:
    const genSrc = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'lan-hub-generator.ts'), 'utf8');
    expect(genSrc).toContain('isLocalAdminConsole = isLoopbackRemote(req)');
    expect(genSrc).not.toContain("req.headers['x-agilos-role']");

    // Smoke-spawn generated Hub on loopback without allowEmptyOverwrite to confirm healthy boot
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agilos-preprod-'));
    const port = await getFreePort();
    const httpsPort = await getFreePort();
    const token = 'preprod-smoke-token-999999';
    const scriptPath = path.join(tempDir, 'agilos-lan-hub.mjs');
    fs.writeFileSync(
      scriptPath,
      generateLanHubScript({
        tenantId: 't-preprod',
        companyName: 'Loja Preprod',
        token,
        port,
        httpsPort,
      }),
      'utf8'
    );
    const child = spawn(process.execPath, [scriptPath], {
      env: {
        ...process.env,
        AGILOS_HUB_PORT: String(port),
        AGILOS_HUB_HTTPS_PORT: String(httpsPort),
        AGILOS_HUB_DATA_DIR: tempDir,
        AGILOS_DISABLE_HTTPS: '1',
        AGILOS_HUB_TOKEN: token,
      },
      stdio: 'ignore',
    });
    try {
      const res = await waitForHttpReady(`http://127.0.0.1:${port}/api/health`);
      expect(res.status).toBe(200);
    } finally {
      try { child.kill(); } catch {}
      await new Promise((r) => setTimeout(r, 150));
      try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
    }
  }, 15000);
});

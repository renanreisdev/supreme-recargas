import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { escapeCsvCell, buildReportsCsv } from '@/lib/reports-export';
import { generateTemporaryPassword, isSafeImageDataUrl } from '@/lib/security';
import {
  buildWindowsSetupPowerShell,
  generateLanHubScript,
  generateUnixHubInstaller,
  generateWindowsHubInstaller,
} from '@/lib/lan-hub-generator';

const ROOT = process.cwd();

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

describe('Security Audit Remediation — SQL Migration 0032 & Edge Functions', () => {
  const migrationSql = fs.readFileSync(
    path.join(ROOT, 'supabase', 'migrations', '0032_security_audit_remediation.sql'),
    'utf8'
  );
  const agilosAuthSrc = fs.readFileSync(
    path.join(ROOT, 'supabase', 'functions', 'agilos-auth', 'index.ts'),
    'utf8'
  );
  const whatsappOfficialSrc = fs.readFileSync(
    path.join(ROOT, 'supabase', 'functions', 'whatsapp-official', 'index.ts'),
    'utf8'
  );

  it('C1-01/C1-02/C1-03: revokes sensitive profile columns, hardens RPC sequence, and enables RLS on plans', () => {
    expect(migrationSql).toContain('REVOKE SELECT (password, active_session_token, active_session_ip)');
    expect(migrationSql).toContain('ON public.profiles FROM PUBLIC, anon, authenticated');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.get_my_session_state()');
    expect(migrationSql).toContain('REVOKE ALL ON FUNCTION public.generate_next_entry_number(UUID) FROM PUBLIC, anon');
    expect(migrationSql).toContain('ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY');
    expect(migrationSql).toContain('DROP POLICY IF EXISTS item_categories_isolation ON public.item_categories');
  });

  it('C2-01/C2-02/C5-02: enforces RBAC across policies/triggers and filters tracking photo data URIs in SQL', () => {
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.current_user_has_permission(p_perm TEXT)');
    expect(migrationSql).toContain('CREATE TRIGGER trg_enforce_service_order_rbac');
    expect(migrationSql).toContain('CREATE TRIGGER trg_enforce_customer_lgpd_anonymization');
    expect(migrationSql).toContain('CREATE POLICY service_orders_insert_authorized ON public.service_orders');
    expect(migrationSql).toContain('CREATE POLICY payments_select_tenant ON public.payments');
    expect(migrationSql).toContain("^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\\s]+$");
  });

  it('agilos-auth: removes wildcard CORS, clears logout metadata, and restricts privileged sync_user_auth calls', () => {
    expect(agilosAuthSrc).not.toContain("'Access-Control-Allow-Origin': '*'");
    expect(agilosAuthSrc).not.toContain('"Access-Control-Allow-Origin": "*"');
    expect(agilosAuthSrc).toContain('AGILOS_ALLOWED_ORIGINS');
    expect(agilosAuthSrc).toContain('active_session_device: null');
    expect(agilosAuthSrc).toContain('active_session_ip: null');
    expect(agilosAuthSrc).toContain('active_session_at: null');
    expect(agilosAuthSrc).toContain('Somente ADMINISTRADOR pode gerenciar credenciais de outro administrador.');
    expect(agilosAuthSrc).toContain('Somente SUPER_ADMIN pode gerenciar credenciais de SUPER_ADMIN.');
  });

  it('whatsapp-official: mandates active session token verification and server-side recipient lookup', () => {
    expect(whatsappOfficialSrc).toContain('hasAnyProfilePermission');
    expect(whatsappOfficialSrc).toContain('profile.active_session_token &&');
    expect(whatsappOfficialSrc).toContain('.from("service_orders")');
    expect(whatsappOfficialSrc).toContain('whatsapp_opt_in');
    expect(whatsappOfficialSrc).toContain('canManage && typeof body?.template_name_override === "string"');
  });
});

describe('Security Audit Remediation — Hardcoded Secrets, CSV Formula Neutralization & Image XSS Guards', () => {
  it('C4-02: removes hardcoded Mudar@123 from super-admin/page.tsx and generates complex temporary passwords', () => {
    const superAdminSrc = fs.readFileSync(
      path.join(ROOT, 'src', 'app', 'super-admin', 'page.tsx'),
      'utf8'
    );
    expect(superAdminSrc).not.toContain('Mudar@123');
    expect(superAdminSrc).toContain('generateTemporaryPassword');

    const pw1 = generateTemporaryPassword(12);
    const pw2 = generateTemporaryPassword(12);
    expect(pw1.length).toBe(12);
    expect(pw1).not.toBe(pw2);
    expect(/[A-Z]/.test(pw1)).toBe(true);
    expect(/[a-z]/.test(pw1)).toBe(true);
    expect(/[0-9]/.test(pw1)).toBe(true);
    expect(/[@#$%&*!]/.test(pw1)).toBe(true);
  });

  it('C4-04: cloudflare-worker.mjs reads env?.SUPABASE_ORIGIN and next.config.ts warns when URL is missing', () => {
    const workerSrc = fs.readFileSync(path.join(ROOT, 'cloudflare-worker.mjs'), 'utf8');
    const nextConfigSrc = fs.readFileSync(path.join(ROOT, 'next.config.ts'), 'utf8');
    expect(workerSrc).toContain('env?.SUPABASE_ORIGIN');
    expect(nextConfigSrc).toContain('NEXT_PUBLIC_SUPABASE_URL não definida');
  });

  it('C5-02: isSafeImageDataUrl accepts only raster JPEG/PNG/WEBP base64 URLs and rejects SVG/script payloads', () => {
    expect(isSafeImageDataUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(isSafeImageDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==')).toBe(true);
    expect(isSafeImageDataUrl('data:image/webp;base64,UklGRh4AAABXRUJQ')).toBe(true);
    expect(isSafeImageDataUrl('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+')).toBe(false);
    expect(isSafeImageDataUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeImageDataUrl('https://evil.example/tracker.png')).toBe(false);
    expect(isSafeImageDataUrl('')).toBe(false);

    const trackSrc = fs.readFileSync(path.join(ROOT, 'src', 'app', 'acompanhar', '[token]', 'page.tsx'), 'utf8');
    const bancadaSrc = fs.readFileSync(path.join(ROOT, 'src', 'app', 'bancada', 'page.tsx'), 'utf8');
    const detailsModalSrc = fs.readFileSync(path.join(ROOT, 'src', 'components', 'entradas', 'OrderDetailsModal.tsx'), 'utf8');
    expect(trackSrc).toContain('isSafeImageDataUrl');
    expect(bancadaSrc).toContain('isSafeImageDataUrl');
    expect(detailsModalSrc).toContain('isSafeImageDataUrl');
  });

  it('C5-03: neutralizes spreadsheet formula prefixes in escapeCsvCell, buildReportsCsv, and auditoria export', () => {
    expect(escapeCsvCell('=CMD|"/C calc"!A0')).toBe('"\'=CMD|""/C calc""!A0"');
    expect(escapeCsvCell('+SUM(1,2)')).toBe('"\'+SUM(1,2)"');
    expect(escapeCsvCell('-1+1')).toBe("'-1+1");
    expect(escapeCsvCell('@HYPERLINK("http://evil")')).toBe('"\'@HYPERLINK(""http://evil"")"');
    expect(escapeCsvCell('  =1+1')).toBe("'  =1+1");
    expect(escapeCsvCell('Cliente Comum')).toBe('Cliente Comum');

    const csv = buildReportsCsv([
      {
        id: 'os-formula',
        tenant_id: 't1',
        order_number: '2026-000042',
        customer_id: 'c1',
        customer: { name: '=IMPORTXML("https://evil.test","//a")', phone: '11999999999' },
        status: 'ENTREGUE',
        financial_status: 'PAGO',
        total_amount: 100,
        paid_amount: 100,
        opened_at: '2026-10-01T12:00:00Z',
        created_at: '2026-10-01T12:00:00Z',
        updated_at: '2026-10-01T12:00:00Z',
        items: [],
      } as any,
    ]);
    expect(csv).toContain('"\'=IMPORTXML(""https://evil.test"",""//a"")"');

    const auditoriaSrc = fs.readFileSync(path.join(ROOT, 'src', 'app', 'auditoria', 'page.tsx'), 'utf8');
    expect(auditoriaSrc).toContain('escapeCsvCell');
  });
});

describe('Security Audit Remediation — LAN Hub Installers & Live Node Hub Enforcement', () => {
  it('C5-04/C4: sanitizes installer metadata against CRLF/shell injection and restricts Windows firewall profile', () => {
    const winBat = generateWindowsHubInstaller({
      tenantId: 't1\r\nwhoami',
      companyName: 'Loja Teste\r\ncalc.exe & echo pwn',
      token: 'tok-safe-123\r\necho pwn',
      port: 4321,
      httpsPort: 4322,
    });
    expect(winBat).not.toContain('\nwhoami');
    expect(winBat).not.toContain('\ncalc.exe');

    const psSetup = buildWindowsSetupPowerShell();
    expect(psSetup).toContain('profile=private,domain');
    expect(psSetup).not.toContain('profile=any');

    const issSrc = fs.readFileSync(path.join(ROOT, 'hub-local', 'installer.iss'), 'utf8');
    expect(issSrc).toContain('profile=private,domain');
    expect(issSrc).not.toContain('profile=any');

    const unixSh = generateUnixHubInstaller({
      tenantId: 't1\nrm -rf /',
      companyName: 'Loja "$(id)"',
      token: 'tok-safe-123',
      port: 4321,
      httpsPort: 4322,
    });
    expect(unixSh).toContain('chmod 700');
    expect(unixSh).toContain('chmod 600');
    expect(unixSh).not.toContain('\nrm -rf /');
  });

  it('C3/C4-03/C5-01: enforces single-use stream tickets, cross-tenant 403, wipe protection 409, and strict CSP on spawned Node Hub', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agilos-hub-remed-'));
    const port = await getFreePort();
    const httpsPort = await getFreePort();
    const token = 'remediation-test-token-123456';
    const scriptPath = path.join(tempDir, 'agilos-lan-hub.mjs');

    fs.writeFileSync(
      scriptPath,
      generateLanHubScript({
        tenantId: 'tenant-a',
        companyName: 'Loja Alpha',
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
      const base = `http://127.0.0.1:${port}`;
      const healthRes = await waitForHttpReady(`${base}/api/health`);
      expect(healthRes.status).toBe(200);

      // Root CSP without unsafe-inline
      const rootRes = await fetch(`${base}/`);
      expect(rootRes.status).toBe(200);
      const csp = rootRes.headers.get('content-security-policy') || '';
      expect(csp).toContain("script-src 'none'");
      expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
      expect(rootRes.headers.get('x-content-type-options')).toBe('nosniff');

      // Cross-tenant mutate blocked with 403
      const badMutate = await fetch(`${base}/api/sync/mutate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-AgilOS-Token': token,
        },
        body: JSON.stringify({
          tenantId: 'tenant-a',
          mutation: {
            id: 'mut-evil-1',
            table: 'service_orders',
            action: 'INSERT',
            payload: { id: 'os-evil', tenant_id: 'tenant-other', status: 'ENTRADA' },
          },
        }),
      });
      expect(badMutate.status).toBe(403);

      // Seed snapshot for tenant-a, then verify empty wipe triggers 409 Conflict
      const seedSnap = await fetch(`${base}/api/sync/snapshot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-AgilOS-Token': token,
        },
        body: JSON.stringify({
          tenantId: 'tenant-a',
          sourceDeviceId: 'dev-1',
          snapshot: {
            serviceOrders: [{ id: 'os-1', tenant_id: 'tenant-a', status: 'ENTRADA' }],
            customers: [{ id: 'c-1', tenant_id: 'tenant-a', name: 'Cliente 1' }],
          },
        }),
      });
      expect(seedSnap.status).toBe(200);

      const badSnapTenant = await fetch(`${base}/api/sync/snapshot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-AgilOS-Token': token,
        },
        body: JSON.stringify({
          tenantId: 'tenant-a',
          sourceDeviceId: 'dev-1',
          snapshot: {
            serviceOrders: [{ id: 'os-2', tenant_id: 'tenant-b' }],
          },
        }),
      });
      expect(badSnapTenant.status).toBe(403);

      const wipeSnap = await fetch(`${base}/api/sync/snapshot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-AgilOS-Token': token,
        },
        body: JSON.stringify({
          tenantId: 'tenant-a',
          sourceDeviceId: 'dev-1',
          snapshot: {
            serviceOrders: [],
          },
        }),
      });
      expect(wipeSnap.status).toBe(409);

      // Single-use stream ticket
      const ticketRes = await fetch(`${base}/api/sync/stream-ticket`, {
        method: 'POST',
        headers: { 'X-AgilOS-Token': token },
      });
      expect(ticketRes.status).toBe(200);
      const { ticket } = await ticketRes.json();
      expect(typeof ticket).toBe('string');
      expect(ticket.length).toBeGreaterThanOrEqual(16);

      const controller = new AbortController();
      const sseFirst = await fetch(`${base}/api/sync/stream?ticket=${encodeURIComponent(ticket)}`, {
        signal: controller.signal,
      });
      expect(sseFirst.status).toBe(200);
      controller.abort();

      // Reusing same ticket must return 401
      const sseReuse = await fetch(`${base}/api/sync/stream?ticket=${encodeURIComponent(ticket)}`);
      expect(sseReuse.status).toBe(401);
    } finally {
      try { child.kill(); } catch {}
      await new Promise((r) => setTimeout(r, 150));
      try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
    }
  }, 15000);
});

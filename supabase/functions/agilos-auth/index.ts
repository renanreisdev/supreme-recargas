import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const DEFAULT_ALLOWED_ORIGINS = [
  "https://agilos.supremeapps.com.br",
  "http://localhost:3000",
  "http://127.0.0.1:3000"
];

function getAllowedOrigins(): Set<string> {
  const allowed = new Set<string>(DEFAULT_ALLOWED_ORIGINS);
  const extra = (Deno.env.get("AGILOS_ALLOWED_ORIGINS") || "").split(",");
  for (const item of extra) {
    const clean = item.trim();
    if (clean && (clean.startsWith("https://") || clean.startsWith("http://"))) {
      allowed.add(clean);
    }
  }
  return allowed;
}

function resolveAllowedOrigin(req: Request): string | null {
  const origin = (req.headers.get("origin") || "").trim();
  if (!origin) return null;
  return getAllowedOrigins().has(origin) ? origin : null;
}

function corsHeadersForRequest(req: Request): Record<string, string> {
  const headers: Record<string, string> = {
    Vary: "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-agilos-session-token"
  };
  const allowed = resolveAllowedOrigin(req);
  if (allowed) {
    headers["Access-Control-Allow-Origin"] = allowed;
  }
  return headers;
}

function jsonResponse(req: Request, data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeadersForRequest(req), "Content-Type": "application/json" }
  });
}

function clientIp(req: Request): string {
  const cfIp = (req.headers.get("cf-connecting-ip") || "").trim();
  if (cfIp) return cfIp.slice(0, 64);
  const xff = (req.headers.get("x-forwarded-for") || "").split(",")[0]?.trim();
  return xff ? xff.slice(0, 64) : "unknown";
}

function logSecurityEvent(event: string, meta: Record<string, unknown> = {}) {
  try {
    console.warn(
      JSON.stringify({
        ts: new Date().toISOString(),
        service: "agilos-auth",
        event,
        ...meta
      })
    );
  } catch {
    // ignore logging serialization error
  }
}

function internalErrorResponse(
  req: Request,
  event: string,
  err: unknown,
  fallbackMessage: string
): Response {
  const correlationId = crypto.randomUUID().slice(0, 12);
  const detail = err instanceof Error ? err.message : String(err || "unknown");
  logSecurityEvent(event, { correlationId, detail: detail.slice(0, 240) });
  return jsonResponse(req, { ok: false, error: fallbackMessage, correlationId }, 500);
}

const localRateBuckets = new Map<string, { windowStart: number; hits: number }>();

async function enforceRateLimit(
  admin: ReturnType<typeof createClient>,
  bucket: string,
  maxHits: number,
  windowSeconds: number
): Promise<boolean> {
  try {
    const { data, error } = await admin.rpc("check_rate_limit", {
      p_bucket: bucket,
      p_max_hits: maxHits,
      p_window_seconds: windowSeconds
    });
    if (!error && typeof data === "boolean") {
      return data;
    }
  } catch {
    // fall back to per-isolate rate window when DB RPC unavailable
  }

  const now = Date.now();
  const winMs = windowSeconds * 1000;
  const entry = localRateBuckets.get(bucket);
  if (!entry || entry.windowStart + winMs <= now) {
    localRateBuckets.set(bucket, { windowStart: now, hits: 1 });
    return true;
  }
  entry.hits += 1;
  return entry.hits <= maxHits;
}

async function verifyTurnstileToken(token: string, ip: string): Promise<boolean> {
  const secret = (Deno.env.get("TURNSTILE_SECRET_KEY") || "").trim();
  if (!secret) return true;
  const cleanToken = token.trim();
  if (!cleanToken) return false;

  try {
    const form = new URLSearchParams({ secret, response: cleanToken });
    if (ip && ip !== "unknown") {
      form.set("remoteip", ip);
    }
    const resp = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString()
    });
    if (!resp.ok) return false;
    const result: any = await resp.json().catch(() => ({}));
    return Boolean(result?.success);
  } catch {
    return false;
  }
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

const PBKDF2_ITERATIONS = 600000;

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return bytesToHex(new Uint8Array(digest));
}

async function derivePbkdf2Hex(
  password: string,
  saltBytes: Uint8Array,
  iterations: number
): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

async function hashAgilosPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const saltHex = bytesToHex(salt);
  const hashHex = await derivePbkdf2Hex(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2_sha256:${PBKDF2_ITERATIONS}:${saltHex}:${hashHex}`;
}

async function verifyAgilosPassword(password: string, stored?: string | null): Promise<boolean> {
  if (!password || !stored) return false;
  if (stored.startsWith("pbkdf2_sha256:")) {
    const parts = stored.split(":");
    if (parts.length !== 4) return false;
    const iters = Number(parts[1]);
    if (!Number.isInteger(iters) || iters < 10000 || iters > 2000000) return false;
    const saltBytes = hexToBytes(parts[2]);
    if (!saltBytes || saltBytes.length < 8) return false;
    const computed = await derivePbkdf2Hex(password, saltBytes, iters);
    return timingSafeEqual(computed, parts[3]);
  }
  if (stored.startsWith("sha256:")) {
    const parts = stored.split(":");
    if (parts.length !== 3) return false;
    const [, salt, expectedHash] = parts;
    const computed = await sha256Hex(`${salt}:${password}`);
    return timingSafeEqual(computed, expectedHash);
  }
  return false;
}

function sanitizeProfile<T extends Record<string, any>>(profile: T | null | undefined): Omit<T, "password"> | null {
  if (!profile) return null;
  const { password: _removed, ...safe } = profile;
  return safe;
}

const USER_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function isValidEmail(email: string): boolean {
  return email.length > 0 && email.length <= 255 && !/\s/.test(email) && USER_EMAIL_RE.test(email);
}

async function ensureAuthUser(
  admin: ReturnType<typeof createClient>,
  params: {
    id: string;
    email: string;
    password?: string;
    tenantId?: string | null;
    role?: string;
    isActive?: boolean;
    emailConfirm?: boolean;
  }
): Promise<{ ok: boolean; error?: string }> {
  const { id, email, password, tenantId, role, isActive, emailConfirm = true } = params;
  const appMeta = {
    tenant_id: tenantId || null,
    role: role || "ATENDENTE"
  };

  const { data: existingData, error: getErr } = await admin.auth.admin.getUserById(id);
  const existingUser = existingData?.user;

  if (!existingUser || getErr) {
    const effectivePwd = password && password.length >= 8 ? password : `${crypto.randomUUID()}#Agil1!`;
    const { error: createErr } = await admin.auth.admin.createUser({
      id,
      email,
      password: effectivePwd,
      email_confirm: emailConfirm,
      app_metadata: appMeta
    });
    if (createErr) {
      return { ok: false, error: createErr.message };
    }
    if (isActive === false) {
      await admin.auth.admin.updateUserById(id, { ban_duration: "876000h" });
    }
    return { ok: true };
  }

  const updatePayload: Record<string, any> = {
    email,
    email_confirm: true,
    ban_duration: isActive === false ? "876000h" : "none",
    app_metadata: appMeta
  };
  if (password && password.length >= 6) {
    updatePayload.password = password;
  }

  const { error: updErr } = await admin.auth.admin.updateUserById(id, updatePayload);
  if (updErr) {
    return { ok: false, error: updErr.message };
  }
  return { ok: true };
}

Deno.serve(async (req: Request) => {
  const rawOrigin = (req.headers.get("origin") || "").trim();
  const originAllowed = !rawOrigin || Boolean(resolveAllowedOrigin(req));

  if (req.method === "OPTIONS") {
    if (!originAllowed) {
      return new Response("Forbidden", { status: 403, headers: { Vary: "Origin" } });
    }
    return new Response(null, { status: 204, headers: corsHeadersForRequest(req) });
  }
  if (!originAllowed) {
    return jsonResponse(req, { ok: false, error: "Origem não autorizada." }, 403);
  }
  if (req.method !== "POST") {
    return jsonResponse(req, { ok: false, error: "Method not allowed." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || req.headers.get("apikey") || "";

  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return jsonResponse(req, { ok: false, error: "Configuração do servidor Supabase indisponível." }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const anonClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { ok: false, error: "Payload JSON inválido." }, 400);
  }

  const action = typeof body?.action === "string" ? body.action.trim() : "";

  const ip = clientIp(req);

  // --------------------------------------------------------------------------
  // ACTION: request_password_reset
  // --------------------------------------------------------------------------
  if (action === "request_password_reset") {
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email || !email.includes("@")) {
      return jsonResponse(req, { ok: false, error: "Informe um endereço de e-mail válido." }, 400);
    }
    const emailHash = (await sha256Hex(email)).slice(0, 16);
    const allowedReset = await enforceRateLimit(admin, `reset_acct:${ip}:${emailHash}`, 5, 900);
    if (!allowedReset) {
      logSecurityEvent("auth_rate_limited", { action: "request_password_reset", ip, emailHash });
      return jsonResponse(
        req,
        { ok: false, error: "Muitas solicitações. Aguarde alguns minutos e tente novamente." },
        429
      );
    }

    let redirectTo: string | undefined;
    const rawRedirect = typeof body?.redirectTo === "string" ? body.redirectTo.trim() : "";
    if (rawRedirect) {
      try {
        const parsed = new URL(rawRedirect);
        if (getAllowedOrigins().has(parsed.origin)) {
          redirectTo = `${parsed.origin}/login`;
        }
      } catch {
        redirectTo = undefined;
      }
    }

    await anonClient.auth
      .resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined)
      .catch(() => {});

    logSecurityEvent("auth_password_reset_requested", { ip, emailHash });
    return jsonResponse(req, {
      ok: true,
      message:
        "Se o e-mail estiver cadastrado e ativo, enviamos as instruções de redefinição. Caso não receba em alguns minutos, solicite ao administrador da empresa."
    });
  }

  // --------------------------------------------------------------------------
  // ACTION: login
  // --------------------------------------------------------------------------
  if (action === "login") {
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const device = typeof body?.device === "string" && body.device.trim() ? body.device.trim() : "Navegador Web";
    const force = Boolean(body?.force);

    if (!email || !password) {
      return jsonResponse(req, { ok: false, error: "Informe e-mail e senha." }, 400);
    }

    const emailHash = (await sha256Hex(email)).slice(0, 16);
    const ipOk = await enforceRateLimit(admin, `login_ip:${ip}`, 30, 900);
    const acctOk = await enforceRateLimit(admin, `login_acct:${ip}:${emailHash}`, 10, 900);
    if (!ipOk || !acctOk) {
      logSecurityEvent("auth_rate_limited", { action: "login", ip, emailHash });
      return jsonResponse(
        req,
        { ok: false, error: "Muitas tentativas de login. Aguarde alguns minutos." },
        429
      );
    }

    const { data: profile, error: profErr } = await admin
      .from("profiles")
      .select("*")
      .ilike("email", email)
      .limit(1)
      .maybeSingle();

    let passwordValid = false;
    if (profile && !profErr) {
      const { data: authSignIn } = await anonClient.auth.signInWithPassword({
        email: profile.email,
        password
      });
      if (authSignIn?.session && authSignIn?.user?.id === profile.id) {
        passwordValid = true;
      } else {
        passwordValid = await verifyAgilosPassword(password, profile.password);
      }
    }

    if (profErr || !profile || !passwordValid || profile.is_active === false) {
      logSecurityEvent("auth_login_failed", {
        ip,
        emailHash,
        reason: !profile ? "unknown_account" : profile.is_active === false ? "inactive" : "bad_password"
      });
      if (profile && profile.tenant_id) {
        await admin.from("audit_logs").insert({
          tenant_id: profile.tenant_id,
          user_id: profile.id,
          user_name: profile.full_name,
          action: "LOGIN_FALHA",
          resource: "profiles",
          resource_id: profile.id,
          details: `Tentativa de login rejeitada para ${profile.full_name} (IP: ${ip})`
        });
      }
      return jsonResponse(req, { ok: false, error: "E-mail ou senha incorretos." }, 401);
    }

    if (!force && profile.active_session_token) {
      return jsonResponse(req, {
        ok: true,
        requiresConfirmation: true,
        activeDevice: profile.active_session_device || "Outro Dispositivo/Navegador",
        activeAt: profile.active_session_at || null
      });
    }

    const ensured = await ensureAuthUser(admin, {
      id: profile.id,
      email: profile.email,
      password,
      tenantId: profile.tenant_id,
      role: profile.role,
      isActive: profile.is_active
    });
    if (!ensured.ok) {
      return internalErrorResponse(
        req,
        "auth_login_ensure_failed",
        ensured.error,
        "Falha ao sincronizar sessão segura."
      );
    }

    const { data: signInData, error: signInErr } = await anonClient.auth.signInWithPassword({
      email: profile.email,
      password
    });

    if (signInErr || !signInData?.session) {
      return internalErrorResponse(
        req,
        "auth_login_signin_failed",
        signInErr?.message,
        "Falha ao emitir token JWT de sessão."
      );
    }

    const sessionToken = crypto.randomUUID();
    const sessionAt = new Date().toISOString();
    const profilePatch: Record<string, any> = {
      active_session_token: sessionToken,
      active_session_device: device,
      active_session_ip: ip,
      active_session_at: sessionAt,
      updated_at: sessionAt
    };

    if (!profile.password || !String(profile.password).startsWith("pbkdf2_sha256:")) {
      profilePatch.password = await hashAgilosPassword(password);
    }

    const { data: updatedProfile } = await admin
      .from("profiles")
      .update(profilePatch)
      .eq("id", profile.id)
      .select("*")
      .single();

    await admin.from("audit_logs").insert({
      tenant_id: profile.tenant_id,
      user_id: profile.id,
      user_name: profile.full_name,
      action: "LOGIN_SUCESSO",
      resource: "profiles",
      resource_id: profile.id,
      details: `Login JWT realizado com sucesso: ${profile.full_name} (${profile.role}) em [${device}]`
    });

    let company = null;
    let subscription = null;
    let settings = null;
    const { data: plans } = await admin
      .from("plans")
      .select("*")
      .order("monthly_price", { ascending: true });

    if (profile.tenant_id) {
      const [{ data: comp }, { data: sub }, { data: sett }] = await Promise.all([
        admin.from("companies").select("*").eq("id", profile.tenant_id).maybeSingle(),
        admin.from("subscriptions").select("*").eq("tenant_id", profile.tenant_id).maybeSingle(),
        admin.from("company_settings").select("*").eq("tenant_id", profile.tenant_id).maybeSingle()
      ]);
      company = comp || null;
      subscription = sub || null;
      settings = sett || null;
    }

    return jsonResponse(req, {
      ok: true,
      session: {
        access_token: signInData.session.access_token,
        refresh_token: signInData.session.refresh_token,
        expires_at: signInData.session.expires_at
      },
      user: sanitizeProfile(updatedProfile || { ...profile, ...profilePatch }),
      company,
      plans: plans || [],
      subscription,
      settings
    });
  }

  // --------------------------------------------------------------------------
  // ACTION: register_company
  // --------------------------------------------------------------------------
  if (action === "register_company") {
    const regIpOk = await enforceRateLimit(admin, `reg_ip:${ip}`, 5, 3600);
    if (!regIpOk) {
      logSecurityEvent("auth_rate_limited", { action: "register_company", ip });
      return jsonResponse(
        req,
        { ok: false, error: "Limite de cadastros atingido. Tente novamente mais tarde." },
        429
      );
    }

    const turnstileToken = typeof body?.turnstileToken === "string" ? body.turnstileToken : "";
    if (!(await verifyTurnstileToken(turnstileToken, ip))) {
      logSecurityEvent("auth_turnstile_failed", { action: "register_company", ip });
      return jsonResponse(req, { ok: false, error: "Verificação de segurança anti-bot inválida." }, 403);
    }

    const tradeName = typeof body?.tradeName === "string" ? body.tradeName.trim() : "";
    const corporateName =
      typeof body?.corporateName === "string" && body.corporateName.trim()
        ? body.corporateName.trim()
        : tradeName;
    const cnpj = typeof body?.cnpj === "string" && body.cnpj.trim() ? body.cnpj.trim() : "00.000.000/0001-00";
    const phone = typeof body?.phone === "string" ? body.phone.trim() : "";
    const city = typeof body?.city === "string" && body.city.trim() ? body.city.trim() : "São Paulo";
    const state = typeof body?.state === "string" && body.state.trim() ? body.state.trim() : "SP";
    const segment = typeof body?.segment === "string" && body.segment.trim() ? body.segment.trim() : "RECARGA_CARTUCHOS";
    const adminName =
      typeof body?.adminName === "string" && body.adminName.trim()
        ? body.adminName.trim()
        : `Admin ${tradeName || "Loja"}`;
    const adminEmail = typeof body?.adminEmail === "string" ? body.adminEmail.trim().toLowerCase() : "";
    const adminPassword = typeof body?.adminPassword === "string" ? body.adminPassword : "";
    const planId = typeof body?.planId === "string" ? body.planId.trim() : "";
    const device = typeof body?.device === "string" && body.device.trim() ? body.device.trim() : "Navegador Web";
    const requireEmailConfirmation = Deno.env.get("AGILOS_REQUIRE_EMAIL_CONFIRMATION") === "true";

    if (!tradeName || !phone || !adminEmail) {
      return jsonResponse(req, { ok: false, error: "Preencha nome da loja, telefone e e-mail." }, 400);
    }
    if (!adminPassword || adminPassword.length < 8) {
      return jsonResponse(req, { ok: false, error: "A senha deve ter no mínimo 8 caracteres." }, 400);
    }

    const { data: existingEmail } = await admin
      .from("profiles")
      .select("id")
      .ilike("email", adminEmail)
      .limit(1)
      .maybeSingle();

    if (existingEmail) {
      const emailHash = (await sha256Hex(adminEmail)).slice(0, 16);
      logSecurityEvent("auth_register_existing_email", { ip, emailHash });
      if (requireEmailConfirmation) {
        return jsonResponse(req, {
          ok: true,
          requiresEmailConfirmation: true,
          message: "Se o e-mail for válido, enviamos as instruções para confirmar o cadastro."
        });
      }
      return jsonResponse(req, { ok: false, error: "Não foi possível concluir o cadastro com os dados informados." }, 400);
    }

    const { data: plans } = await admin
      .from("plans")
      .select("*")
      .eq("is_active", true)
      .order("monthly_price", { ascending: true });

    const matchedPlan = (plans || []).find((p: any) => p.id === planId) || (plans || [])[0];
    if (!matchedPlan) {
      return jsonResponse(req, { ok: false, error: "Nenhum plano ativo disponível para cadastro." }, 400);
    }

    const companyId = crypto.randomUUID();
    const adminId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const trialEndsIso = new Date(Date.now() + 14 * 86400000).toISOString();
    const sessionToken = crypto.randomUUID();

    const { data: company, error: compErr } = await admin
      .from("companies")
      .insert({
        id: companyId,
        corporate_name: corporateName,
        trade_name: tradeName,
        cnpj,
        phone,
        whatsapp: phone,
        email: adminEmail,
        city,
        state,
        responsible_name: adminName,
        business_segment: segment,
        active_template_keys: [segment],
        is_active: true,
        created_at: nowIso,
        updated_at: nowIso
      })
      .select("*")
      .single();

    if (compErr || !company) {
      return internalErrorResponse(
        req,
        "auth_register_company_failed",
        compErr?.message,
        "Erro ao criar empresa."
      );
    }

    const ensured = await ensureAuthUser(admin, {
      id: adminId,
      email: adminEmail,
      password: adminPassword,
      tenantId: companyId,
      role: "ADMINISTRADOR",
      isActive: true,
      emailConfirm: !requireEmailConfirmation
    });
    if (!ensured.ok) {
      await admin.from("companies").delete().eq("id", companyId);
      return internalErrorResponse(
        req,
        "auth_register_user_failed",
        ensured.error,
        "Erro ao registrar credenciais de acesso."
      );
    }

    let { data: tenantAdminGroup } = await admin
      .from("permission_groups")
      .select("id, name")
      .eq("tenant_id", companyId)
      .eq("default_role", "ADMINISTRADOR")
      .order("is_system_default", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!tenantAdminGroup) {
      await admin.rpc("seed_default_permission_groups_for_tenant", { p_tenant_id: companyId }).catch(() => {});
      const { data: retryGroup } = await admin
        .from("permission_groups")
        .select("id, name")
        .eq("tenant_id", companyId)
        .eq("default_role", "ADMINISTRADOR")
        .order("is_system_default", { ascending: false })
        .limit(1)
        .maybeSingle();
      tenantAdminGroup = retryGroup || null;
    }

    const hashedPwd = await hashAgilosPassword(adminPassword);
    const { data: profile, error: profErr } = await admin
      .from("profiles")
      .insert({
        id: adminId,
        tenant_id: companyId,
        full_name: adminName,
        email: adminEmail,
        phone,
        password: hashedPwd,
        role: "ADMINISTRADOR",
        group_id: tenantAdminGroup?.id || null,
        group_name: tenantAdminGroup?.name || "Administrador",
        max_discount_percent: 100,
        is_active: true,
        must_change_password: false,
        active_session_token: sessionToken,
        active_session_device: device,
        active_session_ip: ip,
        active_session_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso
      })
      .select("*")
      .single();

    if (profErr || !profile) {
      await admin.auth.admin.deleteUser(adminId);
      await admin.from("companies").delete().eq("id", companyId);
      return internalErrorResponse(
        req,
        "auth_register_profile_failed",
        profErr?.message,
        "Erro ao criar perfil do administrador."
      );
    }

    const { data: subscription } = await admin
      .from("subscriptions")
      .insert({
        id: crypto.randomUUID(),
        tenant_id: companyId,
        plan_id: matchedPlan.id,
        status: "TRIAL",
        starts_at: nowIso,
        expires_at: trialEndsIso,
        extra_users: 0,
        billing_cycle: "MONTHLY",
        notes: "Trial 14 dias via auto-cadastro",
        created_at: nowIso,
        updated_at: nowIso
      })
      .select("*")
      .single();

    await admin.from("company_settings").upsert(
      {
        tenant_id: companyId,
        active_templates: [segment],
        updated_at: nowIso
      },
      { onConflict: "tenant_id" }
    );

    await admin.from("audit_logs").insert({
      tenant_id: companyId,
      user_id: adminId,
      user_name: adminName,
      action: "CADASTRO_EMPRESA",
      resource: "companies",
      resource_id: companyId,
      details: `Auto-cadastro realizado: ${tradeName} (Plano ${matchedPlan.name})`
    });

    const { data: signInData } = await anonClient.auth.signInWithPassword({
      email: adminEmail,
      password: adminPassword
    });

    return jsonResponse(req, {
      ok: true,
      session: signInData?.session
        ? {
            access_token: signInData.session.access_token,
            refresh_token: signInData.session.refresh_token,
            expires_at: signInData.session.expires_at
          }
        : null,
      user: sanitizeProfile(profile),
      company,
      subscription: subscription || null,
      plans: plans || []
    });
  }

  // --------------------------------------------------------------------------
  // JWT-PROTECTED ACTIONS: sync_user_auth & logout
  // --------------------------------------------------------------------------
  const authHeader = req.headers.get("authorization") || "";
  const jwt = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
  if (!jwt) {
    return jsonResponse(req, { ok: false, error: "Token de autenticação ausente." }, 401);
  }

  const { data: authData, error: callerAuthErr } = await admin.auth.getUser(jwt);
  if (callerAuthErr || !authData?.user?.id) {
    return jsonResponse(req, { ok: false, error: "Sessão JWT inválida ou expirada." }, 401);
  }

  const { data: callerProfile } = await admin
    .from("profiles")
    .select("id, tenant_id, role, group_id, full_name, is_active, active_session_token, custom_permissions")
    .eq("id", authData.user.id)
    .maybeSingle();

  if (!callerProfile || callerProfile.is_active === false) {
    return jsonResponse(req, { ok: false, error: "Usuário inválido ou desativado." }, 403);
  }

  const callerSessionToken = (req.headers.get("x-agilos-session-token") || "").trim();

  if (action === "logout") {
    await admin
      .from("profiles")
      .update({
        active_session_token: null,
        active_session_device: null,
        active_session_ip: null,
        active_session_at: null,
        updated_at: new Date().toISOString()
      })
      .eq("id", callerProfile.id);

    await admin.auth.admin.signOut(jwt, "global").catch(() => {});

    await admin.from("audit_logs").insert({
      tenant_id: callerProfile.tenant_id,
      user_id: callerProfile.id,
      user_name: callerProfile.full_name,
      action: "LOGOUT",
      resource: "profiles",
      resource_id: callerProfile.id,
      details: `Sessão encerrada pelo usuário ${callerProfile.full_name}`
    });

    return jsonResponse(req, { ok: true });
  }

  if (action === "sync_user_auth") {
    if (
      callerProfile.active_session_token &&
      (!callerSessionToken || !timingSafeEqual(callerProfile.active_session_token, callerSessionToken))
    ) {
      logSecurityEvent("auth_session_mismatch", { userId: callerProfile.id, ip });
      return jsonResponse(req, { ok: false, error: "Sessão expirada ou conectada em outro dispositivo." }, 401);
    }

    const targetUserId = typeof body?.targetUserId === "string" ? body.targetUserId.trim() : "";
    const nextEmail = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const nextPassword = typeof body?.password === "string" ? body.password : "";
    const currentPassword = typeof body?.currentPassword === "string" ? body.currentPassword : "";
    const isActive = body?.isActive !== undefined ? Boolean(body.isActive) : undefined;
    const mustChangePassword =
      body?.mustChangePassword !== undefined ? Boolean(body.mustChangePassword) : undefined;

    if (!targetUserId) {
      return jsonResponse(req, { ok: false, error: "targetUserId é obrigatório." }, 400);
    }

    const { data: targetProfile } = await admin
      .from("profiles")
      .select("*")
      .eq("id", targetUserId)
      .maybeSingle();

    if (!targetProfile) {
      return jsonResponse(req, { ok: false, error: "Usuário alvo não encontrado." }, 404);
    }

    const isSelf = callerProfile.id === targetUserId;
    const isSuper = callerProfile.role === "SUPER_ADMIN";

    let callerCanManageUsers = callerProfile.role === "ADMINISTRADOR";
    if (!callerCanManageUsers) {
      const customPerms = callerProfile.custom_permissions as Record<string, unknown> | null;
      const hasManageCompanyCustom =
        customPerms && typeof customPerms.manage_company === "boolean"
          ? customPerms.manage_company
          : undefined;
      const hasManageUsersCustom =
        customPerms && typeof customPerms.manage_users === "boolean"
          ? customPerms.manage_users
          : undefined;

      if (hasManageCompanyCustom === true || hasManageUsersCustom === true) {
        callerCanManageUsers = true;
      } else if (
        callerProfile.group_id &&
        callerProfile.tenant_id &&
        (hasManageCompanyCustom === undefined || hasManageUsersCustom === undefined)
      ) {
        const { data: grp } = await admin
          .from("permission_groups")
          .select("permissions")
          .eq("id", callerProfile.group_id)
          .or(`tenant_id.eq.${callerProfile.tenant_id},is_system_default.eq.true`)
          .maybeSingle();

        const grpManageCompany = grp?.permissions?.manage_company === true && hasManageCompanyCustom !== false;
        const grpManageUsers = grp?.permissions?.manage_users === true && hasManageUsersCustom !== false;
        if (grpManageCompany || grpManageUsers) {
          callerCanManageUsers = true;
        }
      }
    }

    const isSameTenantAdmin =
      Boolean(callerProfile.tenant_id) &&
      callerProfile.tenant_id === targetProfile.tenant_id &&
      callerCanManageUsers;

    if (!isSelf && !isSuper && !isSameTenantAdmin) {
      logSecurityEvent("auth_forbidden_action", { callerId: callerProfile.id, targetUserId, ip, reason: "tenant_or_role" });
      return jsonResponse(req, { ok: false, error: "Sem permissão para sincronizar este usuário." }, 403);
    }

    if (targetProfile.role === "SUPER_ADMIN" && !isSuper) {
      logSecurityEvent("auth_forbidden_action", { callerId: callerProfile.id, targetUserId, ip, reason: "super_admin_target" });
      return jsonResponse(req, { ok: false, error: "Somente SUPER_ADMIN pode gerenciar credenciais de SUPER_ADMIN." }, 403);
    }

    if (!isSelf && !isSuper && targetProfile.role === "ADMINISTRADOR" && callerProfile.role !== "ADMINISTRADOR") {
      logSecurityEvent("auth_forbidden_action", { callerId: callerProfile.id, targetUserId, ip, reason: "admin_target" });
      return jsonResponse(req, { ok: false, error: "Somente ADMINISTRADOR pode gerenciar credenciais de outro administrador." }, 403);
    }

    if (isSelf && !isSuper && callerProfile.role !== "ADMINISTRADOR") {
      if (isActive !== undefined && isActive !== targetProfile.is_active) {
        logSecurityEvent("auth_forbidden_action", { callerId: callerProfile.id, ip, reason: "self_activation_change" });
        return jsonResponse(req, { ok: false, error: "Usuário não pode alterar o próprio status de ativação." }, 403);
      }
      if (nextEmail && nextEmail !== String(targetProfile.email || "").toLowerCase()) {
        logSecurityEvent("auth_forbidden_action", { callerId: callerProfile.id, ip, reason: "self_email_change" });
        return jsonResponse(req, { ok: false, error: "Solicite a um administrador a alteração do seu e-mail." }, 403);
      }
      if (mustChangePassword === false && !nextPassword) {
        return jsonResponse(req, { ok: false, error: "Informe uma nova senha válida para concluir a troca obrigatória." }, 400);
      }
    }

    if (isSelf && nextPassword) {
      if (nextPassword.length < 8) {
        return jsonResponse(req, { ok: false, error: "A nova senha deve ter no mínimo 8 caracteres." }, 400);
      }
      if (!currentPassword && !targetProfile.must_change_password) {
        return jsonResponse(req, { ok: false, error: "Informe a senha atual para alterar sua senha." }, 400);
      }
      if (currentPassword) {
        if (currentPassword === nextPassword) {
          return jsonResponse(req, { ok: false, error: "A nova senha deve ser diferente da senha atual." }, 400);
        }
        let okPwd = await verifyAgilosPassword(currentPassword, targetProfile.password);
        if (!okPwd) {
          const { data: signChk } = await anonClient.auth.signInWithPassword({
            email: targetProfile.email,
            password: currentPassword
          });
          okPwd = Boolean(signChk?.session);
        }
        if (!okPwd) {
          return jsonResponse(req, { ok: false, error: "A senha atual informada está incorreta." }, 400);
        }
      }
    }

    const currentEmail = String(targetProfile.email || "").trim().toLowerCase();
    const canChangeEmail = !(isSelf && !isSuper && callerProfile.role !== "ADMINISTRADOR");
    if (canChangeEmail && body?.email !== undefined && !isValidEmail(nextEmail)) {
      return jsonResponse(req, { ok: false, error: "Informe um endereço de e-mail válido." }, 400);
    }

    const effectiveEmail = canChangeEmail
      ? (nextEmail || currentEmail)
      : currentEmail;
    const emailChanged = Boolean(effectiveEmail && effectiveEmail !== currentEmail);

    if (emailChanged) {
      const { data: conflictProfile } = await admin
        .from("profiles")
        .select("id")
        .ilike("email", effectiveEmail)
        .neq("id", targetProfile.id)
        .limit(1)
        .maybeSingle();

      if (conflictProfile) {
        return jsonResponse(
          req,
          { ok: false, error: "Este endereço de e-mail já está em uso por outro usuário." },
          409
        );
      }
    }

    const ensured = await ensureAuthUser(admin, {
      id: targetProfile.id,
      email: effectiveEmail,
      password: nextPassword || undefined,
      tenantId: targetProfile.tenant_id,
      role: targetProfile.role,
      isActive: isActive !== undefined ? isActive : targetProfile.is_active
    });

    if (!ensured.ok) {
      if (/already|registered|exists|duplicate|unique/i.test(ensured.error || "")) {
        return jsonResponse(
          req,
          { ok: false, error: "Este endereço de e-mail já está em uso por outra conta." },
          409
        );
      }
      return internalErrorResponse(
        req,
        "auth_sync_user_failed",
        ensured.error,
        "Falha ao atualizar credenciais de autenticação."
      );
    }

    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (emailChanged) {
      patch.email = effectiveEmail;
      if (!isSelf) {
        patch.active_session_token = null;
        patch.active_session_device = null;
        patch.active_session_ip = null;
        patch.active_session_at = null;
      }
    }
    if (nextPassword) {
      patch.password = await hashAgilosPassword(nextPassword);
    }
    if (mustChangePassword !== undefined && (mustChangePassword === true || Boolean(nextPassword) || isSuper || (!isSelf && isSameTenantAdmin))) {
      patch.must_change_password = mustChangePassword;
    }

    let updatedProfile: Record<string, any> | null = null;
    if (Object.keys(patch).length > 1) {
      const { data: profUpdated, error: profUpdErr } = await admin
        .from("profiles")
        .update(patch)
        .eq("id", targetProfile.id)
        .select("*")
        .single();

      if (profUpdErr) {
        if (emailChanged) {
          await ensureAuthUser(admin, {
            id: targetProfile.id,
            email: targetProfile.email,
            tenantId: targetProfile.tenant_id,
            role: targetProfile.role,
            isActive: targetProfile.is_active
          }).catch(() => {});
        }
        return internalErrorResponse(
          req,
          "auth_sync_profile_update_failed",
          profUpdErr.message,
          "Falha ao atualizar perfil do usuário."
        );
      }
      updatedProfile = profUpdated;
    }

    if (emailChanged) {
      await admin.from("audit_logs").insert({
        tenant_id: targetProfile.tenant_id,
        user_id: callerProfile.id,
        user_name: callerProfile.full_name,
        action: "ALTERACAO_EMAIL_USUARIO",
        resource: "profiles",
        resource_id: targetProfile.id,
        details: `Alterado e-mail de acesso do usuário "${targetProfile.full_name}" de "${targetProfile.email}" para "${effectiveEmail}"`
      });
    }

    return jsonResponse(req, {
      ok: true,
      emailChanged,
      user: sanitizeProfile(updatedProfile || { ...targetProfile, ...patch })
    });
  }

  return jsonResponse(req, { ok: false, error: `Ação desconhecida: ${action}` }, 400);
});

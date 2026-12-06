import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type"
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function generateSaltHex(length = 16): string {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, length);
}

async function hashAgilosPassword(password: string): Promise<string> {
  const salt = generateSaltHex(16);
  const hash = await sha256Hex(`${salt}:${password}`);
  return `sha256:${salt}:${hash}`;
}

async function verifyAgilosPassword(password: string, stored?: string | null): Promise<boolean> {
  if (!password || !stored) return false;
  if (stored.startsWith("sha256:")) {
    const parts = stored.split(":");
    if (parts.length !== 3) return false;
    const [, salt, expectedHash] = parts;
    const computed = await sha256Hex(`${salt}:${password}`);
    return timingSafeEqual(computed, expectedHash);
  }
  return timingSafeEqual(password, stored);
}

function sanitizeProfile<T extends Record<string, any>>(profile: T | null | undefined): Omit<T, "password"> | null {
  if (!profile) return null;
  const { password: _removed, ...safe } = profile;
  return safe;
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
  }
): Promise<{ ok: boolean; error?: string }> {
  const { id, email, password, tenantId, role, isActive } = params;
  const appMeta = {
    tenant_id: tenantId || null,
    role: role || "ATENDENTE"
  };

  const { data: existingData, error: getErr } = await admin.auth.admin.getUserById(id);
  const existingUser = existingData?.user;

  if (!existingUser || getErr) {
    const effectivePwd = password && password.length >= 6 ? password : `${crypto.randomUUID()}#Agil1!`;
    const { error: createErr } = await admin.auth.admin.createUser({
      id,
      email,
      password: effectivePwd,
      email_confirm: true,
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
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || req.headers.get("apikey") || "";

  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return jsonResponse({ ok: false, error: "Configuração do servidor Supabase indisponível." }, 500);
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
    return jsonResponse({ ok: false, error: "Payload JSON inválido." }, 400);
  }

  const action = typeof body?.action === "string" ? body.action.trim() : "";

  // --------------------------------------------------------------------------
  // ACTION: login
  // --------------------------------------------------------------------------
  if (action === "login") {
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const device = typeof body?.device === "string" && body.device.trim() ? body.device.trim() : "Navegador Web";
    const force = Boolean(body?.force);

    if (!email || !password) {
      return jsonResponse({ ok: false, error: "Informe e-mail e senha." }, 400);
    }

    const { data: profile, error: profErr } = await admin
      .from("profiles")
      .select("*")
      .ilike("email", email)
      .limit(1)
      .maybeSingle();

    if (profErr || !profile) {
      return jsonResponse({ ok: false, error: "E-mail ou senha incorretos." }, 401);
    }
    if (profile.is_active === false) {
      return jsonResponse({ ok: false, error: "Este usuário está desativado." }, 403);
    }

    let passwordValid = await verifyAgilosPassword(password, profile.password);
    if (!passwordValid) {
      // Fallback: if password was managed directly in Supabase Auth
      const { data: authSignIn } = await anonClient.auth.signInWithPassword({
        email: profile.email,
        password
      });
      if (authSignIn?.session && authSignIn?.user?.id === profile.id) {
        passwordValid = true;
      }
    }

    if (!passwordValid) {
      return jsonResponse({ ok: false, error: "E-mail ou senha incorretos." }, 401);
    }

    if (!force && profile.active_session_token) {
      return jsonResponse({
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
      return jsonResponse({ ok: false, error: ensured.error || "Falha ao sincronizar sessão segura." }, 500);
    }

    const { data: signInData, error: signInErr } = await anonClient.auth.signInWithPassword({
      email: profile.email,
      password
    });

    if (signInErr || !signInData?.session) {
      return jsonResponse({ ok: false, error: signInErr?.message || "Falha ao emitir token JWT de sessão." }, 500);
    }

    const sessionToken = crypto.randomUUID();
    const sessionAt = new Date().toISOString();
    const profilePatch: Record<string, any> = {
      active_session_token: sessionToken,
      active_session_device: device,
      active_session_at: sessionAt,
      updated_at: sessionAt
    };

    if (!profile.password || !String(profile.password).startsWith("sha256:")) {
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

    return jsonResponse({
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

    if (!tradeName || !phone || !adminEmail) {
      return jsonResponse({ ok: false, error: "Preencha nome da loja, telefone e e-mail." }, 400);
    }
    if (!adminPassword || adminPassword.length < 8) {
      return jsonResponse({ ok: false, error: "A senha deve ter no mínimo 8 caracteres." }, 400);
    }

    const { data: existingEmail } = await admin
      .from("profiles")
      .select("id")
      .ilike("email", adminEmail)
      .limit(1)
      .maybeSingle();

    if (existingEmail) {
      return jsonResponse({ ok: false, error: "Este e-mail já está cadastrado no sistema." }, 409);
    }

    const { data: plans } = await admin
      .from("plans")
      .select("*")
      .eq("is_active", true)
      .order("monthly_price", { ascending: true });

    const matchedPlan = (plans || []).find((p: any) => p.id === planId) || (plans || [])[0];
    if (!matchedPlan) {
      return jsonResponse({ ok: false, error: "Nenhum plano ativo disponível para cadastro." }, 400);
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
      return jsonResponse({ ok: false, error: compErr?.message || "Erro ao criar empresa." }, 500);
    }

    const ensured = await ensureAuthUser(admin, {
      id: adminId,
      email: adminEmail,
      password: adminPassword,
      tenantId: companyId,
      role: "ADMINISTRADOR",
      isActive: true
    });
    if (!ensured.ok) {
      await admin.from("companies").delete().eq("id", companyId);
      return jsonResponse({ ok: false, error: ensured.error || "Erro ao registrar credenciais de acesso." }, 500);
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
        group_id: "default-admin-group",
        group_name: "Administrador (Acesso Total)",
        max_discount_percent: 100,
        is_active: true,
        must_change_password: false,
        active_session_token: sessionToken,
        active_session_device: device,
        active_session_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso
      })
      .select("*")
      .single();

    if (profErr || !profile) {
      await admin.auth.admin.deleteUser(adminId);
      await admin.from("companies").delete().eq("id", companyId);
      return jsonResponse({ ok: false, error: profErr?.message || "Erro ao criar perfil do administrador." }, 500);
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

    return jsonResponse({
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
    return jsonResponse({ ok: false, error: "Token de autenticação ausente." }, 401);
  }

  const { data: callerAuth, error: callerAuthErr } = await admin.auth.getUser(jwt);
  if (callerAuthErr || !callerAuth?.user?.id) {
    return jsonResponse({ ok: false, error: "Sessão JWT inválida ou expirada." }, 401);
  }

  const { data: callerProfile } = await admin
    .from("profiles")
    .select("id, tenant_id, role, full_name, is_active, custom_permissions")
    .eq("id", callerAuth.user.id)
    .maybeSingle();

  if (!callerProfile || callerProfile.is_active === false) {
    return jsonResponse({ ok: false, error: "Usuário inválido ou desativado." }, 403);
  }

  if (action === "logout") {
    await admin
      .from("profiles")
      .update({
        active_session_token: null,
        updated_at: new Date().toISOString()
      })
      .eq("id", callerProfile.id);

    await admin.from("audit_logs").insert({
      tenant_id: callerProfile.tenant_id,
      user_id: callerProfile.id,
      user_name: callerProfile.full_name,
      action: "LOGOUT",
      resource: "profiles",
      resource_id: callerProfile.id,
      details: `Sessão encerrada pelo usuário ${callerProfile.full_name}`
    });

    return jsonResponse({ ok: true });
  }

  if (action === "sync_user_auth") {
    const targetUserId = typeof body?.targetUserId === "string" ? body.targetUserId.trim() : "";
    const nextEmail = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const nextPassword = typeof body?.password === "string" ? body.password : "";
    const currentPassword = typeof body?.currentPassword === "string" ? body.currentPassword : "";
    const isActive = body?.isActive !== undefined ? Boolean(body.isActive) : undefined;
    const mustChangePassword =
      body?.mustChangePassword !== undefined ? Boolean(body.mustChangePassword) : undefined;

    if (!targetUserId) {
      return jsonResponse({ ok: false, error: "targetUserId é obrigatório." }, 400);
    }

    const { data: targetProfile } = await admin
      .from("profiles")
      .select("*")
      .eq("id", targetUserId)
      .maybeSingle();

    if (!targetProfile) {
      return jsonResponse({ ok: false, error: "Usuário alvo não encontrado." }, 404);
    }

    const isSelf = callerProfile.id === targetUserId;
    const isSuper = callerProfile.role === "SUPER_ADMIN";
    const isSameTenantAdmin =
      callerProfile.tenant_id === targetProfile.tenant_id &&
      (callerProfile.role === "ADMINISTRADOR" ||
        Boolean(callerProfile.custom_permissions?.manage_company) ||
        Boolean(callerProfile.custom_permissions?.manage_users));

    if (!isSelf && !isSuper && !isSameTenantAdmin) {
      return jsonResponse({ ok: false, error: "Sem permissão para sincronizar este usuário." }, 403);
    }

    if (isSelf && nextPassword) {
      if (!currentPassword && !targetProfile.must_change_password) {
        return jsonResponse({ ok: false, error: "Informe a senha atual para alterar sua senha." }, 400);
      }
      if (currentPassword) {
        let okPwd = await verifyAgilosPassword(currentPassword, targetProfile.password);
        if (!okPwd) {
          const { data: signChk } = await anonClient.auth.signInWithPassword({
            email: targetProfile.email,
            password: currentPassword
          });
          okPwd = Boolean(signChk?.session);
        }
        if (!okPwd) {
          return jsonResponse({ ok: false, error: "A senha atual informada está incorreta." }, 400);
        }
      }
    }

    const ensured = await ensureAuthUser(admin, {
      id: targetProfile.id,
      email: nextEmail || targetProfile.email,
      password: nextPassword || undefined,
      tenantId: targetProfile.tenant_id,
      role: targetProfile.role,
      isActive: isActive !== undefined ? isActive : targetProfile.is_active
    });

    if (!ensured.ok) {
      return jsonResponse({ ok: false, error: ensured.error || "Falha ao atualizar Auth." }, 500);
    }

    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (nextPassword) {
      patch.password = await hashAgilosPassword(nextPassword);
    }
    if (mustChangePassword !== undefined) {
      patch.must_change_password = mustChangePassword;
    }

    if (Object.keys(patch).length > 1) {
      await admin.from("profiles").update(patch).eq("id", targetProfile.id);
    }

    return jsonResponse({ ok: true });
  }

  return jsonResponse({ ok: false, error: `Ação desconhecida: ${action}` }, 400);
});

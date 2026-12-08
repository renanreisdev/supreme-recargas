import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const DEFAULT_ALLOWED_ORIGINS = [
  "https://agilos.supremeapps.com.br",
  "http://localhost:3000",
  "http://127.0.0.1:3000"
];

const API_VERSION_RE = /^v\d{1,2}\.\d{1,2}$/;
const META_NUMERIC_ID_RE = /^\d{5,30}$/;
const TEMPLATE_NAME_RE = /^[a-z0-9_]{1,128}$/;
const TEMPLATE_LANG_RE = /^[a-z]{2}(_[A-Z]{2})?$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIGNATURE_HEADER_RE = /^sha256=([0-9a-f]{64})$/i;
const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024;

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
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-agilos-user-id, x-agilos-session-token"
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

function logSecurityEvent(event: string, meta: Record<string, unknown> = {}) {
  try {
    console.warn(
      JSON.stringify({
        ts: new Date().toISOString(),
        service: "whatsapp-official",
        event,
        ...meta
      })
    );
  } catch {
    // ignore logging failure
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
  admin: any,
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
    // fallback to per-isolate bucket map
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

const ENC_PREFIX = "enc:v1:";

async function getCredentialsAesKey(): Promise<CryptoKey | null> {
  const rawKey = (Deno.env.get("WHATSAPP_CREDENTIALS_KEY") || "").trim();
  if (!rawKey) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawKey));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function encryptSecret(plain?: string | null): Promise<string> {
  const clean = (plain || "").trim();
  if (!clean) return "";
  if (clean.startsWith(ENC_PREFIX)) return clean;

  const aesKey = await getCredentialsAesKey();
  if (!aesKey) {
    logSecurityEvent("whatsapp_credentials_key_missing", {});
    return clean;
  }

  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    aesKey,
    new TextEncoder().encode(clean)
  );
  return `${ENC_PREFIX}${toBase64(iv)}:${toBase64(new Uint8Array(cipherBuf))}`;
}

async function decryptSecret(stored?: string | null): Promise<string> {
  const clean = (stored || "").trim();
  if (!clean) return "";
  if (!clean.startsWith(ENC_PREFIX)) return clean;

  const aesKey = await getCredentialsAesKey();
  if (!aesKey) {
    logSecurityEvent("whatsapp_decrypt_missing_key", {});
    return "";
  }

  try {
    const rest = clean.slice(ENC_PREFIX.length);
    const sepIdx = rest.indexOf(":");
    if (sepIdx <= 0) return "";
    const iv = fromBase64(rest.slice(0, sepIdx));
    const cipherBytes = fromBase64(rest.slice(sepIdx + 1));
    const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, aesKey, cipherBytes);
    return new TextDecoder().decode(plainBuf);
  } catch {
    logSecurityEvent("whatsapp_decrypt_failed", {});
    return "";
  }
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length === 0 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const enc = new TextEncoder();
  return timingSafeEqualBytes(enc.encode(a), enc.encode(b));
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function verifyMetaHmacSha256(
  rawBytes: Uint8Array,
  secret: string,
  signatureHex: string
): Promise<boolean> {
  const cleanSecret = secret.trim();
  if (!cleanSecret) return false;
  const expectedBytes = hexToBytes(signatureHex);
  if (!expectedBytes) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(cleanSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, rawBytes);
  return timingSafeEqualBytes(new Uint8Array(sigBuf), expectedBytes);
}

function maskToken(token?: string | null): string {
  const clean = (token || "").trim();
  if (!clean) return "";
  if (clean.length <= 8) return "••••••••";
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

function normalizeBrazilWhatsAppE164(rawPhone?: string | null): string | null {
  const digits = (rawPhone || "").replace(/\D/g, "").replace(/^0+/, "");
  if (!digits) return null;
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    return digits;
  }
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  if (digits.length >= 12 && digits.length <= 15) {
    return digits;
  }
  return null;
}

function randomHexToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sanitizeConfigForClient(
  row: any,
  webhookUrl: string,
  fallbackTenantId: string,
  canManage: boolean
) {
  const cfg = row || {};
  const token = await decryptSecret(typeof cfg.access_token === "string" ? cfg.access_token : "");
  const appSecret = await decryptSecret(typeof cfg.app_secret === "string" ? cfg.app_secret : "");
  return {
    tenant_id: cfg.tenant_id || fallbackTenantId,
    enabled: Boolean(cfg.enabled),
    phone_number_id: cfg.phone_number_id || "",
    waba_id: cfg.waba_id || "",
    has_access_token: Boolean(token.trim()),
    access_token_masked: canManage ? maskToken(token) : "",
    has_app_secret: Boolean(appSecret.trim()),
    app_secret_masked: canManage ? maskToken(appSecret) : "",
    webhook_verify_token: canManage ? cfg.webhook_verify_token || "" : "",
    webhook_url: webhookUrl,
    api_version: cfg.api_version || "v21.0",
    trigger_on_open: Boolean(cfg.trigger_on_open),
    trigger_on_ready: cfg.trigger_on_ready !== undefined ? Boolean(cfg.trigger_on_ready) : true,
    trigger_on_quality_review:
      cfg.trigger_on_quality_review !== undefined ? Boolean(cfg.trigger_on_quality_review) : true,
    trigger_on_delivered: Boolean(cfg.trigger_on_delivered),
    trigger_on_pickup_reminder: Boolean(cfg.trigger_on_pickup_reminder),
    template_order_opened: cfg.template_order_opened || "agilos_os_aberta",
    template_order_ready: cfg.template_order_ready || "agilos_os_pronta",
    template_quality_review: cfg.template_quality_review || "agilos_aprovacao_qualidade",
    template_order_delivered: cfg.template_order_delivered || "agilos_os_entregue",
    template_pickup_reminder: cfg.template_pickup_reminder || "agilos_lembrete_retirada",
    template_language: cfg.template_language || "pt_BR",
    verified_phone_display: cfg.verified_phone_display || undefined,
    verified_business_name: cfg.verified_business_name || undefined,
    last_tested_at: cfg.last_tested_at || undefined,
    updated_at: cfg.updated_at || undefined
  };
}

function buildMetaTemplatePayload(
  toE164: string,
  templateName: string,
  languageCode: string,
  bodyParams: string[]
) {
  const cleanParams = bodyParams
    .map((v) => String(v ?? "").trim())
    .filter((v) => v.length > 0);

  const templateObj: Record<string, unknown> = {
    name: templateName,
    language: { code: languageCode || "pt_BR" }
  };

  if (cleanParams.length > 0 && templateName !== "hello_world") {
    templateObj.components = [
      {
        type: "body",
        parameters: cleanParams.map((text) => ({
          type: "text",
          text: text.slice(0, 1000)
        }))
      }
    ];
  }

  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: toE164,
    type: "template",
    template: templateObj
  };
}

function mapMetaWebhookStatus(rawStatus?: string): string {
  const s = (rawStatus || "").toLowerCase();
  if (s === "sent") return "SENT";
  if (s === "delivered") return "DELIVERED";
  if (s === "read") return "READ";
  if (s === "failed") return "FAILED";
  return s ? s.toUpperCase() : "SENT";
}

const ATTENDANT_PERMS = new Set([
  "create_entry",
  "view_entries",
  "view_pickup_reminders",
  "register_delivery",
  "print_ticket",
  "view_customers",
  "create_customer",
  "edit_customer",
  "orders_view",
  "orders_create",
  "orders_print",
  "cash_register_operate",
  "cash_register_sangria",
  "cash_register_close"
]);

const TECH_PERMS = new Set([
  "technical_workbench",
  "register_weight",
  "register_diagnosis",
  "update_tech_status",
  "technical_update",
  "view_entries",
  "orders_view"
]);

async function hasProfilePermission(
  admin: any,
  profile: any,
  perm: string
): Promise<boolean> {
  if (!profile || profile.is_active === false) return false;
  if (profile.role === "SUPER_ADMIN" || profile.role === "ADMINISTRADOR") return true;

  if (profile.custom_permissions && typeof profile.custom_permissions[perm] === "boolean") {
    return profile.custom_permissions[perm];
  }

  if (profile.group_id) {
    const { data: grp } = await admin
      .from("permission_groups")
      .select("permissions")
      .eq("id", profile.group_id)
      .or(`tenant_id.eq.${profile.tenant_id},is_system_default.eq.true`)
      .limit(1)
      .maybeSingle();

    if (grp?.permissions && typeof grp.permissions[perm] === "boolean") {
      return grp.permissions[perm];
    }
  }

  if (profile.role === "ATENDENTE") return ATTENDANT_PERMS.has(perm);
  if (profile.role === "TECNICO") return TECH_PERMS.has(perm);
  return false;
}

async function hasAnyProfilePermission(
  admin: any,
  profile: any,
  perms: string[]
): Promise<boolean> {
  for (const p of perms) {
    if (await hasProfilePermission(admin, profile, p)) return true;
  }
  return false;
}

async function hasWhatsAppApiEntitlement(admin: any, tenantId: string): Promise<boolean> {
  const { data: sub } = await admin
    .from("subscriptions")
    .select("status, plan_id")
    .eq("tenant_id", tenantId)
    .in("status", ["ACTIVE", "TRIAL"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!sub || !sub.plan_id) return false;

  const { data: plan } = await admin
    .from("plans")
    .select("features")
    .eq("id", sub.plan_id)
    .maybeSingle();

  if (!plan) return false;
  if (!Array.isArray(plan.features) || plan.features.length === 0) return true;

  return plan.features.some(
    (f: unknown) => f === "API Oficial do WhatsApp (Meta Cloud)" || f === "whatsapp_api"
  );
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

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(req, { ok: false, error: "Supabase environment variables not configured." }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const webhookUrl = `${supabaseUrl}/functions/v1/whatsapp-official`;

  // 1. Meta Webhook Challenge Verification (GET)
  if (req.method === "GET") {
    const url = new URL(req.url);
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");

    if (mode === "subscribe" && token && challenge) {
      const { data: matched } = await admin
        .from("whatsapp_tenant_configs")
        .select("tenant_id, webhook_verify_token")
        .eq("webhook_verify_token", token)
        .maybeSingle();

      if (
        matched?.webhook_verify_token &&
        timingSafeEqualStrings(matched.webhook_verify_token, token)
      ) {
        return new Response(challenge, {
          status: 200,
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      }
      return new Response("Forbidden", { status: 403 });
    }

    if (!originAllowed) {
      return jsonResponse(req, { ok: false, error: "Origem não autorizada." }, 403);
    }

    return jsonResponse(req, { ok: true, service: "agilos-whatsapp-official", webhook_url: webhookUrl });
  }

  if (req.method !== "POST") {
    return jsonResponse(req, { ok: false, error: "Method not allowed." }, 405);
  }

  // Read raw body bytes ONCE so Meta X-Hub-Signature-256 validates over exact bytes received
  const rawBytes = new Uint8Array(await req.arrayBuffer());
  if (rawBytes.byteLength > MAX_PAYLOAD_BYTES) {
    return jsonResponse(req, { ok: false, error: "Payload excede limite permitido." }, 413);
  }

  let body: any = {};
  try {
    const rawText = new TextDecoder().decode(rawBytes);
    body = rawText.trim() ? JSON.parse(rawText) : {};
  } catch {
    return jsonResponse(req, { ok: false, error: "Invalid JSON payload." }, 400);
  }

  // 2. Meta Cloud API Webhook Status Callback (HMAC X-Hub-Signature-256 mandatory)
  if (body?.object === "whatsapp_business_account" && Array.isArray(body?.entry)) {
    const sigHeader = (req.headers.get("x-hub-signature-256") || "").trim();
    const sigMatch = SIGNATURE_HEADER_RE.exec(sigHeader);
    if (!sigMatch) {
      logSecurityEvent("webhook_signature_missing", {});
      return jsonResponse(
        req,
        { ok: false, error: "Cabeçalho X-Hub-Signature-256 ausente ou malformado." },
        401
      );
    }
    const sigHex = sigMatch[1];

    const candidatePhoneIds = new Set<string>();
    for (const entry of body.entry) {
      for (const change of entry?.changes || []) {
        const pnId = typeof change?.value?.metadata?.phone_number_id === "string"
          ? change.value.metadata.phone_number_id.trim()
          : "";
        if (pnId && META_NUMERIC_ID_RE.test(pnId)) {
          candidatePhoneIds.add(pnId);
        }
      }
    }

    const globalFallbackSecret = (Deno.env.get("META_APP_SECRET") || "").trim();
    const verifiedTenantsByPhoneId = new Map<string, string[]>();
    let anyVerified = false;

    if (candidatePhoneIds.size > 0) {
      const { data: configs } = await admin
        .from("whatsapp_tenant_configs")
        .select("tenant_id, phone_number_id, app_secret")
        .in("phone_number_id", Array.from(candidatePhoneIds));

      for (const row of configs || []) {
        const rowSecret = await decryptSecret(typeof row.app_secret === "string" ? row.app_secret : "");
        const secretToUse = rowSecret || globalFallbackSecret;
        if (!secretToUse) continue;
        const okSig = await verifyMetaHmacSha256(rawBytes, secretToUse, sigHex);
        if (okSig) {
          anyVerified = true;
          const existingList = verifiedTenantsByPhoneId.get(row.phone_number_id) || [];
          existingList.push(row.tenant_id);
          verifiedTenantsByPhoneId.set(row.phone_number_id, existingList);
        }
      }
    } else if (globalFallbackSecret) {
      anyVerified = await verifyMetaHmacSha256(rawBytes, globalFallbackSecret, sigHex);
    }

    if (!anyVerified) {
      logSecurityEvent("webhook_signature_invalid", {
        phoneIdsCount: candidatePhoneIds.size
      });
      return jsonResponse(req, { ok: false, error: "Assinatura X-Hub-Signature-256 inválida." }, 403);
    }

    const nowIso = new Date().toISOString();
    for (const entry of body.entry) {
      for (const change of entry?.changes || []) {
        const pnId = typeof change?.value?.metadata?.phone_number_id === "string"
          ? change.value.metadata.phone_number_id.trim()
          : "";
        const targetTenantIds = verifiedTenantsByPhoneId.get(pnId);
        if (!targetTenantIds || targetTenantIds.length === 0) continue;

        const statuses = change?.value?.statuses;
        if (!Array.isArray(statuses)) continue;
        for (const st of statuses) {
          const metaId = st?.id;
          if (!metaId || typeof metaId !== "string") continue;
          const mappedStatus = mapMetaWebhookStatus(st?.status);
          const errorDetail =
            Array.isArray(st?.errors) && st.errors.length > 0
              ? `${st.errors[0]?.title || "Erro Meta"} (${st.errors[0]?.code || ""}): ${st.errors[0]?.message || ""}`
              : null;

          const updatePayload: Record<string, unknown> = {
            status: mappedStatus,
            updated_at: nowIso
          };
          if (errorDetail) {
            updatePayload.error_message = errorDetail;
          }

          await admin
            .from("whatsapp_message_logs")
            .update(updatePayload)
            .eq("meta_message_id", metaId)
            .in("tenant_id", targetTenantIds);
        }
      }
    }
    return jsonResponse(req, { received: true });
  }

  // Reject disallowed browser Origins for client API actions
  if (!originAllowed) {
    logSecurityEvent("origin_rejected", { origin: rawOrigin });
    return jsonResponse(req, { ok: false, error: "Origem não autorizada." }, 403);
  }

  // 3. Authenticated AgilOS Client Action (Real Supabase Auth JWT required)
  const authHeader = (req.headers.get("authorization") || "").trim();
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
  const jwt = bearerMatch?.[1]?.trim() || "";
  if (!jwt) {
    return jsonResponse(req, { ok: false, error: "Token de autenticação ausente." }, 401);
  }

  const { data: authData, error: authErr } = await admin.auth.getUser(jwt);
  if (authErr || !authData?.user?.id) {
    return jsonResponse(req, { ok: false, error: "Sessão JWT inválida ou expirada." }, 401);
  }

  const verifiedUserId = authData.user.id;
  const headerUserId = (req.headers.get("x-agilos-user-id") || "").trim();
  if (headerUserId && headerUserId !== verifiedUserId) {
    return jsonResponse(req, { ok: false, error: "Identidade de usuário inconsistente." }, 403);
  }

  const tenantId = typeof body?.tenant_id === "string" ? body.tenant_id.trim() : "";
  if (!tenantId || !UUID_RE.test(tenantId)) {
    return jsonResponse(req, { ok: false, error: "Identificador da empresa inválido ou ausente." }, 400);
  }

  const { data: profile, error: profErr } = await admin
    .from("profiles")
    .select("id, tenant_id, role, group_id, full_name, is_active, active_session_token, custom_permissions")
    .eq("id", verifiedUserId)
    .maybeSingle();

  if (profErr || !profile || profile.is_active === false) {
    return jsonResponse(req, { ok: false, error: "Usuário inválido ou inativo." }, 401);
  }

  const sessionToken = (req.headers.get("x-agilos-session-token") || "").trim();
  if (
    profile.active_session_token &&
    (!sessionToken || !timingSafeEqualStrings(profile.active_session_token, sessionToken))
  ) {
    return jsonResponse(req, { ok: false, error: "Sessão expirada ou conectada em outro dispositivo." }, 401);
  }

  if (profile.role !== "SUPER_ADMIN" && profile.tenant_id !== tenantId) {
    return jsonResponse(req, { ok: false, error: "Acesso negado para esta empresa." }, 403);
  }

  if (profile.role !== "SUPER_ADMIN") {
    const entitled = await hasWhatsAppApiEntitlement(admin, tenantId);
    if (!entitled) {
      return jsonResponse(
        req,
        { ok: false, error: "Módulo API Oficial do WhatsApp não incluído no plano atual da empresa." },
        403
      );
    }
  }

  const canManage = await hasProfilePermission(admin, profile, "manage_company");

  const action = typeof body?.action === "string" ? body.action.trim() : "";

  // ACTION: get_config
  if (action === "get_config") {
    let { data: cfg } = await admin
      .from("whatsapp_tenant_configs")
      .select("*")
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (!cfg && canManage) {
      const { data: inserted } = await admin
        .from("whatsapp_tenant_configs")
        .upsert(
          {
            tenant_id: tenantId,
            webhook_verify_token: randomHexToken()
          },
          { onConflict: "tenant_id" }
        )
        .select("*")
        .maybeSingle();
      cfg = inserted || null;
    }

    const canViewLogs =
      canManage ||
      (await hasAnyProfilePermission(admin, profile, [
        "view_entries",
        "orders_view",
        "view_customers"
      ]));

    let logs: any[] = [];
    if (canViewLogs) {
      const orderId = typeof body?.service_order_id === "string" ? body.service_order_id.trim() : "";
      let logsQuery = admin
        .from("whatsapp_message_logs")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(orderId ? 20 : 30);

      if (orderId && UUID_RE.test(orderId)) {
        logsQuery = logsQuery.eq("service_order_id", orderId);
      }

      const { data: fetchedLogs } = await logsQuery;
      logs = fetchedLogs || [];
    }

    return jsonResponse(req, {
      ok: true,
      config: await sanitizeConfigForClient(cfg, webhookUrl, tenantId, canManage),
      logs
    });
  }

  // ACTION: save_config
  if (action === "save_config") {
    if (!canManage) {
      return jsonResponse(req, { ok: false, error: "Apenas administradores podem configurar a API do WhatsApp." }, 403);
    }

    const { data: existing } = await admin
      .from("whatsapp_tenant_configs")
      .select("*")
      .eq("tenant_id", tenantId)
      .maybeSingle();

    const nextEnabled = body?.enabled !== undefined ? Boolean(body.enabled) : Boolean(existing?.enabled);
    const nextPhoneNumberId =
      body?.phone_number_id !== undefined
        ? String(body.phone_number_id || "").trim()
        : existing?.phone_number_id || "";
    const nextWabaId =
      body?.waba_id !== undefined ? String(body.waba_id || "").trim() : existing?.waba_id || "";
    const nextApiVersion =
      body?.api_version !== undefined
        ? String(body.api_version || "v21.0").trim() || "v21.0"
        : existing?.api_version || "v21.0";
    const nextLang =
      body?.template_language !== undefined
        ? String(body.template_language || "pt_BR").trim()
        : existing?.template_language || "pt_BR";

    const nextTemplates = {
      opened:
        body?.template_order_opened !== undefined
          ? String(body.template_order_opened || "agilos_os_aberta").trim()
          : existing?.template_order_opened || "agilos_os_aberta",
      ready:
        body?.template_order_ready !== undefined
          ? String(body.template_order_ready || "agilos_os_pronta").trim()
          : existing?.template_order_ready || "agilos_os_pronta",
      quality:
        body?.template_quality_review !== undefined
          ? String(body.template_quality_review || "agilos_aprovacao_qualidade").trim()
          : existing?.template_quality_review || "agilos_aprovacao_qualidade",
      delivered:
        body?.template_order_delivered !== undefined
          ? String(body.template_order_delivered || "agilos_os_entregue").trim()
          : existing?.template_order_delivered || "agilos_os_entregue",
      reminder:
        body?.template_pickup_reminder !== undefined
          ? String(body.template_pickup_reminder || "agilos_lembrete_retirada").trim()
          : existing?.template_pickup_reminder || "agilos_lembrete_retirada"
    };

    if (!API_VERSION_RE.test(nextApiVersion)) {
      return jsonResponse(req, { ok: false, error: "Versão da Graph API inválida (ex: v21.0)." }, 400);
    }
    if ((nextEnabled || nextPhoneNumberId) && !META_NUMERIC_ID_RE.test(nextPhoneNumberId)) {
      return jsonResponse(req, { ok: false, error: "Phone Number ID inválido (apenas dígitos)." }, 400);
    }
    if (nextWabaId && !META_NUMERIC_ID_RE.test(nextWabaId)) {
      return jsonResponse(req, { ok: false, error: "WABA ID inválido (apenas dígitos)." }, 400);
    }
    if (!TEMPLATE_LANG_RE.test(nextLang)) {
      return jsonResponse(req, { ok: false, error: "Idioma de template inválido (ex: pt_BR)." }, 400);
    }
    for (const tmplName of Object.values(nextTemplates)) {
      if (!TEMPLATE_NAME_RE.test(tmplName)) {
        return jsonResponse(
          req,
          { ok: false, error: "Nome de template inválido (use apenas letras minúsculas, números e _)." },
          400
        );
      }
    }

    const incomingToken = typeof body?.access_token === "string" ? body.access_token.trim() : "";
    const clearToken = Boolean(body?.clear_access_token);
    const nextToken = clearToken
      ? ""
      : incomingToken
        ? await encryptSecret(incomingToken)
        : existing?.access_token || "";

    const incomingSecret = typeof body?.app_secret === "string" ? body.app_secret.trim() : "";
    const clearSecret = Boolean(body?.clear_app_secret);
    const nextSecret = clearSecret
      ? ""
      : incomingSecret
        ? await encryptSecret(incomingSecret)
        : existing?.app_secret || "";

    const upsertRow = {
      tenant_id: tenantId,
      enabled: nextEnabled,
      phone_number_id: nextPhoneNumberId,
      waba_id: nextWabaId,
      access_token: nextToken,
      app_secret: nextSecret,
      webhook_verify_token: existing?.webhook_verify_token || randomHexToken(),
      api_version: nextApiVersion,
      trigger_on_open:
        body?.trigger_on_open !== undefined
          ? Boolean(body.trigger_on_open)
          : Boolean(existing?.trigger_on_open),
      trigger_on_ready:
        body?.trigger_on_ready !== undefined
          ? Boolean(body.trigger_on_ready)
          : existing?.trigger_on_ready !== undefined
            ? Boolean(existing.trigger_on_ready)
            : true,
      trigger_on_quality_review:
        body?.trigger_on_quality_review !== undefined
          ? Boolean(body.trigger_on_quality_review)
          : existing?.trigger_on_quality_review !== undefined
            ? Boolean(existing.trigger_on_quality_review)
            : true,
      trigger_on_delivered:
        body?.trigger_on_delivered !== undefined
          ? Boolean(body.trigger_on_delivered)
          : Boolean(existing?.trigger_on_delivered),
      trigger_on_pickup_reminder:
        body?.trigger_on_pickup_reminder !== undefined
          ? Boolean(body.trigger_on_pickup_reminder)
          : Boolean(existing?.trigger_on_pickup_reminder),
      template_order_opened: nextTemplates.opened,
      template_order_ready: nextTemplates.ready,
      template_quality_review: nextTemplates.quality,
      template_order_delivered: nextTemplates.delivered,
      template_pickup_reminder: nextTemplates.reminder,
      template_language: nextLang,
      updated_at: new Date().toISOString()
    };

    const { data: saved, error: saveErr } = await admin
      .from("whatsapp_tenant_configs")
      .upsert(upsertRow, { onConflict: "tenant_id" })
      .select("*")
      .single();

    if (saveErr) {
      return internalErrorResponse(
        req,
        "whatsapp_save_config_failed",
        saveErr.message,
        "Falha ao salvar configurações."
      );
    }

    return jsonResponse(req, {
      ok: true,
      config: await sanitizeConfigForClient(saved, webhookUrl, tenantId, canManage)
    });
  }

  // ACTION: test_connection
  if (action === "test_connection") {
    if (!canManage) {
      return jsonResponse(req, { ok: false, error: "Apenas administradores podem testar a conexão." }, 403);
    }

    const testAllowed = await enforceRateLimit(admin, `wa_test:${tenantId}`, 10, 600);
    if (!testAllowed) {
      logSecurityEvent("whatsapp_rate_limited", { action: "test_connection", tenantId });
      return jsonResponse(req, { ok: false, error: "Muitos testes consecutivos. Aguarde alguns minutos." }, 429);
    }

    const { data: cfg } = await admin
      .from("whatsapp_tenant_configs")
      .select("*")
      .eq("tenant_id", tenantId)
      .maybeSingle();

    const phoneNumberId =
      (typeof body?.phone_number_id === "string" && body.phone_number_id.trim()) ||
      cfg?.phone_number_id ||
      "";
    const storedAccessToken = await decryptSecret(cfg?.access_token);
    const rawAccessToken =
      (typeof body?.access_token === "string" && body.access_token.trim()) ||
      storedAccessToken ||
      "";
    const apiVersion =
      (typeof body?.api_version === "string" && body.api_version.trim()) ||
      cfg?.api_version ||
      "v21.0";

    if (!phoneNumberId || !rawAccessToken) {
      return jsonResponse(
        req,
        { ok: false, error: "Informe o Phone Number ID e o Access Token da Meta para testar." },
        400
      );
    }
    if (!API_VERSION_RE.test(apiVersion) || !META_NUMERIC_ID_RE.test(phoneNumberId)) {
      return jsonResponse(
        req,
        { ok: false, error: "Phone Number ID ou versão da Graph API em formato inválido." },
        400
      );
    }

    const verifyResp = await fetch(
      `https://graph.facebook.com/${apiVersion}/${phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`,
      {
        headers: {
          Authorization: `Bearer ${rawAccessToken}`
        }
      }
    );
    const verifyData: any = await verifyResp.json().catch(() => ({}));

    if (!verifyResp.ok) {
      const msg =
        verifyData?.error?.message ||
        `Falha ao validar credenciais na Meta (HTTP ${verifyResp.status}).`;
      return jsonResponse(req, { ok: false, error: msg }, 400);
    }

    const nowIso = new Date().toISOString();
    const verifiedPhone = verifyData?.display_phone_number || null;
    const verifiedName = verifyData?.verified_name || null;
    const encryptedAccessToken = await encryptSecret(rawAccessToken);

    const { data: updatedCfg } = await admin
      .from("whatsapp_tenant_configs")
      .upsert(
        {
          tenant_id: tenantId,
          phone_number_id: phoneNumberId,
          access_token: encryptedAccessToken,
          api_version: apiVersion,
          webhook_verify_token: cfg?.webhook_verify_token || randomHexToken(),
          verified_phone_display: verifiedPhone,
          verified_business_name: verifiedName,
          last_tested_at: nowIso,
          updated_at: nowIso
        },
        { onConflict: "tenant_id" }
      )
      .select("*")
      .maybeSingle();

    const testPhoneRaw =
      typeof body?.test_recipient_phone === "string" ? body.test_recipient_phone.trim() : "";
    let testMessageId: string | null = null;
    let testSendError: string | null = null;

    if (testPhoneRaw) {
      const e164 = normalizeBrazilWhatsAppE164(testPhoneRaw);
      if (!e164) {
        return jsonResponse(
          req,
          { ok: false, error: "Número de destino para teste inválido. Informe DDD + número." },
          400
        );
      }
      const templateName =
        (typeof body?.test_template_name === "string" && body.test_template_name.trim()) ||
        "hello_world";
      if (!TEMPLATE_NAME_RE.test(templateName)) {
        return jsonResponse(req, { ok: false, error: "Nome de template de teste inválido." }, 400);
      }
      const lang = templateName === "hello_world" ? "en_US" : cfg?.template_language || "pt_BR";
      const payload = buildMetaTemplatePayload(
        e164,
        templateName,
        lang,
        templateName === "hello_world" ? [] : ["Teste Agil OS", "000000"]
      );

      const sendResp = await fetch(
        `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${rawAccessToken}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(payload)
        }
      );
      const sendData: any = await sendResp.json().catch(() => ({}));
      testMessageId = sendData?.messages?.[0]?.id || null;
      if (!sendResp.ok) {
        testSendError =
          sendData?.error?.message || `Erro ao enviar mensagem de teste (HTTP ${sendResp.status}).`;
      }

      await admin.from("whatsapp_message_logs").insert({
        tenant_id: tenantId,
        customer_name: "Teste de Conexão",
        recipient_phone: e164,
        event_type: "TEST",
        template_name: templateName,
        status: sendResp.ok ? "SENT" : "FAILED",
        meta_message_id: testMessageId,
        error_message: testSendError,
        triggered_by: profile.full_name || "Admin",
        created_at: nowIso,
        updated_at: nowIso
      });
    }

    return jsonResponse(req, {
      ok: !testSendError,
      verified_phone_display: verifiedPhone,
      verified_business_name: verifiedName,
      quality_rating: verifyData?.quality_rating || null,
      meta_message_id: testMessageId,
      error: testSendError,
      config: await sanitizeConfigForClient(updatedCfg || cfg, webhookUrl, tenantId, canManage)
    });
  }

  // ACTION: send_order_notification
  if (action === "send_order_notification") {
    const eventType = typeof body?.event_type === "string" ? body.event_type.trim().toUpperCase() : "";
    const forceManual = Boolean(body?.force_manual);
    const serviceOrderId =
      typeof body?.service_order_id === "string" ? body.service_order_id.trim() : "";

    const allowedPerms =
      eventType === "QUALITY_REVIEW"
        ? ["manage_company", "technical_workbench", "update_tech_status", "technical_update", "register_delivery"]
        : ["manage_company", "create_entry", "orders_create", "register_delivery", "view_pickup_reminders", "manage_pickup_reminders"];

    if (!(await hasAnyProfilePermission(admin, profile, allowedPerms))) {
      logSecurityEvent("whatsapp_forbidden_send", { userId: profile.id, tenantId, eventType });
      return jsonResponse(
        req,
        { ok: false, error: "Sem permissão para disparar notificações WhatsApp para este evento." },
        403
      );
    }

    if (!serviceOrderId || !UUID_RE.test(serviceOrderId)) {
      return jsonResponse(
        req,
        { ok: false, error: "service_order_id inválido ou ausente." },
        400
      );
    }

    const tenantSendAllowed = await enforceRateLimit(admin, `wa_tenant:${tenantId}`, 60, 60);
    const orderEventMax = forceManual && canManage ? 5 : 1;
    const orderEventWin = forceManual && canManage ? 300 : 60;
    const orderSendAllowed = await enforceRateLimit(
      admin,
      `wa_order:${tenantId}:${serviceOrderId}:${eventType}`,
      orderEventMax,
      orderEventWin
    );
    if (!tenantSendAllowed || !orderSendAllowed) {
      logSecurityEvent("whatsapp_rate_limited", {
        action: "send_order_notification",
        tenantId,
        serviceOrderId,
        eventType
      });
      return jsonResponse(
        req,
        { ok: false, error: "Limite de envios WhatsApp excedido. Aguarde antes de reenviar." },
        429
      );
    }

    const { data: orderRow } = await admin
      .from("service_orders")
      .select("id, tenant_id, customer_id, order_number")
      .eq("id", serviceOrderId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (!orderRow) {
      return jsonResponse(
        req,
        { ok: false, error: "Ordem de serviço não encontrada para esta empresa." },
        404
      );
    }

    const { data: customerRow } = await admin
      .from("customers")
      .select("id, name, phone, whatsapp_opt_in")
      .eq("id", orderRow.customer_id)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (!customerRow) {
      return jsonResponse(
        req,
        { ok: false, error: "Cliente da ordem de serviço não encontrado." },
        404
      );
    }

    if (customerRow.whatsapp_opt_in === false && !(forceManual && canManage)) {
      return jsonResponse(req, {
        ok: false,
        skipped: true,
        reason: "Cliente optou por não receber mensagens automáticas via WhatsApp."
      });
    }

    const { data: cfg } = await admin
      .from("whatsapp_tenant_configs")
      .select("*")
      .eq("tenant_id", tenantId)
      .maybeSingle();

    const decryptedSendToken = await decryptSecret(cfg?.access_token);
    if (!cfg || !cfg.enabled || !cfg.phone_number_id || !decryptedSendToken) {
      return jsonResponse(req, {
        ok: false,
        skipped: true,
        reason: "API Oficial do WhatsApp não configurada ou desativada para esta empresa."
      });
    }

    const triggerEnabledMap: Record<string, boolean> = {
      ORDER_OPENED: Boolean(cfg.trigger_on_open),
      ORDER_READY: Boolean(cfg.trigger_on_ready),
      QUALITY_REVIEW: Boolean(cfg.trigger_on_quality_review),
      ORDER_DELIVERED: Boolean(cfg.trigger_on_delivered),
      PICKUP_REMINDER: Boolean(cfg.trigger_on_pickup_reminder)
    };

    if (!forceManual && !triggerEnabledMap[eventType]) {
      return jsonResponse(req, {
        ok: false,
        skipped: true,
        reason: `Gatilho ${eventType} desativado nas configurações da empresa.`
      });
    }

    const templateNameMap: Record<string, string> = {
      ORDER_OPENED: cfg.template_order_opened || "agilos_os_aberta",
      ORDER_READY: cfg.template_order_ready || "agilos_os_pronta",
      QUALITY_REVIEW: cfg.template_quality_review || "agilos_aprovacao_qualidade",
      ORDER_DELIVERED: cfg.template_order_delivered || "agilos_os_entregue",
      PICKUP_REMINDER: cfg.template_pickup_reminder || "agilos_lembrete_retirada"
    };

    const templateName =
      (canManage && typeof body?.template_name_override === "string" && body.template_name_override.trim()) ||
      templateNameMap[eventType] ||
      "agilos_os_pronta";

    const apiVersion = String(cfg.api_version || "v21.0").trim();
    const cleanPhoneNumberId = String(cfg.phone_number_id || "").trim();
    if (!API_VERSION_RE.test(apiVersion) || !META_NUMERIC_ID_RE.test(cleanPhoneNumberId)) {
      return jsonResponse(req, { ok: false, error: "Configuração da Meta inválida." }, 400);
    }
    if (!TEMPLATE_NAME_RE.test(templateName)) {
      return jsonResponse(req, { ok: false, error: "Nome de template inválido." }, 400);
    }

    const e164 = normalizeBrazilWhatsAppE164(customerRow.phone);
    if (!e164) {
      return jsonResponse(req, {
        ok: false,
        skipped: true,
        reason: "Telefone do cliente inválido para envio via WhatsApp."
      });
    }

    const bodyParams: string[] = Array.isArray(body?.body_params)
      ? body.body_params.map((x: unknown) => String(x ?? ""))
      : [];

    const metaPayload = buildMetaTemplatePayload(
      e164,
      templateName,
      cfg.template_language || "pt_BR",
      bodyParams
    );

    const nowIso = new Date().toISOString();
    const metaResp = await fetch(
      `https://graph.facebook.com/${apiVersion}/${cleanPhoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${decryptedSendToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(metaPayload)
      }
    );

    const metaJson: any = await metaResp.json().catch(() => ({}));
    const metaMessageId = metaJson?.messages?.[0]?.id || null;
    const errMsg = !metaResp.ok
      ? metaJson?.error?.message || `Erro Meta Graph API (HTTP ${metaResp.status})`
      : null;

    await admin.from("whatsapp_message_logs").insert({
      tenant_id: tenantId,
      service_order_id: orderRow.id,
      order_number: orderRow.order_number,
      customer_name: customerRow.name,
      recipient_phone: e164,
      event_type: eventType,
      template_name: templateName,
      status: metaResp.ok ? "SENT" : "FAILED",
      meta_message_id: metaMessageId,
      error_message: errMsg,
      triggered_by: profile.full_name || "Sistema",
      created_at: nowIso,
      updated_at: nowIso
    });

    return jsonResponse(
      req,
      {
        ok: metaResp.ok,
        status: metaResp.ok ? "SENT" : "FAILED",
        meta_message_id: metaMessageId,
        error: errMsg
      },
      metaResp.ok ? 200 : 502
    );
  }

  return jsonResponse(req, { ok: false, error: `Ação desconhecida: ${action}` }, 400);
});

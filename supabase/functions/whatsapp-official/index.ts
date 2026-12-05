import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-agilos-user-id, x-agilos-session-token"
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
  });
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

function sanitizeConfigForClient(row: any, webhookUrl: string, fallbackTenantId: string) {
  const cfg = row || {};
  const token = typeof cfg.access_token === "string" ? cfg.access_token : "";
  return {
    tenant_id: cfg.tenant_id || fallbackTenantId,
    enabled: Boolean(cfg.enabled),
    phone_number_id: cfg.phone_number_id || "",
    waba_id: cfg.waba_id || "",
    has_access_token: Boolean(token.trim()),
    access_token_masked: maskToken(token),
    webhook_verify_token: cfg.webhook_verify_token || "",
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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ ok: false, error: "Supabase environment variables not configured." }, 500);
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
        .select("tenant_id")
        .eq("webhook_verify_token", token)
        .maybeSingle();

      if (matched) {
        return new Response(challenge, {
          status: 200,
          headers: { ...CORS_HEADERS, "Content-Type": "text/plain" }
        });
      }
      return new Response("Forbidden", { status: 403, headers: CORS_HEADERS });
    }

    return jsonResponse({ ok: true, service: "agilos-whatsapp-official", webhook_url: webhookUrl });
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed." }, 405);
  }

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON payload." }, 400);
  }

  // 2. Meta Cloud API Webhook Status Callback (no AgilOS headers)
  if (body?.object === "whatsapp_business_account" && Array.isArray(body?.entry)) {
    const nowIso = new Date().toISOString();
    for (const entry of body.entry) {
      for (const change of entry?.changes || []) {
        const statuses = change?.value?.statuses;
        if (!Array.isArray(statuses)) continue;
        for (const st of statuses) {
          const metaId = st?.id;
          if (!metaId) continue;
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
            .eq("meta_message_id", metaId);
        }
      }
    }
    return jsonResponse({ received: true });
  }

  // 3. Authenticated AgilOS Client Action
  const userId = (req.headers.get("x-agilos-user-id") || "").trim();
  const sessionToken = (req.headers.get("x-agilos-session-token") || "").trim();
  const tenantId = typeof body?.tenant_id === "string" ? body.tenant_id.trim() : "";

  if (!userId || !sessionToken || !tenantId) {
    return jsonResponse({ ok: false, error: "Sessão ou empresa não informada." }, 401);
  }

  const { data: profile, error: profErr } = await admin
    .from("profiles")
    .select("id, tenant_id, role, full_name, is_active, active_session_token, custom_permissions")
    .eq("id", userId)
    .maybeSingle();

  if (profErr || !profile || profile.is_active === false) {
    return jsonResponse({ ok: false, error: "Usuário inválido ou inativo." }, 401);
  }

  if (!profile.active_session_token || profile.active_session_token !== sessionToken) {
    return jsonResponse({ ok: false, error: "Sessão expirada ou conectada em outro dispositivo." }, 401);
  }

  if (profile.role !== "SUPER_ADMIN" && profile.tenant_id !== tenantId) {
    return jsonResponse({ ok: false, error: "Acesso negado para esta empresa." }, 403);
  }

  const action = typeof body?.action === "string" ? body.action.trim() : "";

  // ACTION: get_config
  if (action === "get_config") {
    let { data: cfg } = await admin
      .from("whatsapp_tenant_configs")
      .select("*")
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (!cfg) {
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

    const orderId = typeof body?.service_order_id === "string" ? body.service_order_id.trim() : "";
    let logsQuery = admin
      .from("whatsapp_message_logs")
      .select("*")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(orderId ? 20 : 30);

    if (orderId) {
      logsQuery = logsQuery.eq("service_order_id", orderId);
    }

    const { data: logs } = await logsQuery;
    return jsonResponse({
      ok: true,
      config: sanitizeConfigForClient(cfg, webhookUrl, tenantId),
      logs: logs || []
    });
  }

  // ACTION: save_config
  if (action === "save_config") {
    const canManage =
      profile.role === "SUPER_ADMIN" ||
      profile.role === "ADMINISTRADOR" ||
      Boolean(profile.custom_permissions?.manage_company);

    if (!canManage) {
      return jsonResponse({ ok: false, error: "Apenas administradores podem configurar a API do WhatsApp." }, 403);
    }

    const { data: existing } = await admin
      .from("whatsapp_tenant_configs")
      .select("*")
      .eq("tenant_id", tenantId)
      .maybeSingle();

    const incomingToken = typeof body?.access_token === "string" ? body.access_token.trim() : "";
    const clearToken = Boolean(body?.clear_access_token);
    const nextToken = clearToken ? "" : incomingToken || existing?.access_token || "";

    const upsertRow = {
      tenant_id: tenantId,
      enabled: body?.enabled !== undefined ? Boolean(body.enabled) : Boolean(existing?.enabled),
      phone_number_id:
        body?.phone_number_id !== undefined
          ? String(body.phone_number_id || "").trim()
          : existing?.phone_number_id || "",
      waba_id:
        body?.waba_id !== undefined ? String(body.waba_id || "").trim() : existing?.waba_id || "",
      access_token: nextToken,
      webhook_verify_token: existing?.webhook_verify_token || randomHexToken(),
      api_version:
        body?.api_version !== undefined
          ? String(body.api_version || "v21.0").trim() || "v21.0"
          : existing?.api_version || "v21.0",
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
      template_order_opened:
        body?.template_order_opened !== undefined
          ? String(body.template_order_opened || "agilos_os_aberta").trim()
          : existing?.template_order_opened || "agilos_os_aberta",
      template_order_ready:
        body?.template_order_ready !== undefined
          ? String(body.template_order_ready || "agilos_os_pronta").trim()
          : existing?.template_order_ready || "agilos_os_pronta",
      template_quality_review:
        body?.template_quality_review !== undefined
          ? String(body.template_quality_review || "agilos_aprovacao_qualidade").trim()
          : existing?.template_quality_review || "agilos_aprovacao_qualidade",
      template_order_delivered:
        body?.template_order_delivered !== undefined
          ? String(body.template_order_delivered || "agilos_os_entregue").trim()
          : existing?.template_order_delivered || "agilos_os_entregue",
      template_pickup_reminder:
        body?.template_pickup_reminder !== undefined
          ? String(body.template_pickup_reminder || "agilos_lembrete_retirada").trim()
          : existing?.template_pickup_reminder || "agilos_lembrete_retirada",
      template_language:
        body?.template_language !== undefined
          ? String(body.template_language || "pt_BR").trim()
          : existing?.template_language || "pt_BR",
      updated_at: new Date().toISOString()
    };

    const { data: saved, error: saveErr } = await admin
      .from("whatsapp_tenant_configs")
      .upsert(upsertRow, { onConflict: "tenant_id" })
      .select("*")
      .single();

    if (saveErr) {
      return jsonResponse({ ok: false, error: saveErr.message || "Falha ao salvar configurações." }, 500);
    }

    return jsonResponse({
      ok: true,
      config: sanitizeConfigForClient(saved, webhookUrl, tenantId)
    });
  }

  // ACTION: test_connection
  if (action === "test_connection") {
    const canManage =
      profile.role === "SUPER_ADMIN" ||
      profile.role === "ADMINISTRADOR" ||
      Boolean(profile.custom_permissions?.manage_company);

    if (!canManage) {
      return jsonResponse({ ok: false, error: "Apenas administradores podem testar a conexão." }, 403);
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
    const accessToken =
      (typeof body?.access_token === "string" && body.access_token.trim()) ||
      cfg?.access_token ||
      "";
    const apiVersion =
      (typeof body?.api_version === "string" && body.api_version.trim()) ||
      cfg?.api_version ||
      "v21.0";

    if (!phoneNumberId || !accessToken) {
      return jsonResponse(
        { ok: false, error: "Informe o Phone Number ID e o Access Token da Meta para testar." },
        400
      );
    }

    const verifyResp = await fetch(
      `https://graph.facebook.com/${apiVersion}/${phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`
        }
      }
    );
    const verifyData: any = await verifyResp.json().catch(() => ({}));

    if (!verifyResp.ok) {
      const msg =
        verifyData?.error?.message ||
        `Falha ao validar credenciais na Meta (HTTP ${verifyResp.status}).`;
      return jsonResponse({ ok: false, error: msg }, 400);
    }

    const nowIso = new Date().toISOString();
    const verifiedPhone = verifyData?.display_phone_number || null;
    const verifiedName = verifyData?.verified_name || null;

    const { data: updatedCfg } = await admin
      .from("whatsapp_tenant_configs")
      .upsert(
        {
          tenant_id: tenantId,
          phone_number_id: phoneNumberId,
          access_token: accessToken,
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

    // Optional test message dispatch
    const testPhoneRaw =
      typeof body?.test_recipient_phone === "string" ? body.test_recipient_phone.trim() : "";
    let testMessageId: string | null = null;
    let testSendError: string | null = null;

    if (testPhoneRaw) {
      const e164 = normalizeBrazilWhatsAppE164(testPhoneRaw);
      if (!e164) {
        return jsonResponse(
          { ok: false, error: "Número de destino para teste inválido. Informe DDD + número." },
          400
        );
      }
      const templateName =
        (typeof body?.test_template_name === "string" && body.test_template_name.trim()) ||
        "hello_world";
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
            Authorization: `Bearer ${accessToken}`,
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

    return jsonResponse({
      ok: !testSendError,
      verified_phone_display: verifiedPhone,
      verified_business_name: verifiedName,
      quality_rating: verifyData?.quality_rating || null,
      meta_message_id: testMessageId,
      error: testSendError,
      config: sanitizeConfigForClient(updatedCfg || cfg, webhookUrl, tenantId)
    });
  }

  // ACTION: send_order_notification
  if (action === "send_order_notification") {
    const eventType = typeof body?.event_type === "string" ? body.event_type.trim().toUpperCase() : "";
    const forceManual = Boolean(body?.force_manual);

    const { data: cfg } = await admin
      .from("whatsapp_tenant_configs")
      .select("*")
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (!cfg || !cfg.enabled || !cfg.phone_number_id || !cfg.access_token) {
      return jsonResponse({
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
      return jsonResponse({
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
      (typeof body?.template_name_override === "string" && body.template_name_override.trim()) ||
      templateNameMap[eventType] ||
      "agilos_os_pronta";

    const e164 = normalizeBrazilWhatsAppE164(body?.recipient_phone);
    if (!e164) {
      return jsonResponse({
        ok: false,
        skipped: true,
        reason: "Telefone do cliente inválido para envio via WhatsApp."
      });
    }

    const bodyParams: string[] = Array.isArray(body?.body_params)
      ? body.body_params.map((x: unknown) => String(x ?? ""))
      : [];

    const apiVersion = cfg.api_version || "v21.0";
    const metaPayload = buildMetaTemplatePayload(
      e164,
      templateName,
      cfg.template_language || "pt_BR",
      bodyParams
    );

    const nowIso = new Date().toISOString();
    const metaResp = await fetch(
      `https://graph.facebook.com/${apiVersion}/${cfg.phone_number_id}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.access_token}`,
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
      service_order_id: body?.service_order_id || null,
      order_number: body?.order_number || null,
      customer_name: body?.customer_name || null,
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
      {
        ok: metaResp.ok,
        status: metaResp.ok ? "SENT" : "FAILED",
        meta_message_id: metaMessageId,
        error: errMsg
      },
      metaResp.ok ? 200 : 502
    );
  }

  return jsonResponse({ ok: false, error: `Ação desconhecida: ${action}` }, 400);
});

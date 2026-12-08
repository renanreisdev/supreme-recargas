const DEFAULT_SUPABASE_ORIGIN = "https://dmtdzdwrwjyjircccyfw.supabase.co";

function resolveSupabaseOrigins(env) {
  let supabaseOrigin = DEFAULT_SUPABASE_ORIGIN;
  const candidate = typeof env?.SUPABASE_ORIGIN === "string" ? env.SUPABASE_ORIGIN.trim() : "";
  if (candidate) {
    try {
      supabaseOrigin = new URL(candidate).origin;
    } catch {
      supabaseOrigin = DEFAULT_SUPABASE_ORIGIN;
    }
  }
  const supabaseWsOrigin = supabaseOrigin.replace(/^https:/i, "wss:").replace(/^http:/i, "ws:");
  return { supabaseOrigin, supabaseWsOrigin };
}

function buildSecurityHeaders(env) {
  const { supabaseOrigin, supabaseWsOrigin } = resolveSupabaseOrigins(env);
  return {
    "Content-Security-Policy":
      `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ${supabaseOrigin} ${supabaseWsOrigin} http://localhost:* https://localhost:* http://127.0.0.1:* https://127.0.0.1:* ws://localhost:* ws://127.0.0.1:* http://*:4321 https://*:4322 wss://*:4322; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`,
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
}

function buildPublicTrackingHeaders(env) {
  const { supabaseOrigin } = resolveSupabaseOrigins(env);
  return {
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ${supabaseOrigin}; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests`,
  };
}

const PUBLIC_TRACKING_HEADERS = buildPublicTrackingHeaders();

function withSecurityHeaders(response, extraHeaders = {}, env = undefined) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(buildSecurityHeaders(env))) {
    headers.set(k, v);
  }
  for (const [k, v] of Object.entries(extraHeaders)) {
    headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/downloads/AgilOS-Hub-Setup.exe") {
      return Response.redirect(
        "https://github.com/renanreisdev/supreme-recargas/releases/latest/download/AgilOS-Hub-Setup.exe",
        302
      );
    }

    if (url.pathname === "/downloads/AgilOS-Hub.exe") {
      return Response.redirect(
        "https://github.com/renanreisdev/supreme-recargas/releases/latest/download/AgilOS-Hub.exe",
        302
      );
    }

    const isPublicTrackingRoute = url.pathname === "/acompanhar" || url.pathname.startsWith("/acompanhar/");
    const extraHeaders = isPublicTrackingRoute
      ? (env?.SUPABASE_ORIGIN ? buildPublicTrackingHeaders(env) : PUBLIC_TRACKING_HEADERS)
      : {};
    const match = url.pathname.match(/^\/acompanhar\/([^/]+)(\/.*)?$/);

    if (match) {
      const segment = match[1];
      const rest = match[2] || "";
      if (segment !== "placeholder" && !segment.includes(".")) {
        const rewrittenUrl = new URL(`/acompanhar/placeholder${rest}${url.search}`, request.url);
        const res = await env.ASSETS.fetch(new Request(rewrittenUrl, request));
        return withSecurityHeaders(res, extraHeaders, env);
      }
      if (segment.endsWith(".txt") && segment !== "placeholder.txt") {
        const rewrittenUrl = new URL(`/acompanhar/placeholder.txt${url.search}`, request.url);
        const res = await env.ASSETS.fetch(new Request(rewrittenUrl, request));
        return withSecurityHeaders(res, extraHeaders, env);
      }
    }

    const res = await env.ASSETS.fetch(request);
    return withSecurityHeaders(res, extraHeaders, env);
  },
};

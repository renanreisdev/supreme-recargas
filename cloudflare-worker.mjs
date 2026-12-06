const SUPABASE_ORIGIN = "https://dmtdzdwrwjyjircccyfw.supabase.co";
const SUPABASE_WS_ORIGIN = "wss://dmtdzdwrwjyjircccyfw.supabase.co";

const SECURITY_HEADERS = {
  "Content-Security-Policy":
    `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ${SUPABASE_ORIGIN} ${SUPABASE_WS_ORIGIN} http://localhost:* https://localhost:* http://127.0.0.1:* https://127.0.0.1:* ws://localhost:* ws://127.0.0.1:* http://*:4321 https://*:4322 wss://*:4322; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`,
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

const PUBLIC_TRACKING_HEADERS = {
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ${SUPABASE_ORIGIN}; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`,
};

function withSecurityHeaders(response, extraHeaders = {}) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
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
    const extraHeaders = isPublicTrackingRoute ? PUBLIC_TRACKING_HEADERS : {};
    const match = url.pathname.match(/^\/acompanhar\/([^/]+)(\/.*)?$/);

    if (match) {
      const segment = match[1];
      const rest = match[2] || "";
      if (segment !== "placeholder" && !segment.includes(".")) {
        const rewrittenUrl = new URL(`/acompanhar/placeholder${rest}${url.search}`, request.url);
        const res = await env.ASSETS.fetch(new Request(rewrittenUrl, request));
        return withSecurityHeaders(res, extraHeaders);
      }
      if (segment.endsWith(".txt") && segment !== "placeholder.txt") {
        const rewrittenUrl = new URL(`/acompanhar/placeholder.txt${url.search}`, request.url);
        const res = await env.ASSETS.fetch(new Request(rewrittenUrl, request));
        return withSecurityHeaders(res, extraHeaders);
      }
    }

    const res = await env.ASSETS.fetch(request);
    return withSecurityHeaders(res, extraHeaders);
  },
};

import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

let supabaseHost = "dmtdzdwrwjyjircccyfw.supabase.co";
try {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    supabaseHost = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host;
  } else if (!isDev) {
    console.warn("[next.config] NEXT_PUBLIC_SUPABASE_URL não definida; usando host padrão no CSP.");
  }
} catch {
  // Keep default pinned project host
}

// Content-Security-Policy. 'unsafe-inline' on scripts is required by the inline
// theme bootstrap script in app/layout.tsx and Next's inline runtime; move to
// nonces (proxy) once the auth layer runs server-side.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' https://${supabaseHost} wss://${supabaseHost} http://localhost:* https://localhost:* http://127.0.0.1:* https://127.0.0.1:* ws://localhost:* ws://127.0.0.1:* http://*:4321 https://*:4322 wss://*:4322`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const isCloudflareBuild = process.env.CLOUDFLARE_BUILD === "1";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  ...(isCloudflareBuild ? { output: "export" as const } : {}),
  experimental: {
    agentUpgrade: "security",
  },
  ...(!isCloudflareBuild
    ? {
        async headers() {
          return [{ source: "/:path*", headers: securityHeaders }];
        },
      }
    : {}),
};

export default nextConfig;

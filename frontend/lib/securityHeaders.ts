// Cabeceras de seguridad HTTP para todas las rutas (las aplica next.config.ts).
// La CSP lista solo los orígenes que usa el navegador: Supabase (REST y realtime)
// y Google Identity en el login, más el beacon inyectado por Cloudflare.
// Next inyecta scripts inline sin nonce, por eso script-src mantiene 'unsafe-inline'.

type Header = { key: string; value: string };

const GOOGLE_ACCOUNTS = "https://accounts.google.com";
const CLOUDFLARE_BEACON = "https://static.cloudflareinsights.com/beacon.min.js";

function supabaseOrigins(supabaseUrl?: string): string[] {
  if (!supabaseUrl) return ["https://*.supabase.co", "wss://*.supabase.co"];
  const { host } = new URL(supabaseUrl);
  return [`https://${host}`, `wss://${host}`];
}

export function buildContentSecurityPolicy(supabaseUrl?: string, isDev = false): string {
  const scriptSrc = ["'self'", "'unsafe-inline'", GOOGLE_ACCOUNTS, CLOUDFLARE_BEACON, `${CLOUDFLARE_BEACON}/`];
  if (isDev) scriptSrc.push("'unsafe-eval'");
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": scriptSrc,
    "style-src": ["'self'", "'unsafe-inline'", GOOGLE_ACCOUNTS],
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", ...supabaseOrigins(supabaseUrl), GOOGLE_ACCOUNTS],
    "frame-src": [GOOGLE_ACCOUNTS],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

export function buildSecurityHeaders(supabaseUrl?: string, isDev = false): Header[] {
  return [
    { key: "Content-Security-Policy", value: buildContentSecurityPolicy(supabaseUrl, isDev) },
    { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ];
}

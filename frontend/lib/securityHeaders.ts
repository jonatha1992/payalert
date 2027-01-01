// Cabeceras de seguridad HTTP para todas las rutas (las aplica next.config.ts).
// Next inyecta scripts inline sin nonce, por eso script-src mantiene 'unsafe-inline'.

type Header = { key: string; value: string };

const CLOUDFLARE_BEACON = "https://static.cloudflareinsights.com/beacon.min.js";

export function buildContentSecurityPolicy(isDev = false): string {
  const scriptSrc = ["'self'", "'unsafe-inline'", CLOUDFLARE_BEACON, `${CLOUDFLARE_BEACON}/`];
  if (isDev) scriptSrc.push("'unsafe-eval'");
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": scriptSrc,
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'"],
    "frame-src": ["'none'"],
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

export function buildSecurityHeaders(isDev = false): Header[] {
  return [
    { key: "Content-Security-Policy", value: buildContentSecurityPolicy(isDev) },
    { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ];
}

import type { NextConfig } from "next";
import { execFileSync } from "node:child_process";
import nextPwa from "next-pwa";
import defaultRuntimeCaching from "next-pwa/cache.js";
import { buildSecurityHeaders } from "./lib/securityHeaders";
import pkg from "./package.json";

const appVersion = process.env.NEXT_PUBLIC_APP_VERSION || process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || (() => {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim() || "dev";
  } catch {
    return "dev";
  }
})();
const buildTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
}).format(new Date()).replace(",", "");

export function isSessionRequest({ url, sameOrigin }: { url: URL; sameOrigin: boolean }) {
  return sameOrigin && /^\/(?:api|login|admin|dashboard)(?:\/|$)/.test(url.pathname);
}

const withPWA = nextPwa({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  runtimeCaching: [
    { urlPattern: /\/version\.json$/, handler: "NetworkOnly" },
    { urlPattern: isSessionRequest, handler: "NetworkOnly" },
    ...defaultRuntimeCaching,
  ],
});

const nextConfig: NextConfig = {
  ...(process.env.DOCKER_BUILD === "1" ? { output: "standalone" as const } : {}),
  env: {
    NEXT_PUBLIC_APP_SEMVER: pkg.version,
    NEXT_PUBLIC_APP_VERSION: appVersion,
    NEXT_PUBLIC_BUILD_TIME: buildTime,
  },
  /* config options here */
  // reactCompiler: true, // Commenting out if not needed or causing issues, enabled by default in recent versions or via flag
  // Cabeceras de seguridad (CSP, HSTS, XFO, nosniff, Referrer) en todas las rutas.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: buildSecurityHeaders(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NODE_ENV === "development"),
      },
    ];
  },
  // 301 del dominio de Vercel al propio. /api queda afuera hasta migrar Mercado Pago (webhook y OAuth).
  async redirects() {
    return [
      {
        source: "/:path((?!api/).*)",
        has: [{ type: "host" as const, value: "payalert-kappa.vercel.app" }],
        destination: "https://payalert.tecnofusion.dev/:path",
        permanent: true,
      },
    ];
  },
};

export default withPWA(nextConfig);

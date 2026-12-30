import type { NextConfig } from "next";
import path from "path";
import { SALON_PHOTO_HOSTS } from "./lib/salon-photo-hosts";

// The browser talks to the web service only. API requests are reverse-proxied by Next.js to the
// backend so the httpOnly refresh cookie is first-party to the web origin and browser CORS never
// depends on the backend allowing localhost or Railway's generated domain directly.
//
// BACKEND_INTERNAL_URL is the preferred server-only target (Railway/private networking). For
// existing local worktrees that still set an absolute NEXT_PUBLIC_API_BASE_URL such as
// http://localhost:3000/api/v1 or a remote preview backend, preserve that value only as the
// SERVER-SIDE proxy target. The browser itself is forced to /api/v1 below, so the backend origin
// is never exposed as a cross-origin fetch target.
const configuredPublicApi = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
const legacyBackendOrigin =
  configuredPublicApi && /^https?:\/\//i.test(configuredPublicApi)
    ? configuredPublicApi.replace(/\/api\/v1\/?$/i, "").replace(/\/+$/, "")
    : undefined;
const backendOrigin =
  process.env.BACKEND_INTERNAL_URL?.trim() || legacyBackendOrigin || "http://localhost:3000";

// Baseline security headers for every page (M1). Deliberately conservative so nothing that loads
// today stops working: the CSP only fixes who may frame the site, plugins and <base>, not which
// scripts/images may load (a full script CSP needs a nonce rollout first). HSTS omits
// includeSubDomains because not every fastque.com subdomain is HTTPS-ready.
const SECURITY_HEADERS = [
  { key: "Strict-Transport-Security", value: "max-age=15552000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'" },
];

const nextConfig: NextConfig = {
  // No "X-Powered-By: Next.js" banner (M1).
  poweredByHeader: false,
  // server.cjs compresses with zstd -> br -> gzip; Next must not gzip on top of it.
  compress: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // Browser code must always use the same-origin proxy. This also covers older client modules
  // that still read NEXT_PUBLIC_API_BASE_URL directly instead of going through lib/api.ts.
  env: {
    NEXT_PUBLIC_API_BASE_URL: "/api/v1",
  },
  // Monorepo: prevents Next.js from mis-inferring the workspace root when multiple
  // package-lock.json files exist in the tree (root + legacy-prototype/).
  outputFileTracingRoot: path.join(__dirname, "../../"),
  experimental: {
    // Next.js upgrade assistant: offer security-only upgrades for this app.
    agentUpgrade: "security",
    // proxy.ts runs on /api too, and Next truncates proxied bodies above 10 MB by default. CRM
    // recordings (40 MB) and CEO videos (50 MB) are larger; the API enforces each real limit.
    proxyClientMaxBodySize: "60mb",
  },
  images: {
    // BarberCue's own editorial asset library (apps/web/public/editorial/**) is hand-authored,
    // script-free SVG — next/image otherwise refuses to optimize any SVG at all (XSS protection,
    // since an SVG can embed <script>). The CSP below is the same mitigation Next's own docs
    // recommend when opting in: it strips any script capability from the optimizer's SVG response
    // regardless of source, so this stays safe even if a future editorial asset were mistakenly
    // less careful than these are.
    dangerouslyAllowSVG: true,
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
    // Perf (3 Dec 2026): salon photos on FastQue's own photo storage are resized per device and
    // served as AVIF/WebP (a 20-card list was ~7.3 MB of full-size JPEGs). Photos are immutable
    // (new upload = new file name), so optimized copies can be cached for a long time.
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 2678400,
    remotePatterns: SALON_PHOTO_HOSTS.map((hostname) => ({ protocol: "https" as const, hostname, pathname: "/**" })),
  },
  async rewrites() {
    const backend = backendOrigin.replace(/\/+$/, "");
    return [
      // ChatGPT connector: OAuth discovery must live at the site root (docs/chatgpt-connector/).
      {
        source: "/.well-known/oauth-authorization-server",
        destination: `${backend}/api/v1/chatgpt/metadata/authorization-server`,
      },
      {
        source: "/.well-known/oauth-protected-resource/:path*",
        destination: `${backend}/api/v1/chatgpt/metadata/protected-resource`,
      },
      {
        source: "/api/v1/:path*",
        destination: `${backend}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;

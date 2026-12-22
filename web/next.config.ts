import type { NextConfig } from "next";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// .env at the repo root is the one settings file for the whole project. Next
// only reads web/.env*, so load the root file too (values already set in the
// environment win). Docker builds don't have it and use build args instead.
try {
  process.loadEnvFile(join(__dirname, "..", ".env"));
} catch {
  // no root .env (Docker build, CI): nothing to load
}

// Read the canonical VERSION file from the repo root and expose it to the app
// at build time so the UI never drifts from the published version.
function readVersion(): string {
  // Docker builds pass APP_VERSION (the build context can't see ../VERSION).
  if (process.env.APP_VERSION && process.env.APP_VERSION !== "dev") return process.env.APP_VERSION;
  try {
    return readFileSync(join(__dirname, "..", "VERSION"), "utf8").trim();
  } catch {
    return "dev";
  }
}

const APP_VERSION = readVersion();

const isDev = process.env.NODE_ENV !== "production";

// The proxy's public address: the UI calls it with the session cookie.
const PROXY_ORIGIN = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_PROXY_URL ?? "http://localhost:3200").origin;
  } catch {
    return "";
  }
})();

/**
 * Content Security Policy for the app. Next's own inline bootstrap scripts need
 * 'unsafe-inline' (a nonce would force every page to render per request);
 * everything else is limited to this origin and the proxy.
 */
const appCsp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://avatars.githubusercontent.com",
  "font-src 'self' data:",
  `connect-src 'self' ${PROXY_ORIGIN}${isDev ? " ws: http://localhost:* http://127.0.0.1:*" : ""}`,
  "worker-src 'self' blob:",
  "frame-src 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

/** /swagger.html loads Swagger UI (one pinned version) from unpkg. */
const SWAGGER_CDN = "https://unpkg.com/swagger-ui-dist@5.17.14/";
const swaggerCsp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${SWAGGER_CDN}`,
  `style-src 'self' 'unsafe-inline' ${SWAGGER_CDN}`,
  "img-src 'self' data:",
  `connect-src 'self' ${PROXY_ORIGIN}`,
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path((?!swagger\\.html$).*)", headers: [...securityHeaders, { key: "Content-Security-Policy", value: appCsp }] },
      { source: "/swagger.html", headers: [...securityHeaders, { key: "Content-Security-Policy", value: swaggerCsp }] },
      // The service worker must never be served stale from a CDN or browser
      // cache, or a fix to it takes hours to reach installed apps.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
    ];
  },
  env: {
    NEXT_PUBLIC_APP_VERSION: APP_VERSION,
  },
  // Hosts other than localhost that may load the dev server, e.g. this
  // machine's LAN address so a phone on Wi-Fi can open it. Set
  // DEV_ALLOWED_ORIGINS in .env; without it, dev assets are blocked for those
  // hosts and the app never hydrates.
  allowedDevOrigins: [
    ...(process.env.DEV_ALLOWED_ORIGINS ?? "").split(",").map((h) => h.trim()).filter(Boolean),
    "*.local",
  ],
  // `pwa-safezone` ships ESM modules that originally carried a
  // "use client" banner. tsup strips it during bundling, so we restore
  // the client-component boundary via web/components/safe-area-providers.tsx.
  // The package still needs Next to transpile it (it imports React JSX
  // runtime) — that's what transpilePackages enables.
  transpilePackages: ["pwa-safezone"],
  webpack(config) {
    if (config.optimization?.splitChunks) {
      config.optimization.splitChunks.automaticNameDelimiter = "-";
    }

    // pdf.js worker — emit as a static asset so the browser can load it via URL
    config.module.rules.push({
      test: /pdf\.worker(\.min)?\.mjs$/,
      type: "asset/resource",
      generator: {
        filename: "static/worker/[hash][ext][query]",
      },
    });

    return config;
  },
};

export default nextConfig;

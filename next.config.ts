import type { NextConfig } from "next";

// Browser-side protections. The policy lists every address the app may talk to: add new ones here, or the browser blocks them.
// Scripts: our own files, the inline theme and Next.js start-up scripts, the receipt scanner's engine (wasm) and Cloudflare's optional bot check.
const supabase = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://mugpacekqzfqrlgizufl.supabase.co").origin;
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://challenges.cloudflare.com${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabase}`,
  "font-src 'self'",
  // the three hosts after Supabase are the exchange-rate lookups (lib/format.ts)
  `connect-src 'self' ${supabase} ${supabase.replace(/^http/, "ws")} https://cdn.jsdelivr.net https://*.currency-api.pages.dev https://api.frankfurter.dev`,
  "worker-src 'self' blob:",
  "frame-src https://challenges.cloudflare.com",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  async headers() { return [{ source: "/:path*", headers: securityHeaders }]; },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

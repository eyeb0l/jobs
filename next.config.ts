import type { NextConfig } from "next";

// Extra hosts allowed to invoke Server Actions (e.g. the Tailscale Serve hostname).
const allowedOrigins = (process.env.JOBS_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const config: NextConfig = {
  // Production builds go to a separate directory so local builds/tests never touch the running service.
  distDir: process.env.JOBS_DIST_DIR || ".next",
  poweredByHeader: false,
  devIndicators: false,
  agentRules: false,
  serverExternalPackages: ["playwright-core", "unpdf", "mammoth"],
  experimental: {
    agentUpgrade: "security",
    // Reusing a development cache across isolated Playwright servers can loop Fast Refresh.
    turbopackFileSystemCacheForDev: process.env.JOBS_DEV_CACHE !== "off",
    serverActions: { bodySizeLimit: "12mb", allowedOrigins },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default config;

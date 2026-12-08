import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The development badge sits over controls in the bottom corner.
  devIndicators: false,
  // Cache Components is off on purpose: every page behind sign in and every
  // live session route is per request, and the Supabase auth client reads the
  // clock in the background, which prerender validation rejects
  // (docs/DECISIONS.md, Phase 2).
  // The shared package ships TypeScript source, so Next.js compiles it.
  transpilePackages: ["@lectern/shared"],
  // Headers for every response. No page here needs to be framed by another
  // site, and none uses the camera, microphone or location.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains",
          },
        ],
      },
    ];
  },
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

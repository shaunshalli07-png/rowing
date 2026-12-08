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

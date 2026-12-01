import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The indexer script is read at runtime and shipped into a Vercel Sandbox.
  outputFileTracingIncludes: {
    "/api/**": ["./worker/**"],
  },
  images: { unoptimized: true },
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

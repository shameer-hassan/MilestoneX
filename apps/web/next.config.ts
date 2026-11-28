import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The E2E harness builds into its own directory so a concurrent `next build`/`next dev` cannot clobber it.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  partialPrefetching: true,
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

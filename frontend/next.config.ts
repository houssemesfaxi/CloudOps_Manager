import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Docker: "next build" also writes a small server (.next/standalone) with
  // only the files it needs, so the image does not ship all of node_modules.
  output: "standalone",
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

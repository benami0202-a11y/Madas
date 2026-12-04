import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen is per-user and permission-dependent, so pages render dynamically.
  serverExternalPackages: ["pdfkit", "exceljs"],
  experimental: {
    serverActions: { bodySizeLimit: "20mb" },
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

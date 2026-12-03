import type { NextConfig } from "next";

// Optional: serve the simulated bank (apps/pix-sim) under this origin, so the installed app
// opens it without a browser bar. Set at build time, together with PIX_PUBLIC_URL on the API.
const simulatedBankUrl = process.env.SIMULATED_BANK_URL;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Workspace packages ship TypeScript sources.
  transpilePackages: ["@cota/market", "@cota/intent-text", "@cota/shared-types"],
  async rewrites() {
    return simulatedBankUrl
      ? [{ source: "/banco/:path*", destination: `${simulatedBankUrl}/banco/:path*` }]
      : [];
  },
};

export default nextConfig;

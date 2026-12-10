import type { NextConfig } from "next";

export default {
  agentRules: false,
  experimental: { agentUpgrade: false },
  transpilePackages: [
    "@pluck/ui",
    "@pluck/icons",
    "@pluck/shared",
    "@pluck/tokens",
  ],
} satisfies NextConfig;

import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./qa",
  testMatch: "**/*.spec.ts",
  workers: 1,
  timeout: 30000,
  use: { channel: process.platform === "win32" ? "msedge" : "chromium" },
  webServer: [
    {
      command:
        "pnpm --filter @pluck/web exec next start --hostname 127.0.0.1 --port 3010",
      url: "http://127.0.0.1:3010",
      timeout: 60000,
    },
    {
      command:
        "pnpm --filter @pluck/ui exec vite preview --outDir storybook-static --host 127.0.0.1 --port 6010",
      url: "http://127.0.0.1:6010",
      timeout: 60000,
    },
    {
      command:
        "pnpm --filter @pluck/figma-plugin exec vite preview --host 127.0.0.1 --port 5184",
      url: "http://127.0.0.1:5184",
      timeout: 60000,
    },
  ],
});

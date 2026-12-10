import { defineConfig } from "electron-vite";

export default defineConfig(({ command }) => ({
  main: { build: { externalizeDeps: { exclude: ["@pluck/shared"] } } },
  preload: { build: { externalizeDeps: false } },
  renderer: {
    esbuild: { jsx: "automatic" },
    plugins: [
      {
        name: "renderer-content-security-policy",
        transformIndexHtml() {
          const development = command === "serve";
          return [
            {
              tag: "meta",
              attrs: {
                "http-equiv": "Content-Security-Policy",
                content: [
                  "default-src 'none'",
                  "script-src 'self'",
                  development
                    ? "style-src 'self' 'unsafe-inline'"
                    : "style-src 'self'",
                  "font-src 'self' data:",
                  "img-src 'self' data:",
                  development
                    ? "connect-src 'self' ws://localhost:* ws://127.0.0.1:*"
                    : "connect-src 'none'",
                  "base-uri 'none'",
                  "form-action 'none'",
                ].join("; "),
              },
              injectTo: "head-prepend",
            },
          ];
        },
      },
    ],
  },
}));

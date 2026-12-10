import { writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { APP_NAME } from "../../packages/shared/src/brand.ts";
import { SYNC_ORIGIN } from "../../packages/shared/src/library.ts";

await build({
  entryPoints: ["src/code.ts"],
  outfile: "dist/code.js",
  bundle: true,
  platform: "neutral",
  format: "iife",
  target: "es2022",
  minify: true,
  mainFields: ["module", "main"],
});

const manifest = {
  name: APP_NAME,
  id: "1706642073825024911",
  api: "1.0.0",
  editorType: ["figma"],
  documentAccess: "dynamic-page",
  main: "code.js",
  ui: "index.html",
  permissions: ["currentuser", "teamlibrary"],
  networkAccess: { allowedDomains: ["none"], devAllowedDomains: [SYNC_ORIGIN] },
};

await writeFile("dist/manifest.json", JSON.stringify(manifest, null, 2) + "\n");

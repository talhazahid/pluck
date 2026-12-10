# Pluck

Pluck is a local library for selected assets, styles, and variables from Figma Design files.

## Folder Structure

- `macos-app/` — Standalone macOS desktop app (exact clone of the Windows app with macOS menu bar & launcher).
- `windows-app/` — Original Windows desktop app and monorepo source (`Launch Pluck.cmd`, `apps/`, `packages/`, `Docs/`).
- `figma-plugin/` — Ready-to-import Figma plugin (`dist/manifest.json`, `dist/code.js`, `dist/index.html` plus source).

## Launch on macOS

Double-click `macos-app/Launch Pluck.command`, or run from terminal:

```sh
cd macos-app
npm start
```

## Import Figma Plugin

1. Open a Figma Design file in Figma Desktop.
2. Go to **Plugins → Development → Import plugin from manifest...**
3. Select `figma-plugin/dist/manifest.json`.
4. Open Pluck on macOS, click **Connect Figma → Generate code**, and enter the code in the Figma plugin.

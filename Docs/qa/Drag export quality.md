# Drag export quality QA

Date: 2026-12-04

- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm qa` passed; 8 Playwright checks passed.
- A simulated Figma plugin and Windows Electron test verified exact cached JPEG and WebP image bytes, PNG render bytes, SVG export bytes, and matching filename extensions via a mocked native drag call. The existing QA captures light and dark UI screenshots.
- Existing snapshots must be re-synced using the rebuilt plugin to include export data. Source raster bytes preserve the Figma image resource, which can differ from a cropped, transformed, or edited canvas layer. Other Figma layers export as PNG at 1x, or SVG when vector-like or configured for SVG. Imported SVG original bytes and unsupported source formats cannot always be recovered from Figma.
- Limits: a single export is limited to 6,000,000 bytes and exports in a snapshot to 8,000,000 base64 characters. Larger or unavailable exports report an error instead of silently using a small thumbnail.
- Native drops to Explorer, Word, and PowerPoint and a live Figma file were not manually exercised; the Windows drag call was mocked by QA.

TODO / review note: Move full-size exports into a separately bounded on-demand file cache, add progressive prefetch and support large files without embedding image bytes in sync snapshots. Decide whether raster export should preserve original bytes or visually rendered crop/effects when both are possible.

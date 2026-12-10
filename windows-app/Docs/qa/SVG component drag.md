# SVG component drag QA

Date: 2026-12-04

- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm qa` passed (9 Playwright checks).
- The simulated Figma and Windows integration check verified that a component containing a vector exports as SVG without an explicit export setting, and that a component containing both vector and raster content remains PNG. Explicit SVG export settings and original raster formats remain covered.
- The real Figma editor and an actual Explorer drag target were not exercised. Reopen the development plugin and refresh its library to replace cached exports.
- TODO / review note: Figma does not reliably expose the original imported SVG filename or bytes after it becomes editable layers. Vector detection is an inference; consider an explicit per-item export format override for ambiguous components.

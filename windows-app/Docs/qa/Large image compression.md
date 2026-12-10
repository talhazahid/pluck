# Large image compression QA

Date: 2026-12-04

- `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` passed.
- A browser test compressed a real generated PNG larger than 6 MB below the limit while retaining PNG format. The Windows integration test used a simulated Figma image above 6 MB to verify the compression request, response, sync and resulting drag file. Existing tests also cover original JPEG, WebP, PNG and SVG export behavior.
- The first full QA run had 8 passing tests and one fixture failure because its sample PNG was smaller than 6 MB. After enlarging the fixture, the compression browser test passed separately.
- Images up to 6 MB keep their original bytes. JPEG and WebP try lower quality before reducing dimensions; PNG is resized as needed. GIF is not compressed, and inputs above 22.5 MB are not handled. Total export data per synced snapshot remains limited to 8 million base64 characters, so multiple large images can exceed the shared budget.
- The original pixels are processed in the plugin UI; canvas re-encoding may remove metadata and color profiles. Live Figma and native Explorer/Office drops were not manually tested.

TODO / review note: Replace the shared snapshot export budget with an independent, bounded on-demand cache for larger libraries; decide whether compressed image metadata should be preserved.

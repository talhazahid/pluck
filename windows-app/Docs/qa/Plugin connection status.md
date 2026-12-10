# Plugin connection status QA

Date: 2026-12-04

- `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` passed.
- `pnpm qa`: 8 passed. The Windows Electron and simulated Figma plugin test verified offline cache after restart, authenticated heartbeat reconnect, expiry to offline after 16 seconds, reconnect, and explicit disconnect. Existing automatic sync tests exercised offline changes and restart.
- Reviewed the desktop's light and dark screenshots with connected status and last-sync time. The offline state is also available in Storybook.
- The tests use a simulated Figma Plugin API; a live Figma session was not exercised in this milestone.

TODO / review note: Figma OAuth sign-in and account-level sync require the registered OAuth app and hosted callback/backend described in the source spec. Decide the deployment domain and app registration before that separate milestone. The local pairing shown here is not Figma OAuth; offline changes sync only while the plugin is running and can reach the desktop.

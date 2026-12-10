# Projects in the library QA

Date: 2026-12-04

- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm qa` passed. Ten Playwright tests passed.
- The plugin project editor was exercised by right-click and keyboard. Simulated Figma and Windows tests covered multiple projects on one item, project rename, sync, type-plus-project filtering and existing category migration. The Electron QA captured light and dark screenshots.
- The test uses a simulated Figma plugin; live Figma and real native drag targets were not manually checked.
- TODO / review note: Projects are created and assigned in the Figma plugin and displayed read-only on desktop. Desktop-side right-click, editable inspector tags and two-way project changes are not implemented; they require a conflict-safe desktop-to-plugin synchronization flow, including offline edits. Projects currently share names across Figma sources; define identities and cross-source behavior before two-way editing.

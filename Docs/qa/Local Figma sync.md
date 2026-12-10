# Local Figma sync QA

## Windows app

The desktop build opens with **Connect Figma** and generates a short-lived, one-use pairing code. The Windows Playwright test ran the production Electron build against the built Figma plugin code with a fixture for the Figma API. It verified pairing, selected-page filtering, component thumbnails, local color styles, local and linked variables, search, resync, persistence across an Electron restart, disconnect and rejection of a revoked credential. It also exercised saving a snapshot through the plugin code and importing the resulting JSON through the desktop file handler with the file picker stubbed.

The test verified that the bridge rejects unrelated web origins and returns private-network preflight headers for the plugin sandbox. The bridge is bound to loopback.

## Figma plugin

The distribution test verified `apps/figma-plugin/dist/manifest.json`, the bundled sandbox entry point and the self-contained panel HTML. Storybook checks exercised the panel at 380 × 610 in both themes, including pairing controls and an in-viewport **Sync to Pluck** button.

The manual import in Figma Desktop was interrupted when Computer Use stopped. The user’s actual Figma file and its team libraries were outside the automated fixture. There is no successful first import or real Figma network request recorded on this machine.

## Scope

This local build uses the signed-in Figma Desktop account and a pairing code. It refreshes when the user presses **Sync to Pluck** again. Snapshots include up to 5,000 items per file and render up to the first 150 image previews within the preview-size budget. Enabled external variable catalogues include names and types. Open each library source file to sync its published components and locally defined styles or values.

TODO: Configure and test the hosted OAuth app and the account-level sync service once a deployment URL and OAuth registration are available. Assign a Figma-issued plugin ID before a Community release. The bundled manifest is for development import.

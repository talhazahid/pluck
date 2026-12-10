# Curated library QA

The Windows automated fixture covered adding a selected component, choosing a color style, removing an item, automatic desktop sync after each change, and re-adding the component. The existing sync, offline cache, PNG filename and reconnect checks passed. The test uses a simulated Figma Plugin API and does not exercise an actual Figma canvas.

The compiled plugin panel was rendered at its 440 × 680 size in light and dark themes. The selected color style displayed its actual color. The existing Windows library color preview was checked through the automated desktop test. Typecheck and lint passed.

Figma's native drag interactions in both directions have not been verified inside Figma Desktop. Canvas selection and the Add buttons provide a way to curate layers. Syncing a curated selection replaces the previous snapshot for that Figma source. Previously indexed items need to be chosen in the plugin if they should remain in the library.

# Automatic reconnect QA

The Windows automated test paired a Figma API fixture with Electron, closed the desktop, added an image while offline, and verified that the curated selection remained in Figma metadata. After restarting the desktop, the plugin heartbeat synced that pending item without a manual refresh. A second restart picked up a changed asset name. The test also exercised the IPv6 localhost listener and repeated offline edits.

The plugin UI test simulated an image selection and a drop in the library panel, checked the Add command, and checked the waiting and connected states. Actual dragging of a Figma canvas layer into the plugin iframe has not been verified in Figma Desktop.

Figma's plugin code stops when the user closes its window. Automatic reconnect and fresh sync therefore run while the plugin is open. The desktop continues to display its last cached snapshot when the plugin is closed.

import { createRoot } from "react-dom/client";
import { APP_NAME, type DesktopLibrary } from "@pluck/shared";
import { LibraryWorkspace } from "@pluck/ui/library";
import "@pluck/tokens/styles.css";
import "@pluck/ui/styles.css";
import "@pluck/ui/library.css";

declare global {
  interface Window {
    pluck: DesktopLibrary;
  }
}

document.title = APP_NAME;
createRoot(document.getElementById("root")!).render(
  <LibraryWorkspace api={window.pluck} />,
);

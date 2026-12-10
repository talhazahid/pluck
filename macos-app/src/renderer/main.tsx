import { createRoot } from "react-dom/client";
import { APP_NAME, type DesktopLibrary } from "../shared";
import { LibraryWorkspace } from "./LibraryWorkspace";
import "./tokens.css";
import "./styles.css";
import "./library.css";

declare global {
  interface Window {
    pluck: DesktopLibrary;
  }
}

document.title = APP_NAME;
createRoot(document.getElementById("root")!).render(
  <LibraryWorkspace api={window.pluck} />,
);

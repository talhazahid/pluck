import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { DesktopLibrary, LibraryState } from "@pluck/shared";

const library: DesktopLibrary = {
  state: () => ipcRenderer.invoke("library:state"),
  pair: () => ipcRenderer.invoke("library:pair"),
  disconnect: () => ipcRenderer.invoke("library:disconnect"),
  importSnapshot: () => ipcRenderer.invoke("library:import"),
  openFigma: (params) => ipcRenderer.invoke("library:open-figma", params),
  dragAsset: (params) => ipcRenderer.sendSync("library:drag-asset", params),
  onChange: (callback) => {
    const changed = (_event: IpcRendererEvent, state: LibraryState) =>
      callback(state);
    ipcRenderer.on("library:changed", changed);
    return () => ipcRenderer.removeListener("library:changed", changed);
  },
};

contextBridge.exposeInMainWorld("pluck", library);

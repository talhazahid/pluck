import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  shell,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions,
} from "electron";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import {
  APP_NAME,
  dragAssetSchema,
  figmaLink,
  libraryStateSchema,
  openFigmaSchema,
} from "../shared";
import { FigmaBridge } from "./figma-bridge";
import { LibraryStore, readSnapshot } from "./library-store";

let mainWindow: BrowserWindow | null = null;

function buildMacMenu() {
  const template: MenuItemConstructorOptions[] = [
    {
      label: APP_NAME,
      submenu: [
        { role: "about" },
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Window",
      submenu: [
        { role: "minimize" },
        { role: "zoom" },
        { type: "separator" },
        { role: "front" },
        { role: "close" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const window = new BrowserWindow({
    title: APP_NAME,
    width: 1240,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: join(__dirname, "../preload/index.js"),
    },
  });
  mainWindow = window;
  window.on("closed", () => {
    if (mainWindow === window) mainWindow = null;
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.on("will-attach-webview", (event) =>
    event.preventDefault(),
  );

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (!app.isPackaged && devUrl) void window.loadURL(devUrl);
  else void window.loadFile(join(__dirname, "../renderer/index.html"));
}

function assertWindow(event: IpcMainInvokeEvent) {
  if (
    !mainWindow ||
    event.sender !== mainWindow.webContents ||
    event.senderFrame !== event.sender.mainFrame
  ) {
    throw new Error("This request is available inside Pluck.");
  }
  return mainWindow;
}

async function start() {
  app.setName(APP_NAME);
  if (process.platform === "darwin") {
    buildMacMenu();
  }

  let bridgeError: string | null = null;
  let storageReady = false;
  const store = new LibraryStore(
    join(app.getPath("userData"), "figma-library.json"),
    () => {
      mainWindow?.webContents.send("library:changed", state());
    },
  );
  const bridge = new FigmaBridge(store, () => {
    mainWindow?.webContents.send("library:changed", state());
  });
  const state = () =>
    libraryStateSchema.parse({
      profile: store.connection?.profile ?? null,
      pluginOnline: bridge.pluginOnline,
      sources: store.sources,
      bridgeError,
    });

  try {
    await store.load();
    storageReady = true;
    await bridge.start();
  } catch {
    bridgeError = storageReady
      ? "The local Figma connection is unavailable. Close any other copy of Pluck, then relaunch."
      : "Pluck couldn’t read this workspace’s saved library.";
  }

  ipcMain.handle("library:state", (event) => {
    assertWindow(event);
    return state();
  });
  ipcMain.handle("library:pair", (event) => {
    assertWindow(event);
    if (bridgeError) throw new Error(bridgeError);
    return bridge.pair();
  });
  ipcMain.handle("library:disconnect", async (event) => {
    assertWindow(event);
    await bridge.disconnect();
  });
  ipcMain.handle("library:import", async (event) => {
    const window = assertWindow(event);
    if (!storageReady)
      throw new Error(bridgeError ?? "Local library storage is unavailable.");
    const result = await dialog.showOpenDialog(window, {
      title: "Import Figma library snapshot",
      filters: [{ name: "Pluck library snapshot", extensions: ["json"] }],
      properties: ["openFile"],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return store.save(await readSnapshot(result.filePaths[0]));
  });
  ipcMain.handle("library:open-figma", async (event, value: unknown) => {
    assertWindow(event);
    await shell.openExternal(figmaLink(openFigmaSchema.parse(value)));
  });
  ipcMain.on("library:drag-asset", (event, value: unknown) => {
    try {
      if (
        !mainWindow ||
        event.sender !== mainWindow.webContents ||
        event.senderFrame !== event.sender.mainFrame
      ) {
        throw new Error("Drag is available inside Pluck.");
      }
      const { sourceKey, itemId } = dragAssetSchema.parse(value);
      const source = store.sources.find(
        (entry) => entry.snapshot.source.key === sourceKey,
      );
      const item = source?.snapshot.items.find((entry) => entry.id === itemId);
      if (!item?.exportFile)
        throw new Error(
          "Full-quality export is unavailable. Reopen the Figma plugin to sync; large files may exceed the current cache limit.",
        );
      if (!item.thumbnail) throw new Error("This item has no drag preview.");
      const image = nativeImage.createFromDataURL(item.thumbnail);
      if (image.isEmpty()) throw new Error("This preview could not be opened.");
      const { format, data } = item.exportFile;
      const bytes = Buffer.from(data, "base64");
      const valid =
        format === "png"
          ? bytes
              .subarray(0, 8)
              .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          : format === "jpg"
            ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
            : format === "gif"
              ? /^GIF8[79]a/.test(bytes.subarray(0, 6).toString("ascii"))
              : format === "webp"
                ? bytes.toString("ascii", 0, 4) === "RIFF" &&
                  bytes.toString("ascii", 8, 12) === "WEBP"
                : /<svg(?:\s|>)/i.test(bytes.toString("utf8", 0, 4096));
      if (!valid)
        throw new Error("This export is invalid. Sync the item again.");
      const hash = createHash("sha256")
        .update(sourceKey)
        .update(itemId)
        .update(bytes)
        .digest("hex");
      const directory = join(app.getPath("temp"), "pluck-drag", hash);
      const base = item.name
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
        .replace(/[. ]+$/g, "")
        .trim()
        .slice(0, 120);
      const safeName =
        !base || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(base)
          ? `_${base || "asset"}`
          : base;
      mkdirSync(directory, { recursive: true });
      const extension = `.${format}`;
      const stem = safeName.replace(/\.(?:png|jpe?g|webp|gif|svg)$/i, "");
      const file = join(directory, `${stem || "asset"}${extension}`);
      writeFileSync(file, bytes);
      event.sender.startDrag({
        file,
        icon: image.resize({ width: 64, height: 64 }),
      });
      event.returnValue = null;
    } catch (error) {
      event.returnValue =
        error instanceof Error ? error.message : "Couldn’t drag this asset.";
    }
  });

  createWindow();
  app.on("activate", () => {
    if (!mainWindow) createWindow();
  });
  app.on("before-quit", () => bridge.close());
}

const dataDirectory = process.env.PLUCK_DATA_DIR;
if (!app.isPackaged && dataDirectory && isAbsolute(dataDirectory)) {
  app.setPath("userData", dataDirectory);
}

if (app.requestSingleInstanceLock()) {
  app.on("second-instance", () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });
  void app.whenReady().then(start);
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
} else {
  app.quit();
}

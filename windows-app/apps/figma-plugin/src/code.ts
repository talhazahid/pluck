/// <reference types="@figma/plugin-typings" />
import {
  SYNC_ORIGIN,
  heartbeatOutputSchema,
  pairOutputSchema,
  pluginCommandSchema,
  syncErrorSchema,
  syncOutputSchema,
  tokenSchema,
  type PluginMessage,
} from "@pluck/shared";
import {
  collectLibrary,
  collectCurated,
  curatedCatalog,
  readCurated,
  readLibrary,
  writeCurated,
  previewSelection,
  setImageCompressor,
} from "./figma-library";

const storageKey = "pluck-local-desktop-pair";
const post = (message: PluginMessage) => figma.ui.postMessage(message);
const progress = (message: string) => post({ type: "progress", message });
let compressionId = 0;
const compressionPending = new Map<number, (data: string | null) => void>();
setImageCompressor(
  (format, bytes) =>
    new Promise((resolve) => {
      const id = ++compressionId;
      const timer = setTimeout(() => {
        compressionPending.delete(id);
        resolve(null);
      }, 30000);
      compressionPending.set(id, (data) => {
        clearTimeout(timer);
        resolve(data);
      });
      post({
        type: "compress-image",
        id,
        format,
        data: figma.base64Encode(bytes),
      });
    }),
);
let busy = false;
const pendingCommands: { raw: unknown; resolve: () => void }[] = [];
function runNextCommand() {
  const next = pendingCommands.shift();
  if (next) void handleMessage(next.raw).finally(next.resolve);
}
let token: string | undefined;
let pendingSync = false;
let lastDesktopInstance = "";
let lastSuccessfulSync = 0;
let syncStatus: "waiting" | "connected" | "syncing" | "synced" | undefined;
function setSyncStatus(
  status: "waiting" | "connected" | "syncing" | "synced",
  force = false,
) {
  if (force || syncStatus !== status) {
    syncStatus = status;
    post({ type: "sync-status", status });
  }
}
let selectionRevision = 0;
async function showSelection() {
  const revision = ++selectionRevision;
  const selection = [...figma.currentPage.selection];
  const items = await previewSelection(selection);
  if (revision === selectionRevision)
    post({ type: "selection", items, total: selection.length });
}
async function showCurated(sync: boolean) {
  const { entries, categories } = readLibrary();
  const available = await curatedCatalog();
  const snapshot = await collectCurated(entries, available);
  post({
    type: "curated",
    selectedCount: figma.currentPage.selection.length,
    items: snapshot.items,
    available,
    categories,
    paired: !!token,
  });
  if (sync && token) {
    setSyncStatus("syncing");
    const result = syncOutputSchema.parse(
      await request("/v1/library", snapshot, token),
    );
    pendingSync = false;
    lastSuccessfulSync = Date.now();
    setSyncStatus("synced");
    post({
      type: "synced",
      count: result.count,
      previews: snapshot.items.filter((item) => item.thumbnail).length,
    });
  }
}

class SyncError extends Error {
  constructor(
    message: string,
    readonly disconnected = false,
    readonly offline = false,
  ) {
    super(message);
  }
}

async function request(
  path: "/v1/pair" | "/v1/library" | "/v1/status",
  value: unknown,
  credential?: string,
) {
  let response: Pick<Response, "ok" | "status" | "json">;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    response = await Promise.race([
      fetch(SYNC_ORIGIN + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(credential ? { Authorization: `Bearer ${credential}` } : {}),
        },
        body: JSON.stringify(value),
      }),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error("Connection timed out.")),
          5000,
        );
      }),
    ]);
  } catch {
    throw new SyncError("Waiting for the desktop app.", false, true);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
  const result: unknown = await response.json();
  if (!response.ok) {
    const responseError = syncErrorSchema.safeParse(result);
    throw new SyncError(
      responseError.success
        ? responseError.data.error.message
        : "The local sync request failed.",
      response.status === 401 && path !== "/v1/pair",
    );
  }
  return result;
}

figma.showUI(__html__, { width: 800, height: 720, themeColors: true });
figma.on("selectionchange", () => {
  void showSelection().catch(() =>
    post({ type: "error", message: "Could not preview the selected layers." }),
  );
});
figma.on("currentpagechange", () => {
  void showSelection().catch(() =>
    post({ type: "error", message: "Could not preview the selected layers." }),
  );
});
figma.on("drop", (event) => {
  const id = event.items.find(
    (item) => item.type === "application/x-pluck-node",
  )?.data;
  if (
    typeof id !== "string" ||
    !readCurated().some(
      (entry) =>
        entry.id === id &&
        (entry.category === "asset" ||
          entry.category === "image" ||
          entry.category === "component"),
    )
  )
    return true;
  void (async () => {
    try {
      const node = await figma.getNodeByIdAsync(id);
      if (!node || node.type === "DOCUMENT" || node.type === "PAGE")
        throw new Error("This layer is no longer available.");
      const scene = node as SceneNode;
      const inserted =
        scene.type === "COMPONENT"
          ? scene.createInstance()
          : scene.type === "COMPONENT_SET"
            ? scene.defaultVariant.createInstance()
            : scene.clone();
      figma.currentPage.appendChild(inserted);
      inserted.x = event.absoluteX - inserted.width / 2;
      inserted.y = event.absoluteY - inserted.height / 2;
      figma.currentPage.selection = [inserted];
    } catch (error) {
      post({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Could not add this item to the canvas.",
      });
    }
  })();
  return false;
});
async function handleMessage(raw: unknown) {
  const input = pluginCommandSchema.safeParse(raw);
  if (!input.success) return;
  const command = input.data;
  if (command.type === "compression-result") {
    const resolve = compressionPending.get(command.id);
    compressionPending.delete(command.id);
    resolve?.(command.data);
    return;
  }
  if (busy) {
    if (command.type === "heartbeat") return;
    if (pendingCommands.length >= 30) {
      post({
        type: "error",
        message: "Too many actions are waiting. Try again.",
      });
      return;
    }
    await new Promise<void>((resolve) =>
      pendingCommands.push({ raw, resolve }),
    );
    return;
  }
  if (command.type === "heartbeat") {
    if (!token) return;
    busy = true;
    try {
      const status = heartbeatOutputSchema.parse(
        await request("/v1/status", {}, token),
      );
      if (status.instance !== lastDesktopInstance) {
        lastDesktopInstance = status.instance;
        pendingSync = !!figma.root.getPluginData("pluckCuratedItemsV1");
      }
      if (
        pendingSync ||
        (lastSuccessfulSync > 0 && Date.now() - lastSuccessfulSync >= 60_000)
      ) {
        await showCurated(true);
      } else {
        setSyncStatus(lastSuccessfulSync ? "synced" : "connected");
      }
    } catch (error) {
      if (error instanceof SyncError && error.disconnected) {
        token = undefined;
        lastDesktopInstance = "";
        await figma.clientStorage.deleteAsync(storageKey).catch(() => {});
        post({
          type: "error",
          message: "Connect Pluck again to sync.",
          disconnected: true,
        });
      } else {
        setSyncStatus("waiting");
      }
    } finally {
      busy = false;
      runNextCommand();
    }
    return;
  }
  busy = true;
  try {
    if (command.type === "ready") {
      const stored = tokenSchema.safeParse(
        await figma.clientStorage.getAsync(storageKey),
      );
      token = stored.success ? stored.data : undefined;
      pendingSync = !!figma.root.getPluginData("pluckCuratedItemsV1");
      post({
        type: "file",
        name: figma.root.name.trim().slice(0, 300) || "Untitled design",
        pages: figma.root.children.map((page) => ({
          id: page.id,
          name: page.name.trim().slice(0, 300) || "Untitled page",
        })),
        currentPage: figma.currentPage.id,
        paired: !!token,
      });
      await showCurated(false);
    } else if (command.type === "pair") {
      const name = figma.currentUser?.name.trim().slice(0, 300);
      if (!name) throw new SyncError("Sign in to Figma, then reopen Pluck.");
      const profile = { name };
      const result = pairOutputSchema.parse(
        await request("/v1/pair", { code: command.code, profile }),
      );
      token = result.token;
      try {
        await figma.clientStorage.setAsync(storageKey, token);
      } catch {
        /* The current session can still sync. */
      }
      post({ type: "paired", profile });
      await showCurated(false);
    } else if (command.type === "curated-refresh") {
      await showCurated(true);
    } else if (command.type === "curated-add-selection") {
      const selected = figma.currentPage.selection;
      if (!selected.length)
        throw new SyncError("Select layers on the Figma canvas first.");
      if (
        command.ids &&
        (command.ids.length !== selected.length ||
          command.ids.some((id) => !selected.some((node) => node.id === id)))
      ) {
        throw new SyncError(
          "The canvas selection changed. Review it before adding.",
        );
      }
      if (
        command.category === "component" &&
        selected.some(
          (node) => node.type !== "COMPONENT" && node.type !== "COMPONENT_SET",
        )
      ) {
        throw new SyncError(
          "Select Figma components or component sets to add them as components.",
        );
      }
      const previous = readCurated();
      const selectedIds = new Set(selected.map((node) => node.id));
      const next = previous.filter((entry) => !selectedIds.has(entry.id));
      next.push(
        ...selected.map((node) => ({
          ...previous.find((entry) => entry.id === node.id),
          id: node.id,
          category: command.category,
        })),
      );
      writeCurated(next);
      pendingSync = true;
      await showCurated(true);
    } else if (command.type === "curated-toggle") {
      const catalog = await curatedCatalog();
      const item = catalog.find((value) => value.id === command.id);
      if (
        !item ||
        (command.category === "variable"
          ? item.kind !== "variable"
          : !["paint", "text", "effect", "grid"].includes(item.kind))
      ) {
        throw new SyncError("This style or variable is no longer available.");
      }
      const current = readCurated();
      const exists = current.some((entry) => entry.id === command.id);
      writeCurated(
        exists
          ? current.filter((entry) => entry.id !== command.id)
          : [...current, { id: command.id, category: command.category }],
      );
      pendingSync = true;
      await showCurated(true);
    } else if (command.type === "curated-remove") {
      writeCurated(readCurated().filter((entry) => entry.id !== command.id));
      pendingSync = true;
      await showCurated(true);
    } else if (command.type === "curated-update") {
      const state = readLibrary();
      const entry = state.entries.find((item) => item.id === command.id);
      if (!entry)
        throw new SyncError("This library item is no longer available.");
      if (command.group && !state.categories.includes(command.group))
        throw new SyncError("Choose an existing category.");
      if (
        command.projects &&
        command.projects.some((project) => !state.categories.includes(project))
      )
        throw new SyncError("Choose existing projects.");
      writeCurated(
        state.entries.map((item) =>
          item.id === command.id
            ? {
                ...item,
                ...(command.name !== undefined ? { name: command.name } : {}),
                ...(command.group !== undefined
                  ? { group: command.group }
                  : {}),
                ...(command.projects !== undefined
                  ? { projects: [...new Set(command.projects)] }
                  : command.group !== undefined
                    ? { projects: command.group ? [command.group] : [] }
                    : {}),
              }
            : item,
        ),
        state.categories,
      );
      pendingSync = true;
      await showCurated(true);
    } else if (command.type === "category-create") {
      const state = readLibrary();
      if (
        state.categories.some(
          (name) =>
            name.toLocaleLowerCase() === command.name.toLocaleLowerCase(),
        )
      )
        throw new SyncError("That category already exists.");
      if (state.categories.length >= 100)
        throw new SyncError("This library has reached its category limit.");
      writeCurated(state.entries, [...state.categories, command.name]);
      pendingSync = true;
      await showCurated(true);
    } else if (command.type === "category-rename") {
      const state = readLibrary();
      if (!state.categories.includes(command.previous))
        throw new SyncError("That category no longer exists.");
      if (
        state.categories.some(
          (name) =>
            name !== command.previous &&
            name.toLocaleLowerCase() === command.name.toLocaleLowerCase(),
        )
      )
        throw new SyncError("That category already exists.");
      writeCurated(
        state.entries.map((entry) => ({
          ...entry,
          group: entry.group === command.previous ? command.name : entry.group,
          projects: entry.projects?.map((value) =>
            value === command.previous ? command.name : value,
          ),
        })),
        state.categories.map((name) =>
          name === command.previous ? command.name : name,
        ),
      );
      pendingSync = true;
      await showCurated(true);
    } else if (command.type === "image-file") {
      const image = figma.createImage(
        figma.base64Decode(command.data.split(",")[1]),
      );
      const size = await image.getSizeAsync();
      const node = figma.createRectangle();
      try {
        node.name = command.name.replace(/\.(png|jpe?g)$/i, "") || command.name;
        node.resize(size.width, size.height);
        node.fills = [
          { type: "IMAGE", imageHash: image.hash, scaleMode: "FIT" },
        ];
        node.x = figma.viewport.center.x - size.width / 2;
        node.y = figma.viewport.center.y - size.height / 2;
        writeCurated([...readCurated(), { id: node.id, category: "image" }]);
        pendingSync = true;
      } catch (error) {
        node.remove();
        throw error;
      }
      figma.currentPage.selection = [node];
      await showCurated(true);
    } else if (command.type === "curated-insert") {
      const entry = readCurated().find((item) => item.id === command.id);
      if (!entry || !["asset", "image", "component"].includes(entry.category))
        throw new SyncError("This item cannot be inserted on the canvas.");
      const node = await figma.getNodeByIdAsync(entry.id);
      if (!node || node.type === "DOCUMENT" || node.type === "PAGE")
        throw new SyncError("This layer is no longer available.");
      const scene = node as SceneNode;
      const inserted =
        scene.type === "COMPONENT"
          ? scene.createInstance()
          : scene.type === "COMPONENT_SET"
            ? scene.defaultVariant.createInstance()
            : scene.clone();
      figma.currentPage.appendChild(inserted);
      inserted.x = figma.viewport.center.x - inserted.width / 2;
      inserted.y = figma.viewport.center.y - inserted.height / 2;
      figma.currentPage.selection = [inserted];
      figma.viewport.scrollAndZoomIntoView([inserted]);
      post({ type: "progress", message: "Added to canvas." });
    } else {
      if (command.destination === "desktop" && !token)
        throw new SyncError("Connect to the Windows app before syncing.", true);
      const snapshot = await collectLibrary(command, progress);
      if (command.destination === "download") {
        post({ type: "download", snapshot });
      } else {
        progress("Sending to Pluck…");
        const result = syncOutputSchema.parse(
          await request("/v1/library", snapshot, token),
        );
        post({
          type: "synced",
          count: result.count,
          previews: snapshot.items.filter((item) => item.thumbnail).length,
        });
      }
    }
  } catch (error) {
    if (error instanceof SyncError && error.offline && token) {
      setSyncStatus("waiting", true);
      return;
    }
    const disconnected = error instanceof SyncError && error.disconnected;
    if (disconnected) {
      token = undefined;
      try {
        await figma.clientStorage.deleteAsync(storageKey);
      } catch {
        /* The current session is already disconnected. */
      }
    }
    post({
      type: "error",
      message:
        error instanceof Error
          ? error.message
          : "Something went wrong while reading the Figma file.",
      disconnected,
    });
  } finally {
    busy = false;
    void showSelection().catch(() => {});
    runNextCommand();
  }
}
figma.ui.onmessage = handleMessage;

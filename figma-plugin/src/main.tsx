import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  APP_NAME,
  pluginMessageSchema,
  type LibraryItem,
  type PluginCommand,
  type PluginMessage,
} from "@pluck/shared";
import { CuratedPanel } from "@pluck/ui/library";
import "@pluck/tokens/styles.css";
import "@pluck/ui/styles.css";
import "@pluck/ui/library.css";

function send(command: PluginCommand) {
  parent.postMessage({ pluginMessage: command }, "*");
}

async function compressImage(format: "png" | "jpg" | "webp", data: string) {
  const mime = format === "jpg" ? "image/jpeg" : `image/${format}`;
  const binary = atob(data);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
  try {
    for (const scale of [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3]) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of format === "png" ? [1] : [0.92, 0.85, 0.75, 0.65]) {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, mime, quality),
        );
        if (!blob || blob.type !== mime) return null;
        if (blob.size > 6_000_000) continue;
        const array = new Uint8Array(await blob.arrayBuffer());
        let encoded = "";
        for (let offset = 0; offset < array.length; offset += 8192)
          encoded += String.fromCharCode(
            ...array.subarray(offset, offset + 8192),
          );
        return btoa(encoded);
      }
    }
    return null;
  } finally {
    bitmap.close();
  }
}

function PluginApp() {
  const [info, setInfo] = useState<Extract<PluginMessage, { type: "file" }>>();
  const [paired, setPaired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState({ text: "", error: false });
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [available, setAvailable] = useState<LibraryItem[]>([]);
  const [selectedCount, setSelectedCount] = useState(0);
  const [selection, setSelection] = useState<LibraryItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<
    "waiting" | "connected" | "syncing" | "synced"
  >("waiting");

  useEffect(() => {
    const root = document.documentElement;
    const applyTheme = () => {
      if (root.classList.contains("figma-dark")) root.dataset.theme = "dark";
      if (root.classList.contains("figma-light")) root.dataset.theme = "light";
    };
    applyTheme();
    const watchTheme = new MutationObserver(applyTheme);
    watchTheme.observe(root, { attributes: true, attributeFilter: ["class"] });
    const receive = (event: MessageEvent) => {
      const incoming = pluginMessageSchema.safeParse(event.data?.pluginMessage);
      if (!incoming.success) return;
      const message = incoming.data;
      switch (message.type) {
        case "compress-image":
          void compressImage(message.format, message.data)
            .then((data) =>
              send({ type: "compression-result", id: message.id, data }),
            )
            .catch(() =>
              send({ type: "compression-result", id: message.id, data: null }),
            );
          break;
        case "file":
          setInfo(message);
          setPaired(message.paired);
          break;
        case "paired":
          setPaired(true);
          setBusy(false);
          setConnectionStatus("waiting");
          setNotice({
            text: `Connected as ${message.profile.name}.`,
            error: false,
          });
          break;
        case "sync-status":
          setConnectionStatus(message.status);
          if (message.status === "waiting") {
            setBusy(false);
            setNotice({
              text: "Saved in Figma · Waiting for desktop",
              error: false,
            });
          } else if (message.status === "connected") {
            setNotice({ text: "Connected", error: false });
          } else if (message.status === "synced") {
            setNotice({ text: "Synced", error: false });
          }
          break;
        case "curated":
          setItems(message.items);
          setAvailable(message.available);
          setCategories(message.categories ?? []);
          setPaired(message.paired);
          if (!message.paired) setBusy(false);
          break;
        case "selection":
          setSelection(message.items);
          setSelectedCount(message.total);
          break;
        case "progress":
          setNotice({ text: message.message, error: false });
          if (message.message === "Added to canvas.") setBusy(false);
          break;
        case "synced":
          setBusy(false);
          setNotice({
            text: message.count ? "Synced" : "Library is empty",
            error: false,
          });
          break;
        case "download":
          setBusy(false);
          break;
        case "error":
          setBusy(false);
          if (message.disconnected) setPaired(false);
          setNotice({ text: message.message, error: true });
          break;
      }
    };
    window.addEventListener("message", receive);
    if (parent !== window) send({ type: "ready" });
    return () => {
      watchTheme.disconnect();
      window.removeEventListener("message", receive);
    };
  }, []);

  useEffect(() => {
    if (!paired) return;
    send({ type: "heartbeat" });
    const timer = window.setInterval(() => send({ type: "heartbeat" }), 5000);
    return () => window.clearInterval(timer);
  }, [paired]);

  return (
    <CuratedPanel
      info={info}
      paired={paired}
      busy={busy}
      message={notice.text}
      error={notice.error}
      items={items}
      available={available}
      selectedCount={selectedCount}
      selection={selection}
      categories={categories}
      connectionStatus={connectionStatus}
      send={(command) => {
        setBusy(true);
        setNotice({
          text: command.type === "pair" ? "Connecting…" : "Reading this file…",
          error: false,
        });
        send(command);
      }}
    />
  );
}

document.title = APP_NAME;
createRoot(document.getElementById("root")!).render(<PluginApp />);

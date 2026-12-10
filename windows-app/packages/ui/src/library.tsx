"use client";

import {
  APP_NAME,
  kindLabels,
  type DesktopLibrary,
  type LibraryItem,
  type LibraryState,
  type PairTicket,
  type PluginCommand,
  type PluginMessage,
} from "@pluck/shared";
import {
  useEffect,
  useMemo,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";
import { Icon } from "@pluck/icons";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as ContextMenuPrimitive from "@radix-ui/react-context-menu";
import { Button, Dialog, Input } from "./index";

function Mark({ name = "layers" }: { name?: "layers" | "folder" | "box" }) {
  return (
    <span className="pl-brand-mark">
      <Icon name={name} size={20} />
    </span>
  );
}

function useColourTheme() {
  return () => {
    const root = document.documentElement;
    const dark =
      root.dataset.theme === "dark" ||
      (!root.dataset.theme &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);
    root.dataset.theme = dark ? "light" : "dark";
  };
}

const filters = [
  { name: "All items", kinds: [] },
  { name: "Components", kinds: ["component"] },
  { name: "Assets", kinds: ["asset"] },
  { name: "Images", kinds: ["image"] },
  { name: "Styles", kinds: ["paint", "text", "effect", "grid"] },
  { name: "Variables", kinds: ["variable", "linked-variable"] },
];

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

const emptyState: LibraryState = {
  profile: null,
  pluginOnline: false,
  sources: [],
  bridgeError: null,
};
type LibraryEntry = {
  item: LibraryItem;
  source: { key: string; name: string; local?: boolean };
  syncedAt: string;
};

export function ItemPreview({ item }: { item: LibraryItem }) {
  const color =
    item.kind === "paint"
      ? /^#[0-9a-f]{6}(?=\s|$)/i.exec(item.detail)?.[0]
      : undefined;
  if (color) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="${color}"/></svg>`;
    return (
      <img
        alt=""
        src={`data:image/svg+xml,${encodeURIComponent(svg)}`}
        draggable={false}
      />
    );
  }
  if (item.thumbnail)
    return (
      <img
        alt=""
        src={item.thumbnail}
        draggable={false}
        loading="lazy"
        decoding="async"
      />
    );
  return <Icon name={item.kind === "component" ? "box" : "layers"} size={24} />;
}

function LibraryCard({
  entry,
  selected,
  onClick,
  onDrag,
}: {
  entry: LibraryEntry;
  selected: boolean;
  onClick: () => void;
  onDrag: () => void;
}) {
  const { item, source } = entry;
  return (
    <button
      className="pl-library-tile"
      type="button"
      aria-pressed={selected}
      aria-label={item.name}
      onClick={onClick}
      draggable={!!item.thumbnail}
      onDragStart={(event) => {
        event.preventDefault();
        onDrag();
      }}
    >
      <span className="pl-library-preview">
        <ItemPreview item={item} />
      </span>
      <span className="pl-library-item-name">{item.name}</span>
      <span className="pl-library-item-meta">
        {kindLabels[item.kind]} · {item.group || source.name}
      </span>
    </button>
  );
}

export function ThumbnailSizeControl({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="pl-thumbnail-control">
      <Icon name="grid" />
      <input
        type="range"
        min="1"
        max="5"
        step="1"
        value={value}
        aria-label="Thumbnail size"
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <Icon name="images" size={20} />
    </label>
  );
}

export function LibraryWorkspace({ api }: { api: DesktopLibrary }) {
  const [state, setState] = useState<LibraryState>(emptyState);
  const [sourceKey, setSource] = useState("");
  const [collectionFilter, setCollectionFilter] = useState("");
  const [filter, setFilter] = useState("All items");
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState("");
  const [ticket, setTicket] = useState<PairTicket | null>(null);
  const [message, setMessage] = useState("");
  const [working, setWorking] = useState(false);
  const [renderLimit, setRenderLimit] = useState(120);
  const [thumbnailSize, setThumbnailSize] = useState(3);
  const toggleTheme = useColourTheme();

  useEffect(() => {
    let current = true;
    const unsubscribe = api.onChange((updated) => {
      if (current) setState(updated);
    });
    void api.state().then(
      (updated) => {
        if (current) setState(updated);
      },
      () => {
        if (current) setMessage("Couldn’t load the local library.");
      },
    );
    return () => {
      current = false;
      unsubscribe();
    };
  }, [api]);

  useEffect(() => {
    if (state.pluginOnline) setTicket(null);
  }, [state.pluginOnline]);

  const found = useMemo(() => {
    const kinds = filters.find((item) => item.name === filter)?.kinds ?? [];
    const tokens = query
      .trim()
      .toLocaleLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const result: LibraryEntry[] = [];
    for (const { snapshot, syncedAt } of state.sources) {
      if (sourceKey && snapshot.source.key !== sourceKey) continue;
      for (const item of snapshot.items) {
        if (kinds.length && !kinds.includes(item.kind)) continue;
        if (
          collectionFilter &&
          !(
            item.projects ?? (item.collection ? [item.collection] : [])
          ).includes(collectionFilter)
        )
          continue;
        const text = [
          item.name,
          item.group,
          item.detail,
          item.description,
          snapshot.source.name,
          kindLabels[item.kind],
        ]
          .join(" ")
          .toLocaleLowerCase();
        if (tokens.every((word) => text.includes(word)))
          result.push({ item, source: snapshot.source, syncedAt });
      }
    }
    return result;
  }, [filter, query, sourceKey, collectionFilter, state.sources]);
  const collections = [
    ...new Set(
      state.sources.flatMap((source) => [
        ...(source.snapshot.projects ?? []),
        ...source.snapshot.items.flatMap(
          (item) => item.projects ?? (item.collection ? [item.collection] : []),
        ),
      ]),
    ),
  ].sort();
  const entryKey = (entry: LibraryEntry) =>
    `${entry.source.key}:${entry.item.id}`;
  const selected = found.find((entry) => entryKey(entry) === selection);
  const currentSource = state.sources.find(
    (source) => source.snapshot.source.key === sourceKey,
  );
  const connection = state.profile
    ? state.pluginOnline
      ? "Plugin connected"
      : "Plugin offline · Library available"
    : "Plugin not paired";
  const lastSynced = state.sources[0]?.syncedAt;

  async function action(task: () => Promise<void>) {
    setWorking(true);
    setMessage("");
    try {
      await task();
    } catch (error) {
      const text =
        error instanceof Error
          ? error.message.replace(
              /^Error invoking remote method '[^']+': Error: /,
              "",
            )
          : "Couldn’t complete this action.";
      setMessage(text);
    } finally {
      setWorking(false);
    }
  }

  const generateCode = () =>
    action(async () => {
      setTicket(await api.pair());
    });
  const importFile = () =>
    action(async () => {
      const result = await api.importSnapshot();
      if (result) {
        setSource("");
        setCollectionFilter("");
        setQuery("");
        setFilter("All items");
        setRenderLimit(120);
        setMessage(`Imported ${result.count} items.`);
      }
    });

  return (
    <div className="pl-library" data-thumbnail-size={thumbnailSize}>
      <header className="pl-library-header">
        <span className="pl-brand">
          <Mark />
          {APP_NAME}
        </span>
        <div className="pl-header-search">
          <Icon name="search" />
          <Input
            className="pl-library-search-input"
            id="library-search"
            label="Search library"
            type="search"
            placeholder="Search assets, styles, and variables"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setRenderLimit(120);
            }}
          />
        </div>
        <div className="pl-library-actions">
          <Button
            onClick={toggleTheme}
            variant="ghost"
            aria-label="Toggle colour theme"
          >
            Theme
          </Button>
          <Dialog
            trigger={
              <Button variant="primary">
                {state.profile
                  ? state.pluginOnline
                    ? "Plugin connected"
                    : "Plugin offline"
                  : "Connect Figma"}
              </Button>
            }
            title="Connect Figma"
            description="Pair the Pluck development plugin with this Windows app. Open the plugin from a Figma Design file."
          >
            <div className="pl-sync-stack">
              {state.profile && (
                <p>
                  Paired with the Figma plugin as{" "}
                  <strong>{state.profile.name}</strong>.
                </p>
              )}
              <p>
                {connection}.{" "}
                {lastSynced
                  ? `Last synced ${formatDate(lastSynced)}.`
                  : "No library synced yet."}
              </p>
              {state.bridgeError && <p role="alert">{state.bridgeError}</p>}
              {ticket && (
                <div className="pl-code-group">
                  <output
                    aria-label="Figma connection code"
                    className="pl-connection-code"
                  >
                    {ticket.code}
                  </output>
                  <span>
                    Enter this one-time code in the Figma plugin. It expires in
                    five minutes.
                  </span>
                </div>
              )}
              <div className="pl-library-actions">
                {(!state.profile || !state.pluginOnline || ticket) && (
                  <Button
                    variant="primary"
                    disabled={!!state.bridgeError}
                    loading={working}
                    onClick={generateCode}
                  >
                    {ticket
                      ? "New code"
                      : state.profile
                        ? "Pair again"
                        : "Generate code"}
                  </Button>
                )}
                {state.profile && (
                  <Button
                    variant="danger"
                    loading={working}
                    onClick={() =>
                      void action(async () => {
                        await api.disconnect();
                        setTicket(null);
                      })
                    }
                  >
                    Disconnect
                  </Button>
                )}
              </div>
              <Button variant="ghost" onClick={importFile} disabled={working}>
                Import snapshot instead
              </Button>
              {message && <p role="status">{message}</p>}
            </div>
          </Dialog>
        </div>
      </header>
      <div className="pl-library-content">
        <aside className="pl-library-sidebar" aria-label="Figma sources">
          <span className="pl-library-section-label">Library</span>
          <nav aria-label="Filter library items">
            <button
              type="button"
              className="pl-source-button"
              aria-label="All items"
              aria-pressed={
                !sourceKey && !collectionFilter && filter === "All items"
              }
              onClick={() => {
                setSource("");
                setCollectionFilter("");
                setFilter("All items");
                setRenderLimit(120);
              }}
            >
              <Icon name="layers" />
              All items
              <span className="pl-source-count">
                {state.sources.reduce(
                  (total, source) => total + source.snapshot.items.length,
                  0,
                )}
              </span>
            </button>
            {filters.slice(1).map((item) => (
              <button
                key={item.name}
                type="button"
                className="pl-source-button pl-library-type"
                aria-label={item.name}
                aria-pressed={!sourceKey && filter === item.name}
                onClick={() => {
                  setSource("");
                  setFilter(item.name);
                  setRenderLimit(120);
                }}
              >
                <Icon
                  name={
                    item.name === "Images"
                      ? "images"
                      : item.name === "Components"
                        ? "box"
                        : "layers"
                  }
                />
                <span>{item.name}</span>
                <span className="pl-source-count">
                  {state.sources.reduce(
                    (total, source) =>
                      total +
                      source.snapshot.items.filter((entry) =>
                        item.kinds.includes(entry.kind),
                      ).length,
                    0,
                  )}
                </span>
              </button>
            ))}
          </nav>
          <span className="pl-library-section-label">Figma sources</span>
          {state.sources.length === 0 ? (
            <p className="pl-sidebar-empty">Synced Figma files appear here.</p>
          ) : (
            state.sources.map(({ snapshot }) => (
              <button
                key={snapshot.source.key}
                type="button"
                className="pl-source-button"
                aria-pressed={
                  sourceKey === snapshot.source.key && !collectionFilter
                }
                onClick={() => {
                  setSource(snapshot.source.key);
                  setCollectionFilter("");
                  setFilter("All items");
                  setRenderLimit(120);
                }}
              >
                <Icon name="folder" />
                <span>{snapshot.source.name}</span>
                <span className="pl-source-count">{snapshot.items.length}</span>
              </button>
            ))
          )}
          {collections.length > 0 && (
            <>
              <span className="pl-library-section-label pl-sidebar-categories">
                Projects
              </span>
              {collections.map((value) => (
                <button
                  key={value}
                  type="button"
                  className="pl-source-button"
                  aria-label={value}
                  aria-pressed={collectionFilter === value}
                  onClick={() => {
                    setSource("");
                    setCollectionFilter(value);
                    setRenderLimit(120);
                  }}
                >
                  <Icon name="folder" />
                  <span>{value}</span>
                  <span className="pl-source-count">
                    {state.sources.reduce(
                      (total, source) =>
                        total +
                        source.snapshot.items.filter((item) =>
                          (
                            item.projects ??
                            (item.collection ? [item.collection] : [])
                          ).includes(value),
                        ).length,
                      0,
                    )}
                  </span>
                </button>
              ))}
            </>
          )}
        </aside>
        <main className="pl-library-main">
          <div className="pl-library-toolbar">
            <div className="pl-library-heading">
              <h1>
                {collectionFilter ||
                  currentSource?.snapshot.source.name ||
                  (filter !== "All items" ? filter : "") ||
                  "Asset library"}
              </h1>
              <p>
                {currentSource
                  ? `Last synced ${formatDate(currentSource.syncedAt)}`
                  : `${found.length} ${found.length === 1 ? "item" : "items"}`}
              </p>
            </div>
            <ThumbnailSizeControl
              value={thumbnailSize}
              onChange={setThumbnailSize}
            />
          </div>
          {found.length ? (
            <>
              <div className="pl-library-grid">
                {found.slice(0, renderLimit).map((entry) => (
                  <LibraryCard
                    key={entryKey(entry)}
                    entry={entry}
                    selected={selection === entryKey(entry)}
                    onClick={() => setSelection(entryKey(entry))}
                    onDrag={() => {
                      const error = api.dragAsset({
                        sourceKey: entry.source.key,
                        itemId: entry.item.id,
                      });
                      if (error) setMessage(error);
                    }}
                  />
                ))}
              </div>
              {found.length > renderLimit && (
                <Button onClick={() => setRenderLimit(renderLimit + 120)}>
                  Show more items
                </Button>
              )}
            </>
          ) : (
            <section className="pl-library-empty">
              <Mark name="folder" />
              <h2>
                {state.sources.length
                  ? "No matching items"
                  : "Sync your first Figma file"}
              </h2>
              <p>
                {state.sources.length
                  ? "Try a different search or item type."
                  : "Open Pluck in a Figma Design file, choose what to include, then select Sync to Pluck."}
              </p>
              {!state.sources.length && (
                <Button
                  variant="secondary"
                  disabled={working}
                  onClick={importFile}
                >
                  Import library snapshot
                </Button>
              )}
            </section>
          )}
        </main>
        <aside className="pl-library-inspector" aria-label="Item details">
          <span className="pl-inspector-title">
            <Icon name="details" /> Details
          </span>
          {selected ? (
            <div className="pl-sync-stack">
              {(selected.item.thumbnail || selected.item.kind === "paint") && (
                <div className="pl-inspector-preview">
                  <ItemPreview item={selected.item} />
                </div>
              )}
              <h2>{selected.item.name}</h2>
              <dl>
                <div>
                  <dt>Type</dt>
                  <dd>{kindLabels[selected.item.kind]}</dd>
                </div>
                <div>
                  <dt>Source</dt>
                  <dd>{selected.source.name}</dd>
                </div>
                {selected.item.group && (
                  <div>
                    <dt>Group</dt>
                    <dd>{selected.item.group}</dd>
                  </div>
                )}
                {selected.item.detail && (
                  <div>
                    <dt>Value</dt>
                    <dd>{selected.item.detail}</dd>
                  </div>
                )}
              </dl>
              {selected.item.description && <p>{selected.item.description}</p>}
              <p>
                Projects:{" "}
                {(
                  selected.item.projects ??
                  (selected.item.collection ? [selected.item.collection] : [])
                ).join(", ") || "None"}
              </p>
              {!selected.source.local && (
                <Button
                  onClick={() =>
                    void action(() =>
                      api.openFigma({
                        key: selected.source.key,
                        nodeId: selected.item.nodeId,
                      }),
                    )
                  }
                >
                  Open in Figma
                </Button>
              )}
            </div>
          ) : (
            <p>Select an item to see its details.</p>
          )}
        </aside>
      </div>
      <footer className="pl-library-status">
        <span>
          {connection}
          {lastSynced ? ` · Last synced ${formatDate(lastSynced)}` : ""}
        </span>
        <span role="status">{message || `${found.length} items`}</span>
      </footer>
    </div>
  );
}

export function FigmaSyncPanel({
  info,
  paired,
  busy,
  message,
  error,
  canDownload,
  onSave,
  send,
}: {
  info?: Extract<PluginMessage, { type: "file" }>;
  paired: boolean;
  busy: boolean;
  message: string;
  error: boolean;
  canDownload: boolean;
  onSave: () => void;
  send: (command: PluginCommand) => void;
}) {
  const [code, setCode] = useState("");
  const [pages, setPages] = useState<string[] | null>(null);
  const [includeStyles, setStyles] = useState(true);
  const [includeVariables, setVariables] = useState(true);
  const [includeLinked, setLinked] = useState(false);
  const [notice, setNotice] = useState("");
  const pageIds = pages ?? (info ? [info.currentPage] : []);

  function start(destination: "desktop" | "download") {
    if (
      !pageIds.length &&
      !includeStyles &&
      !includeVariables &&
      !includeLinked
    ) {
      setNotice("Select a page or a library category to include.");
      return;
    }
    setNotice("");
    send({
      type: "sync",
      pageIds,
      includeStyles,
      includeVariables,
      includeLinked,
      destination,
    });
  }

  return (
    <main className="pl-plugin">
      <header className="pl-plugin-header">
        <span className="pl-brand">
          <Mark />
          {APP_NAME}
        </span>
        <span className="pl-connection-chip" data-connected={paired}>
          {paired ? "Paired" : "Not connected"}
        </span>
      </header>
      {!info ? (
        <p role="status" className="pl-plugin-loading">
          {message || "Open this plugin in a Figma Design file."}
        </p>
      ) : (
        <>
          <div className="pl-plugin-form">
            <section className="pl-sync-stack">
              <div>
                <h1>{info.name}</h1>
                <p>Choose what to send to your Windows library.</p>
              </div>
              {!paired && (
                <form
                  className="pl-sync-stack"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!/^[A-F0-9]{8}$/.test(code)) {
                      setNotice("Enter the 8-character code from Pluck.");
                      return;
                    }
                    setNotice("");
                    send({ type: "pair", code });
                  }}
                >
                  <Input
                    id="pair-code"
                    label="Windows connection code"
                    placeholder="From Connect Figma in Pluck"
                    value={code}
                    onChange={(event) =>
                      setCode(event.target.value.toUpperCase())
                    }
                    maxLength={8}
                    autoComplete="off"
                    disabled={busy}
                  />
                  <Button type="submit" disabled={!code || busy}>
                    Pair with Pluck
                  </Button>
                </form>
              )}
            </section>
            <fieldset className="pl-plugin-options" disabled={busy}>
              <legend>Pages for components and assets</legend>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setPages(
                    pageIds.length === info.pages.length
                      ? []
                      : info.pages.map((page) => page.id),
                  )
                }
              >
                {pageIds.length === info.pages.length
                  ? "Clear pages"
                  : "Select all pages"}
              </Button>
              <div className="pl-plugin-pages">
                {info.pages.map((page) => (
                  <label key={page.id}>
                    <input
                      type="checkbox"
                      checked={pageIds.includes(page.id)}
                      onChange={(event) =>
                        setPages(
                          event.target.checked
                            ? [...pageIds, page.id]
                            : pageIds.filter((id) => id !== page.id),
                        )
                      }
                    />
                    {page.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="pl-plugin-options" disabled={busy}>
              <legend>Design system</legend>
              <label>
                <input
                  type="checkbox"
                  checked={includeStyles}
                  onChange={(event) => setStyles(event.target.checked)}
                />{" "}
                Styles
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={includeVariables}
                  onChange={(event) => setVariables(event.target.checked)}
                />{" "}
                Local variable collections
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={includeLinked}
                  onChange={(event) => setLinked(event.target.checked)}
                />{" "}
                Enabled library variable catalogues
              </label>
            </fieldset>
          </div>
          <footer className="pl-plugin-footer">
            <SyncNotice text={notice || message} error={!!notice || error} />
            <div className="pl-plugin-buttons">
              <Button
                variant="primary"
                disabled={!paired || busy}
                onClick={() => start("desktop")}
              >
                Sync to Pluck
              </Button>
              <Button
                disabled={busy}
                onClick={canDownload ? onSave : () => start("download")}
              >
                {canDownload ? "Save snapshot" : "Prepare snapshot"}
              </Button>
            </div>
          </footer>
        </>
      )}
    </main>
  );
}

function SyncNotice({
  text,
  error,
}: {
  text: string;
  error: boolean;
}): ReactNode {
  if (!text) return null;
  return (
    <p
      className={error ? "pl-error" : "pl-plugin-notice"}
      role={error ? "alert" : "status"}
    >
      {text}
    </p>
  );
}

export function CuratedPanel({
  info,
  paired,
  busy,
  message,
  error,
  items,
  available,
  selectedCount,
  selection = [],
  categories = [],
  connectionStatus = "connected",
  send,
}: {
  info?: Extract<PluginMessage, { type: "file" }>;
  paired: boolean;
  busy: boolean;
  message: string;
  error: boolean;
  items: LibraryItem[];
  available: LibraryItem[];
  selectedCount: number;
  selection?: LibraryItem[];
  categories?: string[];
  connectionStatus?: "waiting" | "connected" | "syncing" | "synced";
  send: (command: PluginCommand) => void;
}) {
  const [code, setCode] = useState("");
  const [tab, setTab] = useState("All items");
  const [query, setQuery] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [category, setCategory] = useState("");
  const [dropActive, setDropActive] = useState(false);
  const [localError, setLocalError] = useState("");
  const selected = selection[0];
  const visibleKinds =
    filters.find((filter) => filter.name === tab)?.kinds ?? [];
  const shown = items.filter(
    (item) =>
      (!visibleKinds.length || visibleKinds.includes(item.kind)) &&
      (!category ||
        (item.projects ?? (item.collection ? [item.collection] : [])).includes(
          category,
        )) &&
      [item.name, item.group, item.detail]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  function addSelection() {
    if (!selection.length || busy) return;
    const kind = selection.every((item) => item.kind === "component")
      ? "component"
      : selection.every((item) => item.kind === "image")
        ? "image"
        : "asset";
    setLocalError("");
    send({
      type: "curated-add-selection",
      category: kind,
      ids: selection.map((item) => item.id),
    });
  }
  function handleDrop(event: DragEvent) {
    event.preventDefault();
    setDropActive(false);
    if (busy) return;
    if (event.dataTransfer.types.includes("application/x-pluck-card")) return;
    const file = event.dataTransfer.files[0];
    if (!file) {
      addSelection();
      return;
    }
    if (
      !["image/png", "image/jpeg"].includes(file.type) ||
      file.size > 5_000_000
    ) {
      setLocalError("Choose a PNG or JPEG under 5 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setLocalError("Could not read this image.");
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setLocalError("");
        send({
          type: "image-file",
          name: file.name.slice(0, 300),
          data: reader.result,
        });
      }
    };
    reader.readAsDataURL(file);
  }
  return (
    <main className="pl-plugin pl-library-plugin">
      <header className="pl-plugin-header pl-library-plugin-header">
        <span className="pl-brand">
          <Mark />
          {APP_NAME}
        </span>
        <div className="pl-plugin-header-actions">
          {paired && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => send({ type: "curated-refresh" })}
            >
              Refresh
            </Button>
          )}
          <span
            className="pl-connection-chip"
            data-connected={paired && connectionStatus !== "waiting"}
          >
            {!paired
              ? "Not connected"
              : connectionStatus === "waiting"
                ? "Waiting for desktop"
                : connectionStatus === "syncing"
                  ? "Syncing"
                  : "Connected"}
          </span>
        </div>
      </header>
      {!info ? (
        <p className="pl-plugin-loading" role="status">
          {message || "Opening Figma file…"}
        </p>
      ) : (
        <>
          <div className="pl-library-plugin-layout">
            <aside className="pl-plugin-sidebar">
              <span className="pl-plugin-sidebar-label">Library</span>
              {filters.map((filter) => (
                <button
                  key={filter.name}
                  type="button"
                  className="pl-plugin-nav"
                  aria-pressed={tab === filter.name && !category}
                  onClick={() => {
                    setTab(filter.name);
                    setCategory("");
                    setChoosing(false);
                  }}
                >
                  {filter.name}
                </button>
              ))}
              <div className="pl-plugin-category-heading">
                <span className="pl-plugin-sidebar-label">Projects</span>
                <CategoryDialog
                  categories={categories}
                  busy={busy}
                  send={send}
                />
              </div>
              {categories.map((value) => (
                <button
                  key={value}
                  type="button"
                  className="pl-plugin-nav"
                  aria-pressed={category === value}
                  onClick={() => {
                    setCategory(value);
                    setChoosing(false);
                  }}
                >
                  {value}
                </button>
              ))}
              {categories.length === 0 && (
                <p className="pl-plugin-sidebar-empty">No projects yet</p>
              )}
            </aside>
            <div
              className="pl-library-plugin-content"
              onDragOver={(event) => {
                event.preventDefault();
                setDropActive(true);
              }}
              onDragLeave={(event) => {
                if (
                  !event.currentTarget.contains(
                    event.relatedTarget as Node | null,
                  )
                )
                  setDropActive(false);
              }}
              onDrop={handleDrop}
            >
              <div className="pl-plugin-title-row">
                <div>
                  <h1>{category || (choosing ? "Styles & variables" : tab)}</h1>
                  <p>{info.name}</p>
                </div>
                <Button disabled={busy} onClick={() => setChoosing(!choosing)}>
                  {choosing ? "Done" : "Choose styles & variables"}
                </Button>
              </div>
              {!paired && (
                <form
                  className="pl-pair-row"
                  onSubmit={(event) => {
                    event.preventDefault();
                    send({ type: "pair", code });
                  }}
                >
                  <Input
                    id="curated-code"
                    label="Windows connection code"
                    placeholder="From Connect Figma in Pluck"
                    value={code}
                    onChange={(event) =>
                      setCode(event.target.value.toUpperCase())
                    }
                    maxLength={8}
                    disabled={busy}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={!/^[A-F0-9]{8}$/.test(code) || busy}
                  >
                    Connect
                  </Button>
                </form>
              )}
              {!choosing && (
                <section
                  className="pl-selection-panel"
                  data-dragging={dropActive}
                >
                  <div className="pl-selection-preview">
                    {selected ? (
                      <ItemPreview item={selected} />
                    ) : (
                      <Icon name="folder" size={24} />
                    )}
                  </div>
                  <div className="pl-selection-description">
                    <strong>
                      {selected
                        ? selectedCount > 1
                          ? `${selectedCount} layers selected`
                          : selected.name
                        : "Add to library"}
                    </strong>
                    <span>
                      {selected
                        ? selectedCount > 1
                          ? "Selected in Figma"
                          : `${kindLabels[selected.kind]} · ${selected.detail}`
                        : "Select a layer in Figma, or drop a PNG or JPEG here."}
                    </span>
                    {!selected && (
                      <small>
                        Image files are also placed on the Figma canvas.
                      </small>
                    )}
                  </div>
                  <Button
                    variant="primary"
                    disabled={
                      busy ||
                      !selection.length ||
                      selectedCount > selection.length
                    }
                    onClick={addSelection}
                  >
                    {selected
                      ? `Add ${selectedCount > 1 ? "selection" : kindLabels[selected.kind].toLowerCase()}`
                      : "Add selection"}
                  </Button>
                </section>
              )}
              {localError && (
                <p role="alert" className="pl-error">
                  {localError}
                </p>
              )}
              {choosing ? (
                <section
                  aria-label="Choose styles and variables"
                  className="pl-curated-options"
                >
                  <p>Select the local styles and variables to include.</p>
                  {available.length === 0 && (
                    <p>No local styles or variables in this file.</p>
                  )}
                  {available.map((item) => (
                    <label key={item.id} className="pl-curated-option">
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={items.some((entry) => entry.id === item.id)}
                        onChange={() =>
                          send({
                            type: "curated-toggle",
                            id: item.id,
                            category:
                              item.kind === "variable" ? "variable" : "style",
                          })
                        }
                      />
                      <span>
                        {item.name}
                        <small>
                          {kindLabels[item.kind]} · {item.group}
                        </small>
                      </span>
                    </label>
                  ))}
                </section>
              ) : (
                <>
                  <div className="pl-plugin-search">
                    <Input
                      id="curated-search"
                      label="Search library"
                      type="search"
                      placeholder="Search this library"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </div>
                  {shown.length ? (
                    <div className="pl-plugin-grid">
                      {shown.map((item) => (
                        <ContextMenuPrimitive.Root key={item.id}>
                          <ContextMenuPrimitive.Trigger asChild>
                            <article
                              className="pl-curated-card"
                              tabIndex={0}
                              draggable={[
                                "asset",
                                "image",
                                "component",
                              ].includes(item.kind)}
                              onDragStart={(event) => {
                                event.dataTransfer.setData(
                                  "text/plain",
                                  item.name,
                                );
                                event.dataTransfer.setData(
                                  "application/x-pluck-card",
                                  item.id,
                                );
                              }}
                              onDragEnd={(event) => {
                                if (
                                  event.clientX >= 0 &&
                                  event.clientY >= 0 &&
                                  event.clientX <= window.innerWidth &&
                                  event.clientY <= window.innerHeight
                                )
                                  return;
                                parent.postMessage(
                                  {
                                    pluginDrop: {
                                      clientX: event.clientX,
                                      clientY: event.clientY,
                                      items: [
                                        {
                                          type: "application/x-pluck-node",
                                          data: item.id,
                                        },
                                      ],
                                    },
                                  },
                                  "*",
                                );
                              }}
                            >
                              <div className="pl-library-preview">
                                <ItemPreview item={item} />
                              </div>
                              <strong title={item.name}>{item.name}</strong>
                              <small>
                                {kindLabels[item.kind]}
                                {item.group ? ` · ${item.group}` : ""}
                              </small>
                              <div className="pl-curated-card-actions">
                                {["asset", "image", "component"].includes(
                                  item.kind,
                                ) && (
                                  <Button
                                    size="sm"
                                    disabled={busy}
                                    onClick={() =>
                                      send({
                                        type: "curated-insert",
                                        id: item.id,
                                      })
                                    }
                                  >
                                    Insert
                                  </Button>
                                )}
                                <ItemEditDialog
                                  item={item}
                                  categories={categories}
                                  busy={busy}
                                  send={send}
                                />
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={busy}
                                  aria-label={`Remove ${item.name}`}
                                  onClick={() =>
                                    send({
                                      type: "curated-remove",
                                      id: item.id,
                                    })
                                  }
                                >
                                  Remove
                                </Button>
                              </div>
                            </article>
                          </ContextMenuPrimitive.Trigger>
                          <ContextMenuPrimitive.Portal>
                            <ContextMenuPrimitive.Content
                              className="pl-context-menu"
                              aria-label={`Actions for ${item.name}`}
                            >
                              <ContextMenuPrimitive.Label className="pl-context-label">
                                Add to projects
                              </ContextMenuPrimitive.Label>
                              {categories.length === 0 && (
                                <div className="pl-context-empty">
                                  Create a project in the sidebar
                                </div>
                              )}
                              {categories.map((value) => {
                                const current =
                                  item.projects ??
                                  (item.collection ? [item.collection] : []);
                                return (
                                  <ContextMenuPrimitive.CheckboxItem
                                    key={value}
                                    className="pl-context-item"
                                    checked={current.includes(value)}
                                    disabled={busy}
                                    onSelect={(event) => event.preventDefault()}
                                    onCheckedChange={(checked) =>
                                      send({
                                        type: "curated-update",
                                        id: item.id,
                                        projects: checked
                                          ? [...current, value]
                                          : current.filter(
                                              (project) => project !== value,
                                            ),
                                      })
                                    }
                                  >
                                    <span className="pl-context-check">
                                      <ContextMenuPrimitive.ItemIndicator>
                                        ✓
                                      </ContextMenuPrimitive.ItemIndicator>
                                    </span>
                                    <span>{value}</span>
                                  </ContextMenuPrimitive.CheckboxItem>
                                );
                              })}
                              <ContextMenuPrimitive.Separator className="pl-context-separator" />
                              {["asset", "image", "component"].includes(
                                item.kind,
                              ) && (
                                <ContextMenuPrimitive.Item
                                  className="pl-context-item"
                                  disabled={busy}
                                  onSelect={() =>
                                    send({
                                      type: "curated-insert",
                                      id: item.id,
                                    })
                                  }
                                >
                                  Insert into Figma
                                </ContextMenuPrimitive.Item>
                              )}
                              <ContextMenuPrimitive.Item
                                className="pl-context-item pl-context-danger"
                                disabled={busy}
                                onSelect={() =>
                                  send({ type: "curated-remove", id: item.id })
                                }
                              >
                                Remove from library
                              </ContextMenuPrimitive.Item>
                            </ContextMenuPrimitive.Content>
                          </ContextMenuPrimitive.Portal>
                        </ContextMenuPrimitive.Root>
                      ))}
                    </div>
                  ) : (
                    <div className="pl-curated-empty">
                      <Mark name="folder" />
                      <p>
                        {items.length
                          ? "No items match this view."
                          : "Your library is empty. Select something in Figma to add it."}
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
          <footer className="pl-plugin-status">
            <span
              className={error || localError ? "pl-error" : ""}
              role={error || localError ? "alert" : "status"}
            >
              {localError ||
                message ||
                (paired ? "Ready to sync" : "Connect to sync")}
            </span>
            <span>{items.length} items</span>
          </footer>
        </>
      )}
    </main>
  );
}

function CategoryDialog({
  categories,
  busy,
  send,
}: {
  categories: string[];
  busy: boolean;
  send: (command: PluginCommand) => void;
}) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState("");
  return (
    <Dialog
      trigger={
        <Button variant="ghost" size="sm" aria-label="Manage projects">
          +
        </Button>
      }
      title="Projects"
      description="Organize this library into projects."
    >
      <div className="pl-sync-stack">
        <Input
          id="new-category"
          label={editing ? "Rename project" : "New project"}
          value={name}
          maxLength={100}
          onChange={(event) => setName(event.target.value)}
        />
        <div className="pl-library-actions">
          <Button
            variant="primary"
            disabled={busy || !name.trim()}
            onClick={() => {
              send(
                editing
                  ? {
                      type: "category-rename",
                      previous: editing,
                      name: name.trim(),
                    }
                  : { type: "category-create", name: name.trim() },
              );
              setName("");
              setEditing("");
            }}
          >
            {editing ? "Save name" : "Create project"}
          </Button>
          {editing && (
            <Button
              variant="ghost"
              onClick={() => {
                setEditing("");
                setName("");
              }}
            >
              Cancel
            </Button>
          )}
        </div>
        {categories.map((value) => (
          <div key={value} className="pl-category-row">
            <span>{value}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setEditing(value);
                setName(value);
              }}
            >
              Rename
            </Button>
          </div>
        ))}
      </div>
    </Dialog>
  );
}

function ItemEditDialog({
  item,
  categories,
  busy,
  send,
}: {
  item: LibraryItem;
  categories: string[];
  busy: boolean;
  send: (command: PluginCommand) => void;
}) {
  const [name, setName] = useState(item.name);
  const [projects, setProjects] = useState<string[]>(
    item.projects ?? (item.collection ? [item.collection] : []),
  );
  return (
    <Dialog
      trigger={
        <Button
          variant="ghost"
          size="sm"
          data-edit-projects
          onClick={() => {
            setName(item.name);
            setProjects(
              item.projects ?? (item.collection ? [item.collection] : []),
            );
          }}
        >
          Edit
        </Button>
      }
      title="Edit library item"
      description="Change how this item appears in Pluck."
    >
      <div className="pl-sync-stack">
        <Input
          id={`item-name-${item.id}`}
          label="Name"
          value={name}
          maxLength={300}
          onChange={(event) => setName(event.target.value)}
        />
        <fieldset className="pl-curated-options">
          <legend>Projects</legend>
          {categories.length === 0 && <p>Create a project first.</p>}
          {categories.map((value) => (
            <label key={value} className="pl-curated-option">
              <input
                type="checkbox"
                checked={projects.includes(value)}
                onChange={() =>
                  setProjects((current) =>
                    current.includes(value)
                      ? current.filter((entry) => entry !== value)
                      : [...current, value],
                  )
                }
              />
              {value}
            </label>
          ))}
        </fieldset>
        <div className="pl-library-actions">
          <DialogPrimitive.Close asChild>
            <Button
              variant="primary"
              disabled={busy || !name.trim()}
              onClick={() =>
                send({
                  type: "curated-update",
                  id: item.id,
                  name: name.trim(),
                  projects,
                })
              }
            >
              Save changes
            </Button>
          </DialogPrimitive.Close>
          <DialogPrimitive.Close asChild>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => send({ type: "curated-remove", id: item.id })}
            >
              Remove from library
            </Button>
          </DialogPrimitive.Close>
        </div>
      </div>
    </Dialog>
  );
}

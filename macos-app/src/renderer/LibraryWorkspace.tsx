import {
  APP_NAME,
  kindLabels,
  type DesktopLibrary,
  type LibraryItem,
  type LibraryState,
  type PairTicket,
} from "../shared";
import { useEffect, useMemo, useState } from "react";
import { Icon } from "./icons";
import { Button, Dialog, Input } from "./ui";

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
  { name: "All items", kinds: [] as string[] },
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
            description="Pair the Pluck development plugin with this Mac app. Open the plugin from a Figma Design file."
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

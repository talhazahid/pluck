import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { accent } from "@pluck/tokens";
import type {
  DesktopLibrary,
  LibraryState,
  PluginMessage,
} from "@pluck/shared";
import {
  CuratedPanel,
  FigmaSyncPanel,
  LibraryWorkspace,
  ThumbnailSizeControl,
} from "./library";
import "./library.css";

export default {
  title: "Library/Local sync",
  parameters: { layout: "fullscreen" },
} satisfies Meta;
type Story = StoryObj;
const now = "2026-12-03T09:00:00.000Z";
const thumbnail = (fill: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><circle cx="48" cy="48" r="32" fill="${fill}"/></svg>`,
  )}`;
const demo: LibraryState = {
  profile: { name: "Design reviewer" },
  pluginOnline: true,
  bridgeError: null,
  sources: [
    {
      syncedAt: now,
      snapshot: {
        version: 1,
        source: { key: "DesignLibrary2026", name: "Brand library" },
        items: [
          {
            id: "1:1",
            nodeId: "1:1",
            name: "Primary button",
            kind: "component",
            group: "Components / Actions",
            collection: "Components",
            detail: "120 × 32 px",
            thumbnail: thumbnail("black"),
          },
          {
            id: "2:1",
            nodeId: "2:1",
            name: "Owl mark",
            kind: "asset",
            group: "Brand",
            collection: "Brand",
            detail: "48 × 48 px",
            thumbnail: thumbnail("white"),
          },
          {
            id: "style:paint",
            name: "Accent",
            kind: "paint",
            group: "Local styles / Brand",
            detail: accent[600],
          },
          {
            id: "variable:1",
            name: "Spacing / 4",
            kind: "variable",
            group: "Foundation",
            detail: "Default: 16",
          },
        ],
      },
    },
  ],
};
const storyApi: DesktopLibrary = {
  state: async () => demo,
  pair: async () => ({ code: "2F71C8A0", expiresAt: now }),
  onChange: () => () => {},
  disconnect: async () => {},
  importSnapshot: async () => null,
  openFigma: async () => {},
  dragAsset: () => null,
};
const emptyApi: DesktopLibrary = {
  ...storyApi,
  state: async () => ({
    profile: null,
    pluginOnline: false,
    sources: [],
    bridgeError: null,
  }),
};
export const DesktopEmpty: Story = {
  render: () => <LibraryWorkspace api={emptyApi} />,
};
export const DesktopSynced: Story = {
  render: () => <LibraryWorkspace api={storyApi} />,
};
export const DesktopOffline: Story = {
  render: () => (
    <LibraryWorkspace
      api={{
        ...storyApi,
        state: async () => ({ ...demo, pluginOnline: false }),
      }}
    />
  ),
};
function SliderStory() {
  const [value, setValue] = useState(3);
  return <ThumbnailSizeControl value={value} onChange={setValue} />;
}
export const ThumbnailSize: Story = { render: () => <SliderStory /> };
const info: Extract<PluginMessage, { type: "file" }> = {
  type: "file",
  name: "Brand library",
  pages: [
    { id: "1:1", name: "Foundations" },
    { id: "1:2", name: "Components" },
  ],
  currentPage: "1:1",
  paired: false,
};
function PanelStory() {
  const [paired, setPaired] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <FigmaSyncPanel
      info={info}
      paired={paired}
      busy={false}
      message={message}
      error={false}
      canDownload={false}
      onSave={() => {}}
      send={(command) => {
        if (command.type === "pair") setPaired(true);
        setMessage(
          command.type === "pair"
            ? "Connected as Design reviewer."
            : "Selection prepared.",
        );
      }}
    />
  );
}
export const FigmaPanel: Story = { render: () => <PanelStory /> };

function CuratedLibraryStory() {
  const [items, setItems] = useState(demo.sources[0].snapshot.items);
  return (
    <CuratedPanel
      info={info}
      paired
      busy={false}
      message=""
      error={false}
      items={items}
      available={demo.sources[0].snapshot.items.filter(
        (item) => item.kind === "paint" || item.kind === "variable",
      )}
      selectedCount={1}
      selection={[demo.sources[0].snapshot.items[0]]}
      categories={["Icons", "Product"]}
      send={(command) => {
        if (command.type === "curated-update" && command.projects)
          setItems((current) =>
            current.map((item) =>
              item.id === command.id
                ? { ...item, projects: command.projects }
                : item,
            ),
          );
      }}
    />
  );
}
export const CuratedLibrary: Story = { render: () => <CuratedLibraryStory /> };

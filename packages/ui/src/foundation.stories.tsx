import type { Meta, StoryObj } from "@storybook/react-vite";
import { Icon } from "@pluck/icons";
import { useState } from "react";
import {
  AssetTile,
  Button,
  Dialog,
  Input,
  Toast,
  ToastProvider,
  ToastViewport,
  Tooltip,
} from "./index";

export default {
  title: "Foundation/Components",
  parameters: { layout: "centered" },
} satisfies Meta;
type Story = StoryObj;

export const Buttons: Story = {
  render: () => (
    <>
      <Button variant="primary">Add source</Button>{" "}
      <Button variant="secondary">Cancel</Button>{" "}
      <Button variant="ghost" size="sm">
        Details
      </Button>{" "}
      <Button variant="danger" size="lg">
        Remove source
      </Button>{" "}
      <Button disabled>Unavailable</Button> <Button loading>Indexing</Button>
    </>
  ),
};

export const Inputs: Story = {
  render: () => (
    <>
      <Input
        id="valid-url"
        label="Figma URL"
        type="url"
        placeholder="Paste a file URL"
      />
      <Input
        id="invalid-url"
        label="Invalid URL"
        defaultValue="invalid"
        error="Enter a Figma file URL."
      />
      <Input id="disabled-url" label="Disabled URL" disabled />
    </>
  ),
};

export const DialogExample: Story = {
  name: "Dialog",
  render: () => (
    <Dialog
      trigger={<Button>Add source</Button>}
      title="Add a Figma source"
      description="Paste the URL of a Figma design file."
    >
      <Input id="source-url" label="Figma URL" type="url" />
    </Dialog>
  ),
};

function ToastExample() {
  const [toast, setToast] = useState<
    "neutral" | "success" | "warning" | "danger"
  >("success");
  const [open, setOpen] = useState(false);
  const content = {
    neutral: {
      title: "Library refreshed",
      description: "The library is up to date.",
    },
    success: {
      title: "Source added",
      description: "Your library is ready to browse.",
    },
    warning: {
      title: "Needs connection",
      description: "Connect to export this asset.",
    },
    danger: {
      title: "Sync failed",
      description: "Retry when Figma is available.",
    },
  };
  return (
    <ToastProvider>
      {(["neutral", "success", "warning", "danger"] as const).map((tone) => (
        <Button
          key={tone}
          onClick={() => {
            setToast(tone);
            setOpen(true);
          }}
        >
          {content[tone].title}
        </Button>
      ))}
      <Toast
        {...content[toast]}
        tone={toast}
        open={open}
        onOpenChange={setOpen}
      />
      <ToastViewport />
    </ToastProvider>
  );
}

export const Toasts: Story = { render: () => <ToastExample /> };

export const TooltipExample: Story = {
  name: "Tooltip",
  render: () => (
    <Tooltip label="Reveal in Figma">
      <Button aria-label="Open source">
        <Icon name="folder" />
      </Button>
    </Tooltip>
  ),
};

function TileExample() {
  const [selected, setSelected] = useState(false);
  const [favourite, setFavourite] = useState(false);
  return (
    <>
      <AssetTile
        name="Navigation icon"
        meta="24 × 24 · SVG-ready"
        selected={selected}
        favourite={favourite}
        onSelect={() => setSelected(!selected)}
        onFavourite={() => setFavourite(!favourite)}
      >
        <Icon name="layers" size={24} />
      </AssetTile>
      <AssetTile name="Loading preview" meta="24 × 24" loading />
    </>
  );
}
export const AssetTiles: Story = { render: () => <TileExample /> };

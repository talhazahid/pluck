import { z } from "zod";

export const SYNC_PORT = 43127;
export const SYNC_HOST = "127.0.0.1";
export const SYNC_ORIGIN = `http://localhost:${SYNC_PORT}`;
export const MAX_SNAPSHOT_BYTES = 12 * 1024 * 1024;
export const MAX_ITEMS = 5000;

export const kinds = [
  "component",
  "asset",
  "image",
  "paint",
  "text",
  "effect",
  "grid",
  "variable",
  "linked-variable",
] as const;
export const kindLabels: Record<(typeof kinds)[number], string> = {
  component: "Component",
  asset: "Asset",
  image: "Image",
  paint: "Color style",
  text: "Text style",
  effect: "Effect style",
  grid: "Grid style",
  variable: "Variable",
  "linked-variable": "Linked variable",
};
const name = z.string().trim().min(1).max(300);
const key = z.string().regex(/^[a-zA-Z0-9]{6,64}$/);
const nodeId = z.string().min(1).max(160);
export const profileSchema = z.object({ name });
export const pairCodeSchema = z
  .string()
  .regex(/^[A-Fa-f0-9]{8}$/)
  .transform((code) => code.toUpperCase());
export const tokenSchema = z.string().regex(/^[a-zA-Z0-9_-]{43}$/);
export const pairInputSchema = z.object({
  code: pairCodeSchema,
  profile: profileSchema,
});
export const pairOutputSchema = z.object({ token: tokenSchema });
export const heartbeatOutputSchema = z.object({
  instance: z.string().regex(/^[a-f0-9]{32}$/),
});
export const syncOutputSchema = z.object({
  count: z.number().int().nonnegative(),
  syncedAt: z.iso.datetime(),
});
export const syncErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
export const thumbnailSchema = z
  .string()
  .max(96_000)
  .regex(/^data:image\/png;base64,[a-zA-Z0-9+/]+={0,2}$/);
export const exportFileSchema = z.object({
  format: z.enum(["png", "jpg", "webp", "gif", "svg"]),
  data: z
    .string()
    .min(4)
    .max(8_000_000)
    .regex(/^[a-zA-Z0-9+/]+={0,2}$/),
});

export const itemSchema = z.object({
  id: nodeId,
  name,
  kind: z.enum(kinds),
  group: z.string().max(300),
  collection: z.string().max(100).optional(),
  projects: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
  detail: z.string().max(1600),
  description: z.string().max(2000).optional(),
  thumbnail: thumbnailSchema.optional(),
  exportFile: exportFileSchema.optional(),
  nodeId: z
    .string()
    .regex(/^[0-9]+:[0-9]+$/)
    .optional(),
});
export const snapshotSchema = z
  .object({
    version: z.literal(1),
    source: z.object({ key, name, local: z.boolean().optional() }),
    projects: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
    items: z.array(itemSchema).max(MAX_ITEMS),
  })
  .refine(
    (snapshot) =>
      new Set(snapshot.items.map((item) => item.id)).size ===
      snapshot.items.length,
    {
      message: "Each library item must have a unique identifier.",
    },
  );
export const storedSourceSchema = z.object({
  snapshot: snapshotSchema,
  syncedAt: z.iso.datetime(),
});
export const libraryStateSchema = z.object({
  profile: profileSchema.nullable(),
  pluginOnline: z.boolean().default(false),
  sources: z.array(storedSourceSchema),
  bridgeError: z.string().nullable(),
});
export const pairTicketSchema = z.object({
  code: pairCodeSchema,
  expiresAt: z.iso.datetime(),
});
export const openFigmaSchema = z.object({
  key,
  nodeId: itemSchema.shape.nodeId,
});
export const dragAssetSchema = z.object({ sourceKey: key, itemId: nodeId });
export const pluginCommandSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("compression-result"),
    id: z.number().int().nonnegative(),
    data: z
      .string()
      .max(8_000_000)
      .regex(/^[a-zA-Z0-9+/]+={0,2}$/)
      .nullable(),
  }),
  z.object({ type: z.literal("ready") }),
  z.object({ type: z.literal("heartbeat") }),
  z.object({ type: z.literal("pair"), code: pairCodeSchema }),
  z.object({ type: z.literal("curated-refresh") }),
  z.object({
    type: z.literal("curated-add-selection"),
    category: z.enum(["asset", "image", "component"]),
    ids: z.array(nodeId).max(100).optional(),
  }),
  z.object({
    type: z.literal("curated-toggle"),
    id: nodeId,
    category: z.enum(["style", "variable"]),
  }),
  z.object({ type: z.literal("curated-remove"), id: nodeId }),
  z.object({ type: z.literal("curated-insert"), id: nodeId }),
  z.object({
    type: z.literal("curated-update"),
    id: nodeId,
    name: name.optional(),
    group: z.string().trim().max(100).optional(),
    projects: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
  }),
  z.object({
    type: z.literal("category-create"),
    name: z.string().trim().min(1).max(100),
  }),
  z.object({
    type: z.literal("category-rename"),
    previous: z.string().trim().min(1).max(100),
    name: z.string().trim().min(1).max(100),
  }),
  z.object({
    type: z.literal("image-file"),
    name: name,
    data: z
      .string()
      .max(7_000_000)
      .regex(/^data:image\/(png|jpeg);base64,[a-zA-Z0-9+/]+={0,2}$/),
  }),
  z.object({
    type: z.literal("sync"),
    pageIds: z.array(nodeId).max(1000),
    includeStyles: z.boolean(),
    includeVariables: z.boolean(),
    includeLinked: z.boolean(),
    destination: z.enum(["desktop", "download"]),
  }),
]);
export const pluginMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("compress-image"),
    id: z.number().int().nonnegative(),
    format: z.enum(["png", "jpg", "webp"]),
    data: z
      .string()
      .max(30_000_000)
      .regex(/^[a-zA-Z0-9+/]+={0,2}$/),
  }),
  z.object({
    type: z.literal("file"),
    name,
    pages: z.array(z.object({ id: nodeId, name })).max(1000),
    currentPage: nodeId,
    paired: z.boolean(),
  }),
  z.object({ type: z.literal("paired"), profile: profileSchema }),
  z.object({
    type: z.literal("sync-status"),
    status: z.enum(["waiting", "connected", "syncing", "synced"]),
  }),
  z.object({
    type: z.literal("curated"),
    selectedCount: z.number(),
    items: z.array(itemSchema),
    available: z.array(itemSchema),
    categories: z.array(z.string()).optional(),
    paired: z.boolean(),
  }),
  z.object({
    type: z.literal("selection"),
    items: z.array(itemSchema).max(100),
    total: z.number().int().nonnegative(),
  }),
  z.object({ type: z.literal("progress"), message: z.string() }),
  z.object({
    type: z.literal("synced"),
    count: z.number(),
    previews: z.number(),
  }),
  z.object({ type: z.literal("download"), snapshot: snapshotSchema }),
  z.object({
    type: z.literal("error"),
    message: z.string(),
    disconnected: z.boolean().optional(),
  }),
]);

export function figmaKey(input: string): string | null {
  try {
    const url = new URL(input.trim());
    if (
      url.protocol !== "https:" ||
      !["figma.com", "www.figma.com"].includes(url.host)
    )
      return null;
    const [, kind, fileKey, branch, branchKey] = url.pathname.split("/");
    if (kind !== "design" && kind !== "file") return null;
    const parsed = key.safeParse(branch === "branch" ? branchKey : fileKey);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
export function figmaLink(params: z.infer<typeof openFigmaSchema>) {
  const url = new URL(`https://www.figma.com/design/${params.key}`);
  if (params.nodeId)
    url.searchParams.set("node-id", params.nodeId.replace(":", "-"));
  return url.href;
}

export type LibraryItem = z.infer<typeof itemSchema>;
export type LibrarySnapshot = z.infer<typeof snapshotSchema>;
export type LibraryState = z.infer<typeof libraryStateSchema>;
export type StoredSource = z.infer<typeof storedSourceSchema>;
export type PairTicket = z.infer<typeof pairTicketSchema>;
export type PluginCommand = z.infer<typeof pluginCommandSchema>;
export type PluginMessage = z.infer<typeof pluginMessageSchema>;
export type SyncResult = z.infer<typeof syncOutputSchema>;
export interface DesktopLibrary {
  state(): Promise<LibraryState>;
  pair(): Promise<PairTicket>;
  disconnect(): Promise<void>;
  importSnapshot(): Promise<SyncResult | null>;
  openFigma(params: z.infer<typeof openFigmaSchema>): Promise<void>;
  dragAsset(params: z.infer<typeof dragAssetSchema>): string | null;
  onChange(callback: (state: LibraryState) => void): () => void;
}

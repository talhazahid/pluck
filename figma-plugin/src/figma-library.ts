import {
  MAX_ITEMS,
  MAX_SNAPSHOT_BYTES,
  snapshotSchema,
  type LibraryItem,
  type LibrarySnapshot,
  type PluginCommand,
} from "@pluck/shared";

type Selection = Extract<PluginCommand, { type: "sync" }>;
const clipped = (value: string, length = 300) => value.trim().slice(0, length);
const visible = (node: SceneNode) =>
  node.visible && !/^[_.]/.test(node.name.trim());
const label = (value: string, fallback: string) => clipped(value) || fallback;

function sourceKey(): string {
  const stored = figma.root.getPluginData("pluckSourceId");
  if (/^local[a-z0-9]{20,60}$/.test(stored)) return stored;
  const id =
    "local" +
    Array.from({ length: 4 }, () =>
      Math.random().toString(36).slice(2, 12).padEnd(10, "0"),
    ).join("");
  try {
    figma.root.setPluginData("pluckSourceId", id);
  } catch {
    throw new Error(
      "Pluck needs edit access to remember this file. Open an editable copy and try again.",
    );
  }
  return id;
}

function color(value: RGB | RGBA) {
  return (
    "#" +
    [value.r, value.g, value.b]
      .map((channel) =>
        Math.round(channel * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
      .toUpperCase()
  );
}

function formatVariable(
  value: VariableValue,
  aliases: Map<string, string>,
): string {
  if (typeof value !== "object") return String(value);
  if ("r" in value)
    return (
      color(value) +
      ("a" in value && value.a < 1 ? ` / ${Math.round(value.a * 100)}%` : "")
    );
  if ("id" in value) return `↗ ${aliases.get(value.id) ?? "Variable alias"}`;
  return JSON.stringify(value);
}

function styleItem(style: BaseStyle): LibraryItem {
  let kind: LibraryItem["kind"];
  let detail: string;
  switch (style.type) {
    case "PAINT": {
      kind = "paint";
      detail = (style as PaintStyle).paints
        .map((paint) =>
          paint.type === "SOLID"
            ? color(paint.color) +
              (paint.opacity !== undefined && paint.opacity < 1
                ? ` / ${Math.round(paint.opacity * 100)}%`
                : "")
            : paint.type.replaceAll("_", " ").toLowerCase(),
        )
        .join(" · ");
      break;
    }
    case "TEXT": {
      kind = "text";
      const text = style as TextStyle;
      detail = `${text.fontName.family} · ${text.fontName.style} · ${text.fontSize} px`;
      break;
    }
    case "EFFECT": {
      kind = "effect";
      detail = (style as EffectStyle).effects
        .map(
          (effect) =>
            effect.type.replaceAll("_", " ").toLowerCase() +
            ("radius" in effect ? ` · ${effect.radius} px` : ""),
        )
        .join(" · ");
      break;
    }
    case "GRID": {
      kind = "grid";
      detail = (style as GridStyle).layoutGrids
        .map((grid) =>
          grid.pattern === "GRID"
            ? `Grid · ${grid.sectionSize} px`
            : `${grid.count} ${grid.pattern.toLowerCase()}`,
        )
        .join(" · ");
      break;
    }
    case "CUSTOM_ANIMATION":
      kind = "effect";
      detail = "Custom animation";
  }
  const path = style.name.split("/");
  return {
    id: `style:${style.id}`,
    name: label(path.pop() ?? "", "Untitled style"),
    kind,
    group: clipped(
      [style.remote ? "Linked styles in use" : "Local styles", ...path].join(
        " / ",
      ),
    ),
    detail: clipped(detail, 1600),
    description: clipped(style.description, 2000),
  };
}

function addStyleReferences(node: SceneNode, references: Set<string>) {
  for (const key of [
    "fillStyleId",
    "strokeStyleId",
    "textStyleId",
    "effectStyleId",
    "gridStyleId",
  ] as const) {
    const value = (node as unknown as Record<string, unknown>)[key];
    if (typeof value === "string" && value) references.add(value);
  }
}

async function artwork(node: SceneNode) {
  if (!("width" in node) || !("exportAsync" in node)) return undefined;
  const longestSide = Math.max(node.width, node.height);
  if (!longestSide) return undefined;
  try {
    for (const size of [144, 96, 64]) {
      const bytes = await node.exportAsync({
        format: "PNG",
        constraint: { type: "SCALE", value: Math.min(4, size / longestSide) },
      });
      if (bytes.length && bytes.length <= 50_000)
        return `data:image/png;base64,${figma.base64Encode(bytes)}`;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

let compressImage:
  | ((
      format: "png" | "jpg" | "webp",
      bytes: Uint8Array,
    ) => Promise<string | null>)
  | undefined;
export function setImageCompressor(compressor: typeof compressImage) {
  compressImage = compressor;
}

function containsVectorWithoutRaster(root: SceneNode) {
  const pending: SceneNode[] = [root];
  let containsVector = false;
  let visited = 0;
  while (pending.length) {
    const node = pending.pop()!;
    if (++visited > 5000) return false;
    if (
      [
        "VECTOR",
        "BOOLEAN_OPERATION",
        "LINE",
        "STAR",
        "POLYGON",
        "ELLIPSE",
      ].includes(node.type)
    )
      containsVector = true;
    for (const property of ["fills", "strokes"] as const) {
      if (!(property in node)) continue;
      const paints = (node as unknown as Record<string, unknown>)[property];
      if (!Array.isArray(paints)) return false;
      if (
        paints.some((paint) => paint.type === "IMAGE" || paint.type === "VIDEO")
      )
        return false;
    }
    if ("children" in node) pending.push(...node.children);
  }
  return containsVector;
}

// Export bytes are separate from the small previews used by the grid.
async function exportArtwork(
  node: SceneNode,
): Promise<LibraryItem["exportFile"]> {
  if (!("exportAsync" in node)) return undefined;
  try {
    const paints = "fills" in node ? node.fills : undefined;
    const imagePaint =
      Array.isArray(paints) && paints.length === 1 && paints[0].type === "IMAGE"
        ? paints[0]
        : undefined;
    if (imagePaint && imagePaint.imageHash) {
      const image = figma.getImageByHash(imagePaint.imageHash);
      if (image) {
        const bytes = await image.getBytesAsync();
        const format =
          bytes[0] === 0x89 && bytes[1] === 0x50
            ? "png"
            : bytes[0] === 0xff && bytes[1] === 0xd8
              ? "jpg"
              : bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46
                ? "gif"
                : bytes[0] === 0x52 &&
                    bytes[1] === 0x49 &&
                    bytes[2] === 0x46 &&
                    bytes[3] === 0x46 &&
                    bytes[8] === 0x57 &&
                    bytes[9] === 0x45 &&
                    bytes[10] === 0x42 &&
                    bytes[11] === 0x50
                  ? "webp"
                  : undefined;
        if (format && bytes.length <= 6_000_000)
          return { format, data: figma.base64Encode(bytes) };
        if (
          format &&
          format !== "gif" &&
          bytes.length <= 22_500_000 &&
          compressImage
        ) {
          const data = await compressImage(format, bytes);
          if (data) return { format, data };
        }
        return undefined;
      }
    }
    const svg =
      containsVectorWithoutRaster(node) ||
      ("exportSettings" in node &&
        node.exportSettings.some((setting) => setting.format === "SVG"));
    const bytes = await node.exportAsync(
      svg
        ? { format: "SVG" }
        : { format: "PNG", constraint: { type: "SCALE", value: 1 } },
    );
    if (!bytes.length || bytes.length > 6_000_000) return undefined;
    return {
      format: svg ? ("svg" as const) : ("png" as const),
      data: figma.base64Encode(bytes),
    };
  } catch {
    return undefined;
  }
}

export async function previewSelection(
  nodes: readonly SceneNode[],
): Promise<LibraryItem[]> {
  return Promise.all(
    nodes.slice(0, 100).map(async (node) => {
      const paints = "fills" in node ? node.fills : undefined;
      const image =
        Array.isArray(paints) && paints.some((paint) => paint.type === "IMAGE");
      const kind =
        node.type === "COMPONENT" || node.type === "COMPONENT_SET"
          ? "component"
          : image
            ? "image"
            : "asset";
      const preview =
        node.type === "COMPONENT_SET" ? node.defaultVariant : node;
      return {
        id: node.id,
        name: label(node.name, "Untitled layer"),
        kind,
        group: clipped(figma.currentPage.name),
        detail: `${Math.round(node.width)} × ${Math.round(node.height)} px`,
        thumbnail: await artwork(preview),
      };
    }),
  );
}

async function localVariables(): Promise<LibraryItem[]> {
  const [collections, variables] = await Promise.all([
    figma.variables.getLocalVariableCollectionsAsync(),
    figma.variables.getLocalVariablesAsync(),
  ]);
  const collectionById = new Map(
    collections.map((collection) => [collection.id, collection]),
  );
  const aliases = new Map(
    variables.map((variable) => [variable.id, variable.name]),
  );
  return variables.map((variable) => {
    const collection = collectionById.get(variable.variableCollectionId);
    const detail = Object.entries(variable.valuesByMode)
      .map(
        ([mode, value]) =>
          `${collection?.modes.find((item) => item.modeId === mode)?.name ?? "Value"}: ${formatVariable(value, aliases)}`,
      )
      .join(" · ");
    return {
      id: variable.id,
      name: label(variable.name, "Untitled variable"),
      kind: "variable",
      group: label(collection?.name ?? "", "Local variables"),
      detail: clipped(detail, 1600),
      description: clipped(variable.description, 2000),
    };
  });
}

async function linkedVariables(): Promise<LibraryItem[]> {
  const collections =
    await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync();
  const items: LibraryItem[] = [];
  for (const collection of collections) {
    const variables =
      await figma.teamLibrary.getVariablesInLibraryCollectionAsync(
        collection.key,
      );
    for (const variable of variables) {
      items.push({
        id: `linked:${variable.key}`,
        kind: "linked-variable",
        name: label(variable.name, "Untitled variable"),
        group: clipped(`${collection.libraryName} / ${collection.name}`),
        detail: variable.resolvedType.toLowerCase(),
      });
    }
  }
  return items;
}

export async function collectLibrary(
  selection: Selection,
  progress: (text: string) => void,
): Promise<LibrarySnapshot> {
  const items: LibraryItem[] = [];
  const candidates: { node: SceneNode; item: LibraryItem }[] = [];
  const references = new Set<string>();
  const selectedPages = new Set(selection.pageIds);
  for (const page of figma.root.children) {
    if (!selectedPages.has(page.id)) continue;
    progress(`Reading ${page.name}…`);
    await page.loadAsync();
    const visit = (node: SceneNode, groups: string[], top: boolean) => {
      if (!visible(node)) return;
      if (selection.includeStyles) addStyleReferences(node, references);
      const component =
        node.type === "COMPONENT" || node.type === "COMPONENT_SET";
      const asset =
        top &&
        ["FRAME", "GROUP", "INSTANCE", "VECTOR", "BOOLEAN_OPERATION"].includes(
          node.type,
        );
      if (component || asset) {
        const dimensions =
          "width" in node
            ? `${Math.round(node.width)} × ${Math.round(node.height)} px`
            : "";
        const item: LibraryItem = {
          id: node.id,
          nodeId: /^\d+:\d+$/.test(node.id) ? node.id : undefined,
          name: label(node.name, "Untitled layer"),
          kind: component ? "component" : "asset",
          group: clipped(groups.join(" / ")),
          detail: clipped(
            node.type === "COMPONENT_SET"
              ? `${node.children.length} variants · ${dimensions}`
              : dimensions,
          ),
          description:
            "description" in node ? clipped(node.description, 2000) : undefined,
        };
        candidates.push({
          node: node.type === "COMPONENT_SET" ? node.defaultVariant : node,
          item,
        });
        items.push(item);
      }
      if ("children" in node && node.type !== "INSTANCE") {
        const section = node.type === "SECTION";
        const nextGroups = section ? [...groups, node.name] : groups;
        for (const child of node.children) visit(child, nextGroups, section);
      }
    };
    for (const node of page.children) visit(node, [page.name], true);
  }

  if (selection.includeStyles) {
    progress("Reading Figma styles…");
    const styles = (
      await Promise.all([
        figma.getLocalPaintStylesAsync(),
        figma.getLocalTextStylesAsync(),
        figma.getLocalEffectStylesAsync(),
        figma.getLocalGridStylesAsync(),
      ])
    ).flat();
    items.push(...styles.map(styleItem));
    const known = new Set(styles.map((style) => style.id));
    const linkedStyles = await Promise.allSettled(
      [...references]
        .filter((id) => !known.has(id))
        .map((id) => figma.getStyleByIdAsync(id)),
    );
    for (const result of linkedStyles)
      if (result.status === "fulfilled" && result.value)
        items.push(styleItem(result.value));
  }
  if (selection.includeVariables) {
    progress("Reading local variable collections…");
    items.push(...(await localVariables()));
  }
  if (selection.includeLinked) {
    progress("Reading enabled library variable collections…");
    items.push(...(await linkedVariables()));
  }
  const unique = [...new Map(items.map((item) => [item.id, item])).values()];
  if (unique.length > MAX_ITEMS)
    throw new Error(
      `This selection contains more than ${MAX_ITEMS} items. Select fewer pages or categories.`,
    );

  let previewBytes = 0;
  let exportBytes = 0;
  const previewCandidates = candidates.slice(0, 150);
  for (
    let offset = 0;
    offset < previewCandidates.length && previewBytes < 4_000_000;
    offset += 6
  ) {
    progress(
      `Rendering previews · ${Math.min(offset + 6, previewCandidates.length)} / ${previewCandidates.length}`,
    );
    const batch = previewCandidates.slice(offset, offset + 6);
    const previews = await Promise.all(batch.map(({ node }) => artwork(node)));
    previews.forEach((image, index) => {
      if (!image || previewBytes + image.length > 4_000_000) return;
      batch[index].item.thumbnail = image;
      previewBytes += image.length;
    });
    for (const candidate of batch) {
      const file = await exportArtwork(candidate.node);
      if (file && exportBytes + file.data.length <= 8_000_000) {
        candidate.item.exportFile = file;
        exportBytes += file.data.length;
      }
    }
  }

  const snapshot = snapshotSchema.parse({
    version: 1,
    source: {
      key: sourceKey(),
      local: true,
      name: label(figma.root.name, "Untitled design"),
    },
    items: unique,
  });
  if (JSON.stringify(snapshot).length > MAX_SNAPSHOT_BYTES / 3) {
    // Figma does not expose TextEncoder in the plugin sandbox. UTF-8 is at most three bytes per UTF-16 code unit.
    const utf8Length = encodeURIComponent(JSON.stringify(snapshot)).replace(
      /%[0-9A-F]{2}/g,
      "x",
    ).length;
    if (utf8Length > MAX_SNAPSHOT_BYTES)
      throw new Error("This selection is too large. Choose fewer pages.");
  }
  return snapshot;
}

export type CuratedEntry = {
  id: string;
  category: "asset" | "image" | "component" | "style" | "variable";
  name?: string;
  group?: string;
  projects?: string[];
};
const curatedKey = "pluckCuratedItemsV1";

export function readLibrary(): {
  entries: CuratedEntry[];
  categories: string[];
} {
  const raw = figma.root.getPluginData(curatedKey);
  if (!raw) return { entries: [], categories: [] };
  const parsed: unknown = JSON.parse(raw);
  const state = Array.isArray(parsed)
    ? { entries: parsed, categories: [] }
    : (parsed as { entries?: unknown; categories?: unknown });
  if (
    !state ||
    !Array.isArray(state.entries) ||
    !Array.isArray(state.categories) ||
    state.categories.some(
      (item: unknown) =>
        typeof item !== "string" || !item.trim() || item.length > 100,
    ) ||
    state.entries.some(
      (entry) =>
        !entry ||
        typeof entry.id !== "string" ||
        !["asset", "image", "component", "style", "variable"].includes(
          entry.category,
        ) ||
        (entry.name !== undefined &&
          (typeof entry.name !== "string" ||
            !entry.name.trim() ||
            entry.name.length > 300)) ||
        (entry.group !== undefined &&
          (typeof entry.group !== "string" || entry.group.length > 100)) ||
        (entry.projects !== undefined &&
          (!Array.isArray(entry.projects) ||
            entry.projects.length > 100 ||
            entry.projects.some(
              (value: unknown) =>
                typeof value !== "string" ||
                !value.trim() ||
                value.length > 100,
            ))),
    )
  ) {
    throw new Error("The saved library selection could not be read.");
  }
  return {
    entries: state.entries as CuratedEntry[],
    categories: state.categories as string[],
  };
}

export function readCurated(): CuratedEntry[] {
  return readLibrary().entries;
}

export function writeCurated(
  entries: CuratedEntry[],
  categories = readLibrary().categories,
) {
  if (entries.length > MAX_ITEMS)
    throw new Error("This library has reached its item limit.");
  try {
    figma.root.setPluginData(
      curatedKey,
      JSON.stringify({ entries, categories }),
    );
  } catch {
    throw new Error("Edit access is needed to change this library.");
  }
}

export async function curatedCatalog(): Promise<LibraryItem[]> {
  const styles = (
    await Promise.all([
      figma.getLocalPaintStylesAsync(),
      figma.getLocalTextStylesAsync(),
      figma.getLocalEffectStylesAsync(),
      figma.getLocalGridStylesAsync(),
    ])
  ).flat();
  return [...styles.map(styleItem), ...(await localVariables())];
}

export async function collectCurated(
  entries: CuratedEntry[],
  catalog: LibraryItem[],
): Promise<LibrarySnapshot> {
  const items: LibraryItem[] = [];
  let exportBytes = 0;
  for (const entry of entries) {
    if (entry.category === "style" || entry.category === "variable") {
      const item = catalog.find((value) => value.id === entry.id);
      if (item)
        items.push({
          ...item,
          name: entry.name ?? item.name,
          group: entry.group || item.group,
          collection: entry.group || undefined,
          projects: entry.projects ?? (entry.group ? [entry.group] : []),
        });
      continue;
    }
    const node = await figma.getNodeByIdAsync(entry.id);
    if (!node || node.type === "DOCUMENT" || node.type === "PAGE") continue;
    const scene = node as SceneNode;
    const preview =
      scene.type === "COMPONENT_SET" ? scene.defaultVariant : scene;
    let group = "";
    let ancestor: BaseNode | null = scene.parent;
    while (ancestor) {
      if (ancestor.type === "PAGE") {
        group = ancestor.name;
        break;
      }
      ancestor = ancestor.parent;
    }
    const exportFile = await exportArtwork(preview);
    const includeExport =
      exportFile && exportBytes + exportFile.data.length <= 8_000_000;
    if (includeExport) exportBytes += exportFile.data.length;
    items.push({
      id: scene.id,
      nodeId: /^\d+:\d+$/.test(scene.id) ? scene.id : undefined,
      name: entry.name ?? label(scene.name, "Untitled layer"),
      kind: entry.category,
      group: entry.group ?? clipped(group),
      collection: entry.group || undefined,
      projects: entry.projects ?? (entry.group ? [entry.group] : []),
      detail:
        "width" in scene
          ? `${Math.round(scene.width)} × ${Math.round(scene.height)} px`
          : "",
      description:
        "description" in scene ? clipped(scene.description, 2000) : undefined,
      thumbnail: await artwork(preview),
      exportFile: includeExport ? exportFile : undefined,
    });
  }
  return snapshotSchema.parse({
    version: 1,
    projects: readLibrary().categories,
    source: {
      key: sourceKey(),
      local: true,
      name: label(figma.root.name, "Untitled design"),
    },
    items,
  });
}

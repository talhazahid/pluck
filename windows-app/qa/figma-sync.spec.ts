import { _electron as electron, expect, test } from "@playwright/test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { setDefaultResultOrder } from "node:dns";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import {
  SYNC_ORIGIN,
  type PluginCommand,
  type PluginMessage,
} from "../packages/shared/src/library";

const desktop = resolve("apps/desktop");
setDefaultResultOrder("ipv4first");
const plugin = resolve("apps/figma-plugin/dist");
const image = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFUlEQVR4nGNkYGD4z4AHMOGTHD4KAAxTAQ8VzYiVAAAAAElFTkSuQmCC",
  "base64",
);

test("the importable manifest references a bundled script and self-contained UI", async () => {
  const manifest = JSON.parse(
    await readFile(join(plugin, "manifest.json"), "utf8"),
  );
  expect(manifest).toMatchObject({
    editorType: ["figma"],
    documentAccess: "dynamic-page",
    networkAccess: {
      allowedDomains: ["none"],
      devAllowedDomains: [SYNC_ORIGIN],
    },
  });
  const html = await readFile(join(plugin, manifest.ui), "utf8");
  expect(html).toContain("pluginMessage");
  expect(html).not.toMatch(/<script[^>]+src=/i);
  expect(
    (await readFile(join(plugin, manifest.main), "utf8")).length,
  ).toBeGreaterThan(500);
});

test("project context menu works in both themes and with the keyboard", async ({
  page,
}, testInfo) => {
  for (const theme of ["light", "dark"]) {
    await page.goto(
      `http://127.0.0.1:6010/iframe.html?id=library-local-sync--curated-library&viewMode=story&globals=theme:${theme}`,
    );
    const card = page.locator("article").filter({ hasText: "Primary button" });
    await card.click({ button: "right" });
    const menu = page.getByRole("menu", { name: "Actions for Primary button" });
    await expect(menu).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath(`projects-menu-${theme}.png`),
    });
    await menu.getByRole("menuitemcheckbox", { name: "Icons" }).click();
    await expect(
      menu.getByRole("menuitemcheckbox", { name: "Icons" }),
    ).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await card.focus();
    await page.keyboard.press("Shift+F10");
    await expect(menu).toBeVisible();
    await expect(
      menu.getByRole("menuitemcheckbox", { name: "Icons" }),
    ).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
  }
});

test("the plugin compresses a large PNG while preserving its format", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto(`file:///${join(plugin, "index.html").replace(/\\/g, "/")}`);
  const result = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 2200;
    canvas.height = 2200;
    const context = canvas.getContext("2d")!;
    const pixels = context.createImageData(canvas.width, canvas.height);
    let seed = 1234567;
    for (let i = 0; i < pixels.data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      pixels.data[i] = seed >>> 24;
      pixels.data[i + 1] = seed >>> 16;
      pixels.data[i + 2] = seed >>> 8;
      pixels.data[i + 3] = 255;
    }
    context.putImageData(pixels, 0, 0);
    const original = await new Promise<Blob>((resolve) =>
      canvas.toBlob((blob) => resolve(blob!), "image/png"),
    );
    const data = canvas.toDataURL("image/png").split(",")[1];
    return await new Promise<{
      originalSize: number;
      compressedSize: number;
      isPng: boolean;
    }>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("Compression timed out")),
        60000,
      );
      window.addEventListener("message", (event) => {
        const message = event.data?.pluginMessage;
        if (message?.type !== "compression-result" || message.id !== 999)
          return;
        clearTimeout(timeout);
        const decoded = atob(message.data);
        resolve({
          originalSize: original.size,
          compressedSize: decoded.length,
          isPng: decoded.charCodeAt(0) === 137 && decoded.slice(1, 4) === "PNG",
        });
      });
      window.postMessage(
        {
          pluginMessage: {
            type: "compress-image",
            id: 999,
            format: "png",
            data,
          },
        },
        "*",
      );
    });
  });
  expect(result.originalSize).toBeGreaterThan(6_000_000);
  expect(result.compressedSize).toBeLessThanOrEqual(6_000_000);
  expect(result.isPng).toBe(true);
});

test("the bundled plugin pairs, syncs a selected library, updates it and keeps it offline in Windows", async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
  test.skip(process.platform !== "win32", "Windows desktop sync QA");
  const userData = await mkdtemp(join(tmpdir(), "pluck-sync-qa-"));
  const requireDesktop = createRequire(resolve(desktop, "package.json"));
  const launch = () =>
    electron.launch({
      executablePath: requireDesktop("electron") as string,
      args: [desktop],
      env: { ...process.env, PLUCK_DATA_DIR: userData },
    });
  let app = await launch();
  try {
    const window = await app.firstWindow();
    await window.emulateMedia({ colorScheme: "light" });
    await window
      .getByRole("button", { name: "Connect Figma", exact: true })
      .click();
    await window.getByRole("button", { name: "Generate code" }).click();
    const code = (await window
      .getByLabel("Figma connection code")
      .textContent())!.trim();
    expect(code).toMatch(/^[A-F0-9]{8}$/);
    await window.screenshot({ path: testInfo.outputPath("connect-light.png") });

    const forbidden = await fetch(SYNC_ORIGIN + "/v1/pair", {
      method: "POST",
      headers: {
        Origin: "https://example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ code, profile: { name: "Unexpected user" } }),
    });
    expect(forbidden.status).toBe(403);
    const preflight = await fetch(SYNC_ORIGIN + "/v1/library", {
      method: "OPTIONS",
      headers: {
        Origin: "null",
        "Access-Control-Request-Private-Network": "true",
      },
    });
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe("null");
    expect(preflight.headers.get("Access-Control-Allow-Private-Network")).toBe(
      "true",
    );

    const sent: PluginMessage[] = [];
    const secrets = new Map<string, unknown>();
    const svgBytes = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="32"><rect width="120" height="32"/></svg>',
    );
    const component = {
      id: "1:2",
      name: "Primary button",
      type: "COMPONENT",
      description: "Main action",
      visible: true,
      width: 120,
      height: 32,
      children: [] as { type: string; fills: { type: string }[] }[],
      exportSettings: [] as { format: "SVG" }[],
      exportAsync: async (settings?: { format?: string }) =>
        settings?.format === "SVG" ? svgBytes : image,
    };
    const pageOne = {
      id: "0:1",
      name: "Components",
      children: [
        component,
        {
          id: "1:3",
          name: "_Helper",
          type: "FRAME",
          visible: true,
          width: 10,
          height: 10,
          children: [],
        },
      ],
      loadAsync: async () => {},
      selection: [component],
    };
    const pageTwo = {
      id: "0:2",
      name: "Icons",
      children: [
        {
          id: "2:2",
          name: "Unselected icon",
          type: "FRAME",
          visible: true,
          width: 24,
          height: 24,
          children: [],
        },
      ],
      loadAsync: async () => {},
    };
    const ui: {
      onmessage: (command: PluginCommand) => Promise<void>;
      postMessage: (message: PluginMessage) => void;
    } = {
      onmessage: () => Promise.resolve(),
      postMessage: (message: PluginMessage) => {
        sent.push(message);
        if (message.type === "compress-image") {
          void ui.onmessage({
            type: "compression-result",
            id: message.id,
            data: originalJpeg.toString("base64"),
          });
        }
      },
    };
    const documentData = new Map<string, string>();
    const listeners = new Map<string, () => void>();
    const originalJpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x12, 0x34, 0xff, 0xd9,
    ]);
    let originalImage = originalJpeg;
    const photo = {
      ...component,
      id: "1:8",
      name: "Portrait",
      type: "RECTANGLE",
      fills: [{ type: "IMAGE", imageHash: "photo" }],
    };
    const uploaded = {
      ...component,
      id: "3:1",
      name: "",
      type: "RECTANGLE",
      fills: [] as unknown[],
      x: 0,
      y: 0,
      resize(width: number, height: number) {
        this.width = width;
        this.height = height;
      },
      remove() {},
    };
    const figma = {
      on: (event: string, handler: () => void) => {
        listeners.set(event, handler);
      },
      getNodeByIdAsync: async (id: string) =>
        id === component.id
          ? component
          : id === photo.id
            ? photo
            : id === uploaded.id
              ? uploaded
              : null,
      createImage: () => ({
        hash: "fakehash",
        getSizeAsync: async () => ({ width: 8, height: 8 }),
      }),
      getImageByHash: (hash: string) =>
        hash === "photo" ? { getBytesAsync: async () => originalImage } : null,
      base64Decode: (data: string) => Buffer.from(data, "base64"),
      createRectangle: () => uploaded,
      viewport: { center: { x: 0, y: 0 } },
      showUI: () => {},
      ui,
      root: {
        name: "QA brand library",
        children: [pageOne, pageTwo],
        getPluginData: (key: string) => documentData.get(key) ?? "",
        setPluginData: (key: string, value: string) =>
          documentData.set(key, value),
      },
      currentPage: pageOne,
      currentUser: { name: "QA designer" },
      base64Encode: (bytes: Uint8Array) =>
        Buffer.from(bytes).toString("base64"),
      clientStorage: {
        getAsync: async (key: string) => secrets.get(key),
        setAsync: async (key: string, value: unknown) =>
          secrets.set(key, value),
        deleteAsync: async (key: string) => secrets.delete(key),
      },
      getLocalPaintStylesAsync: async () => [
        {
          id: "color1",
          type: "PAINT",
          name: "Brand / Accent",
          description: "Brand accent",
          remote: false,
          paints: [{ type: "SOLID", color: { r: 0.4, g: 0.3, b: 0.9 } }],
        },
      ],
      getLocalTextStylesAsync: async () => [],
      getLocalEffectStylesAsync: async () => [],
      getLocalGridStylesAsync: async () => [],
      variables: {
        getLocalVariableCollectionsAsync: async () => [
          {
            id: "c1",
            name: "Foundation",
            modes: [{ modeId: "m1", name: "Default" }],
          },
        ],
        getLocalVariablesAsync: async () => [
          {
            id: "variable1",
            name: "Spacing / md",
            variableCollectionId: "c1",
            valuesByMode: { m1: 16 },
            description: "Base spacing",
          },
        ],
      },
      teamLibrary: {
        getAvailableLibraryVariableCollectionsAsync: async () => [
          { key: "linked1", name: "Core", libraryName: "Design system" },
        ],
        getVariablesInLibraryCollectionAsync: async () => [
          { key: "token1", name: "Spacing / lg", resolvedType: "FLOAT" },
        ],
      },
    };
    const pluginCode = await readFile(join(plugin, "code.js"), "utf8");
    const startPlugin = () =>
      runInNewContext(pluginCode, {
        figma,
        __html__: "",
        console,
        setTimeout,
        clearTimeout,
        fetch: (url: string, options: RequestInit) =>
          fetch(url, {
            ...options,
            headers: {
              ...(options.headers as Record<string, string>),
              Origin: "null",
            },
          }),
      });
    startPlugin();
    await ui.onmessage({ type: "ready" });
    expect(sent.find((message) => message.type === "file")).toMatchObject({
      type: "file",
      paired: false,
    });
    await ui.onmessage({ type: "pair", code });
    expect(sent.find((message) => message.type === "paired")).toMatchObject({
      type: "paired",
      profile: { name: "QA designer" },
    });
    await expect(
      window.getByText("QA designer", { exact: true }).first(),
    ).toBeVisible();
    await window.keyboard.press("Escape");

    // A second plugin run should pick up the existing plugin credential.
    startPlugin();
    await ui.onmessage({ type: "ready" });
    expect(
      [...sent].reverse().find((message) => message.type === "curated"),
    ).toMatchObject({
      type: "curated",
      paired: true,
      items: [],
    });
    await ui.onmessage({
      type: "curated-add-selection",
      category: "component",
    });
    expect(
      [...sent].reverse().find((message) => message.type === "synced"),
    ).toMatchObject({ type: "synced", count: 1 });
    await ui.onmessage({
      type: "curated-toggle",
      category: "style",
      id: "style:color1",
    });
    expect(
      [...sent].reverse().find((message) => message.type === "synced"),
    ).toMatchObject({ type: "synced", count: 2 });
    await expect(
      window.getByRole("button", { name: "Accent", exact: true }),
    ).toBeVisible();
    await expect(
      window
        .getByRole("button", { name: "Accent", exact: true })
        .locator("img"),
    ).toHaveAttribute("src", /data:image\/svg\+xml/);
    await ui.onmessage({ type: "curated-remove", id: "1:2" });
    expect(
      [...sent].reverse().find((message) => message.type === "synced"),
    ).toMatchObject({ type: "synced", count: 1 });
    await expect(
      window.getByRole("button", { name: "Primary button", exact: true }),
    ).toHaveCount(0);
    await ui.onmessage({
      type: "curated-add-selection",
      category: "component",
    });
    expect(
      [...sent].reverse().find((message) => message.type === "synced"),
    ).toMatchObject({ type: "synced", count: 2 });
    pageOne.selection = [photo];
    listeners.get("selectionchange")?.();
    await expect
      .poll(() =>
        [...sent].reverse().find((message) => message.type === "selection"),
      )
      .toMatchObject({
        type: "selection",
        total: 1,
        items: [{ id: "1:8", name: "Portrait", kind: "image" }],
      });
    await ui.onmessage({
      type: "curated-add-selection",
      category: "image",
      ids: ["1:8"],
    });
    await expect(
      window.getByRole("button", { name: "Portrait", exact: true }),
    ).toBeVisible();
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.startDrag = (options) => {
        (
          globalThis as typeof globalThis & { pluckDraggedFile?: string }
        ).pluckDraggedFile = options.file;
      };
    });
    const jpegError = await window.evaluate(
      (sourceKey) =>
        (
          window as unknown as {
            pluck: { dragAsset: (value: unknown) => string | null };
          }
        ).pluck.dragAsset({ sourceKey, itemId: "1:8" }),
      documentData.get("pluckSourceId"),
    );
    expect(jpegError).toBeNull();
    const jpegPath = await app.evaluate(
      () =>
        (globalThis as typeof globalThis & { pluckDraggedFile?: string })
          .pluckDraggedFile,
    );
    expect(jpegPath).toMatch(/Portrait\.jpg$/);
    expect(await readFile(jpegPath!)).toEqual(originalJpeg);
    originalImage = Buffer.alloc(8_000_000, 7);
    originalJpeg.copy(originalImage, 0, 0, 3);
    await ui.onmessage({ type: "curated-refresh" });
    expect(
      [...sent].reverse().find((message) => message.type === "compress-image"),
    ).toMatchObject({ type: "compress-image", format: "jpg" });
    const compressedError = await window.evaluate(
      (sourceKey) =>
        (
          window as unknown as {
            pluck: { dragAsset: (value: unknown) => string | null };
          }
        ).pluck.dragAsset({ sourceKey, itemId: "1:8" }),
      documentData.get("pluckSourceId"),
    );
    expect(compressedError).toBeNull();
    const compressedPath = await app.evaluate(
      () =>
        (globalThis as typeof globalThis & { pluckDraggedFile?: string })
          .pluckDraggedFile,
    );
    expect(await readFile(compressedPath!)).toEqual(originalJpeg);
    const webp = Buffer.from("RIFFxxxxWEBPtest", "ascii");
    originalImage = webp;
    await ui.onmessage({ type: "curated-refresh" });
    const webpError = await window.evaluate(
      (sourceKey) =>
        (
          window as unknown as {
            pluck: { dragAsset: (value: unknown) => string | null };
          }
        ).pluck.dragAsset({ sourceKey, itemId: "1:8" }),
      documentData.get("pluckSourceId"),
    );
    expect(webpError).toBeNull();
    const webpPath = await app.evaluate(
      () =>
        (globalThis as typeof globalThis & { pluckDraggedFile?: string })
          .pluckDraggedFile,
    );
    expect(webpPath).toMatch(/Portrait\.webp$/);
    expect(await readFile(webpPath!)).toEqual(webp);
    originalImage = originalJpeg;
    await ui.onmessage({ type: "category-create", name: "Campaign" });
    await ui.onmessage({
      type: "curated-update",
      id: "1:8",
      name: "Hero photo",
      group: "Campaign",
    });
    await expect(
      window.getByRole("button", { name: "Hero photo", exact: true }),
    ).toBeVisible();
    await expect(
      window.getByRole("button", { name: "Campaign", exact: true }),
    ).toBeVisible();
    await ui.onmessage({
      type: "category-rename",
      previous: "Campaign",
      name: "Photography",
    });
    await ui.onmessage({ type: "category-create", name: "Launch" });
    await ui.onmessage({
      type: "curated-update",
      id: "1:8",
      projects: ["Photography", "Launch"],
    });
    const projectState = [...sent]
      .reverse()
      .find((message) => message.type === "curated");
    expect(projectState).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({
          id: "1:8",
          projects: ["Photography", "Launch"],
        }),
      ]),
    });
    await expect(
      window.getByRole("button", { name: "Launch", exact: true }),
    ).toBeVisible();
    await window.getByRole("button", { name: "Images", exact: true }).click();
    await window.getByRole("button", { name: "Launch", exact: true }).click();
    await expect(
      window.getByRole("button", { name: "Hero photo", exact: true }),
    ).toBeVisible();
    await expect(
      window.getByRole("button", { name: "Primary button", exact: true }),
    ).toHaveCount(0);
    await window
      .getByRole("button", { name: "All items", exact: true })
      .click();
    await expect(
      window.getByRole("button", { name: "Photography", exact: true }),
    ).toBeVisible();
    startPlugin();
    await ui.onmessage({ type: "ready" });
    expect(
      [...sent].reverse().find((message) => message.type === "curated"),
    ).toMatchObject({
      categories: ["Photography", "Launch"],
      items: expect.arrayContaining([
        expect.objectContaining({
          id: "1:8",
          name: "Hero photo",
          collection: "Photography",
          kind: "image",
        }),
      ]),
    });
    await ui.onmessage({
      type: "image-file",
      name: "Upload.png",
      data: `data:image/png;base64,${image.toString("base64")}`,
    });
    await expect(
      window.getByRole("button", { name: "Upload", exact: true }),
    ).toBeVisible();
    expect(uploaded.fills).toEqual([
      { type: "IMAGE", imageHash: "fakehash", scaleMode: "FIT" },
    ]);
    await ui.onmessage({ type: "curated-remove", id: "3:1" });
    await ui.onmessage({ type: "curated-remove", id: "1:8" });
    pageOne.selection = [component];
    const command = {
      type: "sync",
      pageIds: ["0:1"],
      includeStyles: true,
      includeVariables: true,
      includeLinked: true,
      destination: "desktop",
    } as const;
    await ui.onmessage({ ...command, pageIds: [...command.pageIds] });
    expect(
      [...sent].reverse().find((message) => message.type === "synced"),
    ).toMatchObject({
      type: "synced",
      count: 4,
      previews: 1,
    });

    await window.getByRole("button", { name: /QA brand library/ }).click();
    await expect(
      window.getByRole("button", { name: "Primary button", exact: true }),
    ).toBeVisible();
    const slider = window.getByRole("slider", { name: "Thumbnail size" });
    await slider.fill("1");
    await expect(window.locator(".pl-library")).toHaveAttribute(
      "data-thumbnail-size",
      "1",
    );
    const small = await window
      .getByRole("button", { name: "Primary button", exact: true })
      .boundingBox();
    await slider.fill("5");
    await expect(window.locator(".pl-library")).toHaveAttribute(
      "data-thumbnail-size",
      "5",
    );
    const large = await window
      .getByRole("button", { name: "Primary button", exact: true })
      .boundingBox();
    expect(large!.width).toBeGreaterThan(small!.width);
    await app.evaluate(({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows()[0].webContents;
      contents.startDrag = (options) => {
        (
          globalThis as typeof globalThis & { pluckDraggedFile?: string }
        ).pluckDraggedFile = options.file;
      };
    });
    const dragError = await window.evaluate(
      (sourceKey) =>
        (
          window as unknown as {
            pluck: { dragAsset: (value: unknown) => string | null };
          }
        ).pluck.dragAsset({
          sourceKey,
          itemId: "1:2",
        }),
      documentData.get("pluckSourceId"),
    );
    expect(dragError).toBeNull();
    await window
      .getByRole("button", { name: "Primary button", exact: true })
      .dispatchEvent("dragstart");
    const draggedFile = await app.evaluate(
      () =>
        (globalThis as typeof globalThis & { pluckDraggedFile?: string })
          .pluckDraggedFile,
    );
    expect(draggedFile).toBeTruthy();
    expect(draggedFile!.endsWith("Primary button.png")).toBe(true);
    expect(await readFile(draggedFile!)).toEqual(image);
    component.children.push({ type: "VECTOR", fills: [{ type: "SOLID" }] });
    await ui.onmessage({ ...command, pageIds: ["0:1"] });
    const inferredSvgError = await window.evaluate(
      (sourceKey) =>
        (
          window as unknown as {
            pluck: { dragAsset: (value: unknown) => string | null };
          }
        ).pluck.dragAsset({ sourceKey, itemId: "1:2" }),
      documentData.get("pluckSourceId"),
    );
    expect(inferredSvgError).toBeNull();
    const inferredSvgPath = await app.evaluate(
      () =>
        (globalThis as typeof globalThis & { pluckDraggedFile?: string })
          .pluckDraggedFile,
    );
    expect(inferredSvgPath).toMatch(/Primary button\.svg$/);
    expect(await readFile(inferredSvgPath!)).toEqual(svgBytes);
    component.children.push({ type: "RECTANGLE", fills: [{ type: "IMAGE" }] });
    await ui.onmessage({ ...command, pageIds: ["0:1"] });
    const mixedError = await window.evaluate(
      (sourceKey) =>
        (
          window as unknown as {
            pluck: { dragAsset: (value: unknown) => string | null };
          }
        ).pluck.dragAsset({ sourceKey, itemId: "1:2" }),
      documentData.get("pluckSourceId"),
    );
    expect(mixedError).toBeNull();
    const mixedPath = await app.evaluate(
      () =>
        (globalThis as typeof globalThis & { pluckDraggedFile?: string })
          .pluckDraggedFile,
    );
    expect(mixedPath).toMatch(/Primary button\.png$/);
    component.children.length = 0;
    component.exportSettings.push({ format: "SVG" });
    await ui.onmessage({ ...command, pageIds: ["0:1"] });
    const svgError = await window.evaluate(
      (sourceKey) =>
        (
          window as unknown as {
            pluck: { dragAsset: (value: unknown) => string | null };
          }
        ).pluck.dragAsset({ sourceKey, itemId: "1:2" }),
      documentData.get("pluckSourceId"),
    );
    expect(svgError).toBeNull();
    const svgPath = await app.evaluate(
      () =>
        (globalThis as typeof globalThis & { pluckDraggedFile?: string })
          .pluckDraggedFile,
    );
    expect(svgPath).toMatch(/Primary button\.svg$/);
    expect(await readFile(svgPath!)).toEqual(svgBytes);
    component.exportSettings.pop();
    await expect(
      window.getByRole("button", { name: "Unselected icon", exact: true }),
    ).toHaveCount(0);
    await expect(
      window.getByRole("button", { name: "_Helper", exact: true }),
    ).toHaveCount(0);
    await window
      .getByRole("button", { name: "Primary button", exact: true })
      .click();
    await expect(
      window.getByRole("heading", { name: "Primary button", exact: true }),
    ).toBeVisible();
    await expect(
      window.getByText("Main action", { exact: true }),
    ).toBeVisible();
    await window.screenshot({ path: testInfo.outputPath("library-light.png") });
    await window.getByRole("button", { name: "Toggle colour theme" }).click();
    await window.screenshot({ path: testInfo.outputPath("library-dark.png") });
    await window
      .getByRole("button", { name: "Variables", exact: true })
      .click();
    await expect(
      window.getByRole("button", { name: "Spacing / lg", exact: true }),
    ).toBeVisible();
    await window
      .getByRole("searchbox", { name: "Search library" })
      .fill("Foundation");
    await window
      .getByRole("button", { name: "Spacing / md", exact: true })
      .click();
    await expect(window.getByText("Default: 16")).toBeVisible();
    await expect(
      window.getByRole("button", { name: "Spacing / lg", exact: true }),
    ).toHaveCount(0);

    component.name = "Updated button";
    await ui.onmessage({ ...command, pageIds: ["0:1"], includeLinked: false });
    expect(
      [...sent].reverse().find((message) => message.type === "synced"),
    ).toMatchObject({ type: "synced", count: 3 });
    await window.getByRole("searchbox", { name: "Search library" }).clear();
    await window
      .getByRole("navigation", { name: "Filter library items" })
      .getByRole("button", { name: "All items", exact: true })
      .click();
    await expect(
      window.getByRole("button", { name: "Updated button", exact: true }),
    ).toBeVisible();
    await expect(
      window.getByRole("button", { name: "Primary button", exact: true }),
    ).toHaveCount(0);

    await app.close();
    app = await launch();
    const restored = await app.firstWindow();
    await expect(
      restored.getByRole("button", { name: "Updated button", exact: true }),
    ).toBeVisible();
    await expect(
      restored.getByRole("button", { name: "Plugin offline", exact: true }),
    ).toBeVisible();
    await expect(restored.getByText(/Last synced/).first()).toBeVisible();
    await ui.onmessage({ type: "heartbeat" });
    await expect(
      restored.getByRole("button", { name: "Plugin connected", exact: true }),
    ).toBeVisible();
    await expect(
      restored.getByRole("button", { name: "Plugin offline", exact: true }),
    ).toBeVisible({ timeout: 20000 });
    await ui.onmessage({ type: "heartbeat" });
    await expect(
      restored.getByRole("button", { name: "Plugin connected", exact: true }),
    ).toBeVisible();
    await restored
      .getByRole("button", { name: "Plugin connected", exact: true })
      .click();
    await restored
      .getByRole("button", { name: "Disconnect", exact: true })
      .click();
    await expect(
      restored.getByRole("button", { name: "Generate code", exact: true }),
    ).toBeVisible();
    const token = [...secrets.values()][0];
    await ui.onmessage({ ...command, pageIds: ["0:1"] });
    expect(
      [...sent].reverse().find((message) => message.type === "error"),
    ).toMatchObject({ type: "error", disconnected: true });
    const invalid = await fetch(SYNC_ORIGIN + "/v1/library", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    expect(invalid.status).toBe(401);
    await restored.keyboard.press("Escape");
    await expect(
      restored.getByRole("button", { name: "Updated button", exact: true }),
    ).toBeVisible();

    await ui.onmessage({
      ...command,
      pageIds: ["0:1"],
      destination: "download",
    });
    const snapshot = [...sent]
      .reverse()
      .find((message) => message.type === "download");
    if (snapshot?.type !== "download")
      throw new Error("The plugin did not prepare a snapshot.");
    const snapshotPath = join(userData, "offline-snapshot.json");
    await writeFile(
      snapshotPath,
      JSON.stringify({
        ...snapshot.snapshot,
        source: { key: "OfflinePluckLibrary", name: "Offline library" },
      }),
    );
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [path],
      });
    }, snapshotPath);
    await restored
      .getByRole("button", { name: "Connect Figma", exact: true })
      .click();
    await restored
      .getByRole("button", { name: "Import snapshot instead", exact: true })
      .click();
    await restored.keyboard.press("Escape");
    await expect(
      restored.getByRole("button", { name: /Offline library/ }),
    ).toBeVisible();

    // The panel story uses the actual shared controls and is checked at the Figma panel width.
    await page.setViewportSize({ width: 380, height: 610 });
    for (const theme of ["light", "dark"]) {
      await page.goto(
        `http://127.0.0.1:6010/iframe.html?id=library-local-sync--figma-panel&viewMode=story&globals=theme:${theme}`,
      );
      await expect(
        page.getByRole("heading", { name: "Brand library" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Sync to Pluck" }),
      ).toBeDisabled();
      await expect(
        page.getByRole("button", { name: "Sync to Pluck" }),
      ).toBeInViewport();
      await page.getByLabel("Windows connection code").fill("2F71C8A0");
      await page.getByRole("button", { name: "Pair with Pluck" }).click();
      await expect(page.getByText("Paired", { exact: true })).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(`figma-panel-${theme}.png`),
      });
      await page.getByRole("button", { name: "Sync to Pluck" }).click();
      await expect(page.getByText("Selection prepared.")).toBeVisible();
    }
  } finally {
    await app.close();
    // The path was created exclusively for this test beneath the Windows temp directory.
    if (resolve(userData).startsWith(resolve(tmpdir()) + "\\")) {
      await rm(userData, { recursive: true, force: true, maxRetries: 2 });
    }
  }
});

import { _electron as electron, expect, test } from "@playwright/test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { request as httpRequest } from "node:http";
import type {
  PluginCommand,
  PluginMessage,
} from "../packages/shared/src/library";

const desktop = resolve("apps/desktop");
const pluginCode = resolve("apps/figma-plugin/dist/code.js");
const image = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFUlEQVR4nGNkYGD4z4AHMOGTHD4KAAxTAQ8VzYiVAAAAAElFTkSuQmCC",
  "base64",
);

test("pending Figma library syncs when the desktop starts and restarts", async () => {
  test.setTimeout(90000);
  test.skip(process.platform !== "win32", "Windows desktop sync QA");
  const userData = await mkdtemp(join(tmpdir(), "pluck-autosync-qa-"));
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
    await window
      .getByRole("button", { name: "Connect Figma", exact: true })
      .click();
    await window.getByRole("button", { name: "Generate code" }).click();
    const code = (await window
      .getByLabel("Figma connection code")
      .textContent())!.trim();
    const sent: PluginMessage[] = [];
    const secrets = new Map<string, unknown>();
    const data = new Map<string, string>();
    const node = {
      id: "1:8",
      name: "Portrait",
      type: "RECTANGLE",
      visible: true,
      width: 8,
      height: 8,
      fills: [{ type: "IMAGE" }],
      exportAsync: async () => image,
    };
    const page = {
      id: "0:1",
      name: "Page 1",
      selection: [node],
      children: [node],
    };
    const ui: {
      onmessage: (command: PluginCommand) => Promise<void>;
      postMessage: (message: PluginMessage) => void;
    } = {
      onmessage: () => Promise.resolve(),
      postMessage: (message) => sent.push(message),
    };
    const figma = {
      showUI: () => {},
      on: () => {},
      ui,
      currentPage: page,
      currentUser: { name: "QA user" },
      root: {
        name: "Automatic library",
        children: [page],
        getPluginData: (key: string) => data.get(key) ?? "",
        setPluginData: (key: string, value: string) => data.set(key, value),
      },
      getNodeByIdAsync: async (id: string) => (id === node.id ? node : null),
      base64Encode: (bytes: Uint8Array) =>
        Buffer.from(bytes).toString("base64"),
      clientStorage: {
        getAsync: async (key: string) => secrets.get(key),
        setAsync: async (key: string, value: unknown) =>
          secrets.set(key, value),
        deleteAsync: async (key: string) => secrets.delete(key),
      },
      getLocalPaintStylesAsync: async () => [],
      getLocalTextStylesAsync: async () => [],
      getLocalEffectStylesAsync: async () => [],
      getLocalGridStylesAsync: async () => [],
      variables: {
        getLocalVariableCollectionsAsync: async () => [],
        getLocalVariablesAsync: async () => [],
      },
    };
    let delayStatus = false;
    let releaseStatus: (() => void) | undefined;
    runInNewContext(await readFile(pluginCode, "utf8"), {
      figma,
      __html__: "",
      console,
      setTimeout,
      clearTimeout,
      fetch: (url: string, options: RequestInit) => {
        const send = () =>
          fetch(url, {
            ...options,
            headers: {
              ...(options.headers as Record<string, string>),
              Origin: "null",
            },
          });
        if (delayStatus && url.endsWith("/v1/status")) {
          return new Promise<Response>((resolve, reject) => {
            releaseStatus = () => {
              void send().then(resolve, reject);
            };
          });
        }
        return send();
      },
    });
    await ui.onmessage({ type: "ready" });
    await ui.onmessage({ type: "pair", code });
    expect(sent.some((message) => message.type === "paired")).toBe(true);

    const ipv6Status = await new Promise<number>((resolveStatus, reject) => {
      const req = httpRequest(
        {
          hostname: "::1",
          port: 43127,
          path: "/v1/status",
          method: "POST",
          headers: {
            Host: "localhost:43127",
            Origin: "null",
            Authorization: `Bearer ${[...secrets.values()][0]}`,
            "Content-Type": "application/json",
          },
        },
        (response) => {
          response.resume();
          response.on("end", () => resolveStatus(response.statusCode ?? 0));
        },
      );
      req.on("error", reject);
      req.end("{}");
    });
    expect(ipv6Status).toBe(200);
    delayStatus = true;
    const heartbeat = ui.onmessage({ type: "heartbeat" });
    await expect.poll(() => typeof releaseStatus).toBe("function");
    const concurrentAdd = ui.onmessage({
      type: "curated-add-selection",
      category: "image",
      ids: ["1:8"],
    });
    releaseStatus!();
    await Promise.all([heartbeat, concurrentAdd]);
    delayStatus = false;
    expect(data.get("pluckCuratedItemsV1")).toContain("1:8");

    await app.close();
    await ui.onmessage({
      type: "curated-add-selection",
      category: "image",
      ids: ["1:8"],
    });
    expect(
      [...sent].reverse().find((message) => message.type === "sync-status"),
    ).toMatchObject({ status: "waiting" });
    expect(data.get("pluckCuratedItemsV1")).toContain("1:8");
    const waitingCount = sent.filter(
      (message) =>
        message.type === "sync-status" && message.status === "waiting",
    ).length;
    await ui.onmessage({ type: "category-create", name: "Portraits" });
    expect(
      sent.filter(
        (message) =>
          message.type === "sync-status" && message.status === "waiting",
      ),
    ).toHaveLength(waitingCount + 1);
    app = await launch();
    let restored = await app.firstWindow();
    await ui.onmessage({ type: "heartbeat" });
    await expect(
      restored.getByRole("button", { name: "Portrait", exact: true }),
    ).toBeVisible();
    expect(
      [...sent].reverse().find((message) => message.type === "sync-status"),
    ).toMatchObject({ status: "synced" });

    await app.close();
    node.name = "Updated portrait";
    app = await launch();
    restored = await app.firstWindow();
    await ui.onmessage({ type: "heartbeat" });
    await expect(
      restored.getByRole("button", { name: "Updated portrait", exact: true }),
    ).toBeVisible();
  } finally {
    await app.close();
    if (resolve(userData).startsWith(resolve(tmpdir()) + "\\"))
      await rm(userData, { recursive: true, force: true, maxRetries: 2 });
  }
});

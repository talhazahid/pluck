import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const desktop = resolve("apps/desktop");
const storybook = "http://127.0.0.1:6010/iframe.html";

test("Windows Electron renders the built shell with a sandbox and switches themes", async () => {
  const testInfo = test.info();
  test.skip(
    process.platform !== "win32",
    "Windows desktop milestone smoke test",
  );
  const requireDesktop = createRequire(resolve(desktop, "package.json"));
  const app = await electron.launch({
    executablePath: requireDesktop("electron") as string,
    args: [desktop],
  });
  try {
    const page = await app.firstWindow();
    const security = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences(),
    );
    expect(security).toMatchObject({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    });
    await page.emulateMedia({ colorScheme: "light" });
    await expect(
      page.getByRole("heading", { name: "Asset library" }),
    ).toBeVisible();
    await expect(page).toHaveTitle("Pluck");
    await page.screenshot({ path: testInfo.outputPath("desktop-light.png") });
    await page.getByRole("button", { name: "Toggle colour theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.screenshot({ path: testInfo.outputPath("desktop-dark.png") });
  } finally {
    await app.close();
  }
});

test("web shell responds and switches themes", async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("http://127.0.0.1:3010");
  await expect(
    page.getByRole("heading", { name: "Your workspace" }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("web-light.png") });
  await page.getByRole("button", { name: "Toggle colour theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.screenshot({ path: testInfo.outputPath("web-dark.png") });
});

test("plugin UI shell renders at the Figma panel size in both themes", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 360, height: 560 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("http://127.0.0.1:5184");
  await expect(page.getByText("Opening Figma file…")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("plugin-light.png") });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: testInfo.outputPath("plugin-dark.png") });
});

for (const theme of ["light", "dark"]) {
  test(`Storybook renders components and handles interaction in ${theme}`, async ({
    page,
  }, testInfo) => {
    const visit = async (id: string) => {
      await page.goto(
        `${storybook}?id=foundation-components--${id}&viewMode=story&globals=theme:${theme}`,
      );
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    };
    const shot = (name: string) =>
      page.screenshot({ path: testInfo.outputPath(`${name}-${theme}.png`) });
    await visit("buttons");
    await expect(page.getByRole("button", { name: "Indexing" })).toBeDisabled();
    await shot("buttons");
    await visit("inputs");
    await expect(page.getByLabel("Invalid URL")).toHaveAccessibleDescription(
      "Enter a Figma file URL.",
    );
    await shot("inputs");
    await visit("dialog-example");
    const trigger = page.getByRole("button", { name: "Add source" });
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("dialog", { name: "Add a Figma source" }),
    ).toBeVisible();
    await expect(page.getByLabel("Figma URL")).toBeFocused();
    await shot("dialog");
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await visit("toasts");
    await page.getByRole("button", { name: "Source added" }).click();
    await expect(
      page.getByText("Your library is ready to browse.", { exact: true }),
    ).toBeVisible();
    await shot("toast");
    await page.getByRole("button", { name: "Dismiss notification" }).click();
    await expect(
      page.getByText("Your library is ready to browse.", { exact: true }),
    ).toBeHidden();
    await visit("tooltip-example");
    await page.getByRole("button", { name: "Open source" }).focus();
    await expect(page.getByRole("tooltip")).toHaveText("Reveal in Figma");
    await shot("tooltip");
    await visit("asset-tiles");
    await page
      .getByRole("button", { name: "Navigation icon", exact: true })
      .click();
    await expect(
      page.getByRole("button", {
        name: "Navigation icon",
        pressed: true,
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Favourite Navigation icon" })
      .click();
    await expect(
      page.getByRole("button", {
        name: "Favourite Navigation icon",
        pressed: true,
      }),
    ).toBeVisible();
    await shot("tile");
  });
}

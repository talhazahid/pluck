import { mkdir, writeFile } from "node:fs/promises";
import { accent, gray, scale, themes } from "./tokens.ts";

const directory = new URL("../generated/", import.meta.url);
const declarations = (values: Record<string, string>) =>
  Object.entries(values)
    .map(([key, value]) => `  --pl-${key}: ${value};`)
    .join("\n");
const palette = {
  ...Object.fromEntries(
    [0, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000].map(
      (step, index) => [`gray-${step}`, gray[index]],
    ),
  ),
  ...Object.fromEntries(
    Object.entries(accent).map(([step, value]) => [`accent-${step}`, value]),
  ),
};
const css = `@import "@fontsource-variable/inter";
@import "@fontsource-variable/jetbrains-mono";

:root {
${declarations({ ...palette, ...scale, ...themes.light })}
  color-scheme: light;
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme]) {
${declarations(themes.dark)}
    color-scheme: dark;
  }
}

[data-theme="light"] {
${declarations(themes.light)}
  color-scheme: light;
}

[data-theme="dark"] {
${declarations(themes.dark)}
  color-scheme: dark;
}
`;
const variables = (keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, `var(--pl-${key})`]));
const group = (prefix: string) =>
  Object.fromEntries(
    Object.entries(
      variables(Object.keys(scale).filter((key) => key.startsWith(prefix))),
    ).map(([key, value]) => [key.slice(prefix.length), value]),
  );
const preset = {
  theme: {
    extend: {
      colors: variables([
        ...Object.keys(palette),
        ...Object.keys(themes.light).filter(
          (key) => !key.startsWith("shadow-"),
        ),
      ]),
      spacing: group("space-"),
      borderRadius: group("radius-"),
      boxShadow: variables(
        Object.keys(themes.light).filter((key) => key.startsWith("shadow-")),
      ),
      fontFamily: { sans: "var(--pl-font-sans)", mono: "var(--pl-font-mono)" },
      fontSize: Object.fromEntries(
        ["display", "title-lg", "title", "body", "ui", "caption", "micro"].map(
          (name) => [
            name,
            [`var(--pl-font-${name})`, `var(--pl-line-${name})`],
          ],
        ),
      ),
    },
  },
};

await mkdir(directory, { recursive: true });
await Promise.all([
  writeFile(new URL("tokens.css", directory), css),
  writeFile(
    new URL("tailwind.cjs", directory),
    `module.exports = ${JSON.stringify(preset, null, 2)};\n`,
  ),
  writeFile(
    new URL("plugin.json", directory),
    JSON.stringify({ palette, scale, themes }, null, 2) + "\n",
  ),
]);

import { readdir, readFile } from "node:fs/promises";
import console from "node:console";
import process from "node:process";

const ignored = new Set([
  "node_modules",
  ".next",
  ".turbo",
  "out",
  "dist",
  "storybook-static",
  "generated",
]);
let invalid = false;
async function inspect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory() && !ignored.has(entry.name)) await inspect(path);
    if (!entry.isFile() || !entry.name.endsWith(".css")) continue;
    const css = (await readFile(path, "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [index, line] of css.split("\n").entries()) {
      if (
        /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})(?![\w-])(?=[^{}]*[;}])/i.test(
          line,
        ) ||
        /\S+-\[[^\]]+\]/.test(line)
      ) {
        console.error(`${path}:${index + 1} Use named tokens in styles.`);
        invalid = true;
      }
    }
  }
}
await inspect("apps");
await inspect("packages");
process.exitCode = invalid ? 1 : 0;

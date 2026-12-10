import { describe, expect, it } from "vitest";
import { themes } from "./tokens";

function luminance(hex: string) {
  const rgb = hex
    .slice(1)
    .match(/.{2}/g)!
    .map((value) => parseInt(value, 16) / 255)
    .map((channel) =>
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
    );
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}
function contrast(a: string, b: string) {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

describe.each(Object.entries(themes))("%s theme", (_name, theme) => {
  it("meets 4.5:1 for readable text on the main surfaces", () => {
    for (const background of [
      theme["bg-app"],
      theme["bg-surface"],
      theme["bg-raised"],
    ]) {
      for (const foreground of [
        theme["text-primary"],
        theme["text-secondary"],
        theme["text-muted-readable"],
        theme["status-danger-text"],
      ]) {
        expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(
      contrast(theme["text-on-action"], theme["accent-action"]),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

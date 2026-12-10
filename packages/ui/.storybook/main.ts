import type { StorybookConfig } from "@storybook/react-vite";
import { mergeConfig } from "vite";

export default {
  stories: ["../src/**/*.stories.tsx"],
  framework: "@storybook/react-vite",
  viteFinal: (config) =>
    mergeConfig(config, {
      server: { watch: { ignored: ["**/storybook-static/**"] } },
    }),
} satisfies StorybookConfig;

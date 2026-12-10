import { useLayoutEffect } from "react";
import type { Preview } from "@storybook/react-vite";
import "@pluck/tokens/styles.css";
import "../src/styles.css";

const preview: Preview = {
  globalTypes: {
    theme: {
      description: "Colour theme",
      toolbar: {
        icon: "paintbrush",
        items: ["light", "dark"],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "light" },
  decorators: [
    (Story, context) => {
      const theme = context.globals.theme;
      useLayoutEffect(() => {
        document.documentElement.dataset.theme = theme;
        return () => {
          delete document.documentElement.dataset.theme;
        };
      }, [theme]);
      return <Story />;
    },
  ],
};

export default preview;

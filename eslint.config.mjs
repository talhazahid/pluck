import js from "@eslint/js";
import tseslint from "typescript-eslint";

const rawHex = /#[0-9a-f]{3,8}\b/i;
const arbitraryUtility = /\S+-\[[^\]]+\]/;
const designRules = {
  rules: {
    "token-values": {
      create(context) {
        const checkHex = (node, value) => {
          if (typeof value === "string" && rawHex.test(value)) {
            context.report({
              node,
              message: "Use a design token for colour values.",
            });
          }
        };
        return {
          Literal(node) {
            checkHex(node, node.value);
          },
          TemplateElement(node) {
            checkHex(node, node.value.raw);
          },
          JSXAttribute(node) {
            if (node.name.name === "style")
              context.report({ node, message: "Use token-based CSS classes." });
          },
          "JSXAttribute[name.name='className'] Literal, JSXAttribute[name.name='className'] TemplateElement"(
            node,
          ) {
            if (arbitraryUtility.test(node.value?.raw ?? node.value)) {
              context.report({
                node,
                message: "Use named Tailwind utilities with design tokens.",
              });
            }
          },
        };
      },
    },
  },
};

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/.turbo/**",
      "**/out/**",
      "**/dist/**",
      "**/storybook-static/**",
      "**/generated/**",
      "**/next-env.d.ts",
      "test-results/**",
      "playwright-report/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: [
      "apps/**/*.{ts,tsx}",
      "packages/ui/**/*.{ts,tsx}",
      "packages/icons/**/*.{ts,tsx}",
    ],
    plugins: { pluck: designRules },
    rules: { "pluck/token-values": "error" },
  },
);

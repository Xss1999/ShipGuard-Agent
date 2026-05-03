import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    ignores: [
      ".next/**",
      "**/.next/**",
      ".test-dist/**",
      "**/*.d.ts",
      "apps/*/dist/**",
      "coverage/**",
      "node_modules/**",
      "packages/*/dist/**",
      "scripts/*.cjs"
    ]
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser
      },
      parserOptions: {}
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "off"
    }
  }
);

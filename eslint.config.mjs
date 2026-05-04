import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    ignores: [
      ".claude/**",
      "**/.claude/**",
      ".idea/**",
      "**/.idea/**",
      ".next/**",
      "**/.next/**",
      ".test-dist/**",
      "**/.test-dist/**",
      "**/*.d.ts",
      "apps/*/dist/**",
      "**/apps/*/dist/**",
      "coverage/**",
      "**/coverage/**",
      "node_modules/**",
      "**/node_modules/**",
      "packages/*/dist/**",
      "**/packages/*/dist/**",
      "packages/*/src/**/*.js",
      "**/packages/*/src/**/*.js",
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

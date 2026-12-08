// @ts-check
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/", "coverage/", "corpus/", "schema/", "node_modules/", ".codechess/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Scripts de mantenimiento en Node (no se publican).
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: { process: "readonly", console: "readonly" } },
  },
  {
    rules: {
      // Los parámetros y variables que empiezan con "_" se ignoran a propósito.
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
    },
  },
);

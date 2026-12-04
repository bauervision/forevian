import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  {
    ignores: [".next/**", "out/**", "node_modules/**", "scripts/**"],
  },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      // Temporary scoped exception (Slice 1, owner: Mike, review: Slice 3):
      // Legacy v0.0.2 files contain ~147 explicit `any` usages. Surface them as
      // warnings while keeping all hooks/TS/runtime lint rules as hard errors,
      // and avoid introducing new `any` in touched/new code.
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
];

export default eslintConfig;

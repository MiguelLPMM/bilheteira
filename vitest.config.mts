import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  // Database tests need a Supabase project: run them with `npm run test:db`.
  test: { environment: "node", testTimeout: 60_000, exclude: [...configDefaults.exclude, "tests/db/**"] },
});

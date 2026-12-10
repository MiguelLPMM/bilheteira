import path from "node:path";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

/** Database permission tests: run against the Supabase project in .env.local.
 *  They create temporary users and data and delete them afterwards. */
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    include: ["tests/db/**/*.test.ts"],
    env: loadEnv("test", process.cwd(), ""),
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});

// Runs Vitest from a working directory with an upper-case drive letter. On Windows, a
// lower-case one ("c:\...", common in VS Code terminals) makes Vitest load itself twice
// and fail with "failed to find the runner".
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const cwd = process.platform === "win32" && /^[a-z]:/.test(process.cwd())
  ? process.cwd()[0].toUpperCase() + process.cwd().slice(1)
  : process.cwd();
const pkg = createRequire(import.meta.url).resolve("vitest/package.json");
const bin = pkg.replace(/package\.json$/, "vitest.mjs");
const { status } = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], { cwd, stdio: "inherit" });
process.exit(status ?? 1);

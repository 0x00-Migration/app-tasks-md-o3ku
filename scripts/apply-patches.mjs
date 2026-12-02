// Applies patches/*.patch to the upstream submodule, idempotently.
// Fails loudly if a patch neither applies cleanly nor is already applied.
// Run automatically by vite.config.ts before Vite reads the sources, so it
// also runs in CI (acdev build loads the Vite config).
import { execFileSync } from "node:child_process";
import { readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const upstreamDir = path.join(repoRoot, "upstream");
const patchesDir = path.join(repoRoot, "patches");

function gitApply(args) {
  try {
    execFileSync("git", ["-C", upstreamDir, "apply", ...args], {
      stdio: "pipe",
    });
    return true;
  } catch {
    return false;
  }
}

export function applyPatches() {
  if (!existsSync(upstreamDir) || !existsSync(patchesDir)) {
    return;
  }
  // Always start from the pristine pinned tree: patches are the only source
  // of upstream changes, so resetting first makes application deterministic
  // (a reverse-apply check would fail once a later patch touches the same
  // file, which 002/003 do).
  execFileSync("git", ["-C", upstreamDir, "checkout", "--", "."], {
    stdio: "pipe",
  });
  const patches = readdirSync(patchesDir)
    .filter((f) => f.endsWith(".patch"))
    .sort();
  for (const patch of patches) {
    const patchPath = path.join(patchesDir, patch);
    if (gitApply(["--check", patchPath])) {
      gitApply([patchPath]);
      console.log(`[tasks-md] applied patch ${patch}`);
      continue;
    }
    throw new Error(
      `[tasks-md] patch ${patch} does not apply to upstream`,
    );
  }
}

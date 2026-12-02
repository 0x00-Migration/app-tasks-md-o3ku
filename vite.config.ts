import { defineConfig } from "vite";
import solidPlugin from "vite-plugin-solid";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { applyPatches } from "./scripts/apply-patches.mjs";

// Apply our patches to the upstream submodule before Vite reads sources.
// The upstream vite.config.js is bypassed entirely: it enables the PWA
// plugin (Service Workers are banned in Dopame apps) and builds for Docker.
applyPatches();

const repoDir = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(repoDir, "upstream/frontend");

export default defineConfig({
  // acdev invokes the Vite build with the project root, so the entry point
  // is the index.html at the repo root, which loads the upstream frontend
  // sources. The root config therefore does not set `root`.
  base: "",
  publicDir: path.join(frontendDir, "public"),
  plugins: [solidPlugin()],
  build: {
    target: "esnext",
    rollupOptions: {
      // acde:actions only exists from the next acdev release; keep the
      // dynamic import in the bundle so the page can try it at runtime
      // (and fall back gracefully when the import rejects).
      external: ["acde:actions"],
    },
  },
});

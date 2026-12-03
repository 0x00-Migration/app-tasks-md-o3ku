// Backend entry for the Dopame build: prepare the app data directory, then
// start the upstream Tasks.md Koa server (upstream/backend/server.js).
//
// The upstream server stores its data as plain files: one folder per lane
// under TASKS_DIR (one .md file per card) and tags/sort/images under
// CONFIG_DIR. Both default to paths under the backend's working directory,
// which in the Dopame runtime is the app data directory (ACDE_APP_DATA).
// We set them explicitly so card data always lands in the app data dir.
import { mkdir, writeFile, access } from "node:fs/promises";
import path from "node:path";

const appData = process.env.ACDE_APP_DATA || process.cwd();
const configDir = path.join(appData, "config");
const tasksDir = path.join(appData, "tasks");

process.env.CONFIG_DIR = configDir;
process.env.TASKS_DIR = tasksDir;
process.env.BASE_PATH = process.env.BASE_PATH || "";

await mkdir(path.join(configDir, "stylesheets"), { recursive: true });
await mkdir(path.join(configDir, "images"), { recursive: true });
await mkdir(tasksDir, { recursive: true });

// Seed the default stylesheet (adwaita theme), mirroring the Docker
// entrypoint. The frontend links stylesheets/custom.css; the built page
// ships a copy in its public files, and this is the copy the backend serves
// for the same path.
const customCss = path.join(configDir, "stylesheets", "custom.css");
try {
  await access(customCss);
} catch {
  await writeFile(customCss, "@import url(./color-themes/adwaita.css);\n");
}

// The upstream server listens on PORT when imported; the runtime rewrites
// listen() to the app's private socket.
await import("../upstream/backend/server.js");

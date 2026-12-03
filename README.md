# Tasks.md for Dopame OS

Migration of [Tasks.md](https://github.com/BaldissaraMatheus/Tasks.md) (MIT, version
3.3.0, commit `8f43374`) into a Dopame OS app, for the Star Hunter competition
(0x00 Community).

Tasks.md is a self-hosted, file-based task board: one folder per column, one
Markdown file per card. That fits the local-app model directly — the board
data lives in the app data directory as plain `.md` files.

Original license: MIT (see `upstream/LICENSE`, also copied to `LICENSE` at the
repo root).

## Install

Install the package built from this repo on Dopame OS — the CI
`package-<sha>` artifact, or run `acdev check` then `acdev build` locally.
Nothing else to install or configure: the backend is bundled into the
package, and the app data directory (`config/`, `tasks/`) is created on
first run. No accounts, no network access, no manual commands.

## What changed and why

The upstream project is kept unmodified in `upstream/` (git submodule, pinned
to tag `3.3.0`). Every change is a patch in `patches/`, applied at build time
by `scripts/apply-patches.mjs` (invoked from `vite.config.ts`, so it also runs
in CI). One patch per change:

| Patch | Change | Why |
| --- | --- | --- |
| `001-remove-confirm-dialogs.patch` | Keyboard delete (`d`) and bulk delete no longer call `confirm()`; they delete directly. | Dopame OS has no user-clickable dialog: `confirm()` always answers false, so those deletes would silently never happen. The card/lane menus already use an in-page confirm/cancel flow, which works unchanged. |
| `002-manager-operable-aria-labels.patch` | `aria-label` on the lane "+" (create card) and "⋮" (options) buttons, the card "⋮" button, the header search input, and the sort / tag-filter / view-mode / language selects. | Manager-operable bonus (+10): the manager AI reads page semantics (roles/names), not pixels. Icon-only buttons had only a `title` attribute. |
| `003-new-features.patch` | Three new features (see below): duplicate card, overdue-only filter, move card to another lane from the card menu. | New-feature bonus (+5 each). |
| `004-manager-actions.patch` | Registers manager-callable action handlers in `App.jsx` (`registerManagerActions`, called from `onMount`). | Manager-callable bonus (+15); see the 总管 section. |

Other migration work (in this repo, not patches):

- `vite.config.ts` — builds the upstream frontend (`upstream/frontend`) with
  the Solid plugin and **no PWA plugin**: the upstream Vite config enables
  `vite-plugin-pwa`, and Service Workers are banned in Dopame apps. The entry
  point is the repo-root `index.html`, which loads the upstream frontend
  sources. `acdev` invokes the Vite build with the project root, so the root
  config does not set `root`.
- `src/server.ts` — backend entry. It creates `config/` and `tasks/` under
  the app data directory (`ACDE_APP_DATA`), seeds
  `config/stylesheets/custom.css` (adwaita theme, mirroring the Docker
  entrypoint), sets `CONFIG_DIR`/`TASKS_DIR`, then starts the upstream Koa
  server (`upstream/backend/server.js`). The server listens on `PORT`; the
  runtime rewrites `listen()` to the app's private socket.
- `package.json` — one install for the whole repo: the upstream frontend and
  backend dependencies (exact versions from the upstream lockfiles), plus the
  editor dependencies the frontend imports through the nested
  `Stacks-Editor` submodule (ProseMirror, markdown-it, …). Two deliberate
  deviations from the upstream lockfiles: `solid-js` 1.9.20 (the upstream
  range `^1.6.10` resolves to it on a fresh install; 1.9.6 lacks the
  `setStyleProperty` export the current Solid compiler emits) and
  `babel-preset-solid` pinned to 1.9.6 (the upstream lockfile version).
  Dropped: `vite-plugin-pwa` and the `stacks-editor` file dependency (nothing
  imports it by bare specifier; the editor is imported by relative path).
- `acde.config.jsonc` — app id `tasks-md`, backend entry `src/server.ts`,
  manager-callable action declarations (see 总管).
- `.github/workflows/check.yml` — checkout with `submodules: recursive`, so
  CI also fetches the nested `Stacks-Editor` submodule (imported by relative
  path from the card editor).
- `LICENSE` — copy of the upstream MIT license. `icon.svg` — the upstream
  logo.

## Services

No external services are bundled or installed on site: the only service is
the app's own backend (below), which is bundled into the package and runs
inside the app.

- **Backend**: the upstream Koa server, bundled into `.acde/backend/server.js`
  and run by the backend runtime (Bun on acdev 0.1.3 — see Known issues for
  acdev 2.x). It serves the board API under `/_api` (lanes/cards as
  `resource`, tags, sort order, image upload) and serves uploaded images and
  the seeded stylesheet. It opens no TCP port of its own: the runtime maps
  its `listen()` to the app's private Unix socket, and only the app's own
  pages can reach it. The pages call it same-origin (`fetch('/_api/...')`).
- **Data**: plain files under the app data directory — `tasks/<lane>/<card>.md`
  (one file per card, content is the card's Markdown, tags as `[tag:name]`,
  due date as `[due:YYYY-MM-DD]`), `config/tags.json` (tag colors),
  `config/sort.json` (manual card order), `config/images/` (uploaded images),
  `config/stylesheets/custom.css` (theme).

## Core functions — how to verify

1. **新建、重命名、删除看板列**
   Click "New lane" in the header → a new lane appears (rename it inline).
   Open a lane's "⋮" menu → "Rename" / "Delete lane". Deleting a lane removes
   its folder under `tasks/`.
2. **新建卡片并拖到别的列，重开应用后位置不丢**
   Click a lane's "+" → a new card is created (rename it inline). Drag the
   card to another lane. Close the app and reopen it: the card is still in
   the target lane. On disk the card's `.md` file moved to the target lane's
   folder.
3. **卡片内容保存为应用数据目录下对应列文件夹里的 .md 文件**
   Open a card, type content, close the card. Check the app data directory:
   `tasks/<lane>/<card>.md` contains the text just typed.
4. **给卡片加标签，并按标签筛选**
   Open a card → "Add tag" → type a tag (or click an existing one). In the
   header, "Filter by tag" → pick the tag: only cards with that tag are
   shown; "No filter" shows all again.

## New features

- **Duplicate card** — card "⋮" menu → "Duplicate". Creates a copy in the
  same lane with the same content, tags and due date, named
  `<name> (copy)` (numbered if that name is taken).
- **Overdue-only filter** — header checkbox "Overdue only". Shows only cards
  whose due date is before today.
- **Move card to another lane from the menu** — card "⋮" menu →
  "Move to <lane>" for every other lane. Same result as dragging, without
  dragging.

Features the original already has (not claimed as new): keyword search, sort
by name/tags/due date/last updated/creation, tag filter, due dates, lane card
counts, selection mode with bulk operations, keyboard navigation, English and
Spanish UI, themes.

## 总管 (manager)

### 能操作 (operable)

Every core function is operable by reading the page and operating elements —
buttons, inputs, selects, lists and dialogs all carry readable names:

- Header: "Search" input, "Sort by" / "Filter by tag" / "View mode" /
  "Language" selects, "Overdue only" checkbox, "New lane" and "Select cards"
  buttons.
- Lane header: lane name, card count, "+" button ("Create card"), "⋮" button
  ("Show options") opening the lane menu ("Rename", "Delete card",
  "Delete lane").
- Card: card name (role `button`), "⋮" button ("Show options") opening the
  card menu ("Rename", "Duplicate", "Move to <lane>", "Delete").
- Card editor: content area, "Add tag", due-date input, tag list.
- Selection mode: bulk toolbar ("Add tags", "Remove tags", "Set due date",
  "Delete", "Clear selection").

### 能调用 (callable)

Four functions are declared in `acde.config.jsonc` under `actions`:

| Function | Parameters | Does |
| --- | --- | --- |
| `create_lane` | `name` | Creates a lane (core item 1). |
| `create_card` | `lane`, `name?`, `content?` | Creates a card in a lane (core item 2). |
| `move_card` | `card`, `lane` | Moves a card to another lane (core item 2). |
| `add_tag` | `card`, `tag` | Adds a tag to a card (core item 4). |

The handlers are registered by `registerManagerActions` in
`upstream/frontend/src/App.jsx` (patched in by `004-manager-actions.patch`)
and return `{ ok: true, output }` on success or
`{ error: { code, message } }` on failure. All four cover core-function
items, so the +15 callable bonus applies once the feature ships.

Status: `acde:actions` shipped with acdev 2.x (current 2.0.7), and the
handlers are written; on 0.1.3 the dynamic import rejects and the app runs
normally without them. One caveat, verified on local builds with both 0.1.3
and 2.0.7: the built package manifest (`.acde/package.json`) does not carry
the `actions` declarations — they live in `acde.config.jsonc`, and the
handler names are registered from the page — so whether the manager can call
them depends on how the acceptance tooling discovers actions.

## Known issues

- **Backend on acdev 2.x:** the backend is a Node.js program (the upstream
  Koa server, bundled by esbuild). It runs under Bun on acdev 0.1.3
  (verified), but it cannot start under the acde 2.x runtime, which does not
  provide Node.js builtins: the bundled server imports `node:fs/promises`
  and requires `node:module`, and running it under 2.0.7 fails with
  `TypeError: libacde: 'node:module' is Node's; acde has no Node`. The 2.0.7
  build itself warns about this (`backend cannot import node:fs/promises`).
  If acceptance packs with 0.1.3 this does not apply; if it packs with 2.x,
  the board's API will not respond. There is no in-repo fix: the backend
  entry has no runtime switch in `acde.config.jsonc`, and the upstream
  server cannot run without Node.js APIs.
- **Actions in the built manifest:** see the 总管 status note above.

## AI tools used

- Muse (Meta) — migration design, patches, adapter layer, README.
- No other AI tools were used.

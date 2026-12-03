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
- `src/server.ts` — backend entry for acdev 2.0.7: a native acde backend,
  a default export with a `fetch(request)` handler (no `listen()`, no Node,
  no Bun). It uses `acde:backend` (`info` + the `data` file API) to serve
  the same board API the frontend already calls same-origin
  (`/_api/resource`, `/_api/tags`, `/_api/sort`, `/_api/image`,
  `/_api/title`) over the same on-disk layout (`tasks/<lane>/<card>.md`,
  `config/tags.json`, `config/sort.json`, `config/images/`). The upstream
  Koa server is NOT used on this branch: the acde backend API has
  read/write/mkdir/list only — no delete, no rename, no stat — so deletes
  and renames are implemented with tombstones (see Known issues), and
  `lastUpdated`/`createdAt` are always null. The backend is configured
  with `lifetime: "app"`, so a page reload does not restart it. The old
  Koa/Bun backend is preserved on branch `acdev-0.1.3`.
- `package.json` — one install for the whole repo: the upstream frontend
  dependencies (exact versions from the upstream lockfiles), plus the
  editor dependencies the frontend imports through the nested
  `Stacks-Editor` submodule (ProseMirror, markdown-it, …). The backend no
  longer uses Node packages — it is a native acde module — so the Koa stack
  (`koa`, `@koa/*`, `koa-bodyparser`, `koa-mount`, `koa-static`) was dropped
  on this branch (it lives on in `upstream/backend/` and on the
  `acdev-0.1.3` branch). Two deliberate
  deviations from the upstream lockfiles: `solid-js` 1.9.20 (the upstream
  range `^1.6.10` resolves to it on a fresh install; 1.9.6 lacks the
  `setStyleProperty` export the current Solid compiler emits) and
  `babel-preset-solid` pinned to 1.9.6 (the upstream lockfile version).
  Dropped: `vite-plugin-pwa` and the `stacks-editor` file dependency (nothing
  imports it by bare specifier; the editor is imported by relative path).
- `acde.config.jsonc` — app id `tasks-md`, entry `index.html`, backend
  entry `src/server.ts` with `lifetime: "app"`, manager-callable action
  declarations (see 总管). Note: the explicit `"entry"` is required — with
  no entry, `acdev check` misclassifies `src/server.ts` and rejects the
  `acde:backend` import. The bundled `acde.config.schema.json` is the
  2.0.7 template schema (the old one predates `actions`/`lifetime`). The
  SDK is kept in the project as `.acde-sdk` (copied from the installed
  acdev 2.0.7, as `acdev new` does); `package.json` references it as
  `file:./.acde-sdk`.
- `.github/workflows/check.yml` — checkout with `submodules: recursive`, so
  CI also fetches the nested `Stacks-Editor` submodule (imported by relative
  path from the card editor). It pins `ACDEV_VERSION: 2.0.7` (the 0.1.3
  installer is broken with the current install.sh).
- `LICENSE` — copy of the upstream MIT license. `icon.svg` — the upstream
  logo.

## Services

No external services are bundled or installed on site: the only service is
the app's own backend (below), which is bundled into the package and runs
inside the app.

- **Backend**: a native acde backend (`src/server.ts`), compiled into
  `.acde/backend/src/server.mjs` and run by the acde runtime — no Node, no
  Bun, no Koa. It serves the board API under `/_api` (lanes/cards as
  `resource`, tags, sort order, image upload) and serves uploaded images.
  It opens no port and calls no `listen()`: the runtime routes the app's
  same-origin fetches to its `fetch()` handler, and only the app's own
  pages can reach it. The pages call it same-origin (`fetch('/_api/...')`).
- **Data**: plain files under the app data directory — `tasks/<lane>/<card>.md`
  (one file per card, content is the card's Markdown, tags as `[tag:name]`,
  due date as `[due:YYYY-MM-DD]`), `config/tags.json` (tag colors),
  `config/sort.json` (manual card order), `config/images/` (uploaded images),
  `config/stylesheets/custom.css` (theme).

## Core functions — how to verify

1. **新建、重命名、删除看板列**
   Click "New lane" in the header → a new lane appears (rename it inline).
   Open a lane's "⋮" menu → "Rename" / "Delete lane". Deleting a lane
   removes it from the board; the folder stays on disk as a tombstone (the
   backend data API cannot delete — see Known issues).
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
handlers are written. Verified on a local 2.0.7 build: the built package
manifest (`.acde/package.json`) DOES carry all four `actions` declarations
(the 0.1.3 build dropped them). The remaining unknown is whether the
manager actually calls them at acceptance — `acdev action` is not
implemented in this 2.0.7 CLI, so the call path cannot be exercised locally.

## Known issues

- **Deletes and renames leave tombstones on disk.** The acde backend data
  API (`acde:backend`) has `readFile`/`writeFile`/`mkdir`/`list` only — no
  delete, no rename. Deleting a card overwrites its `.md` file with a
  tombstone marker; deleting a lane writes a `.acde-deleted` marker file in
  it; renames copy the content and tombstone the old path. The board hides
  tombstoned entries, so behaviour matches the original, but deleted files
  are not reclaimed from the data directory. A lane named `*.md` is treated
  as a card by the rename/delete routing (lanes are detected by suffix).
- **No file times.** There is no stat API, so `lastUpdated`/`createdAt`
  are always null in API responses. The page tolerates missing values, but
  sorting by last-updated or creation date degrades to insertion order.
- **Image upload relies on `Request.formData()`.** Verified in Bun, not yet
  in the real acde backend context (the backend handler receives a standard
  web `Request`; the official template uses `Response`/`URL`, so the web
  APIs are expected to be present).
- **Packaged-app run not yet verified on real Dopame OS.** `acdev check`
  and `acdev build` pass on 2.0.7, and the backend logic is verified at API
  level (38 checks: all four core items, tags, sort, image upload, rename
  and delete flows, reload persistence). But the packaged app has not been
  launched in a real session here: this VM has no display, `acdev run`
  cannot exercise backend modules (they are only granted `acde:backend`
  inside an app session), and the Simular box / Dopame guest paths were
  unavailable. The old 0.1.3 backend is preserved on branch `acdev-0.1.3`.
- **`acdev check` needs an explicit entry.** With no `"entry"` in
  `acde.config.jsonc`, check misclassifies `src/server.ts` and rejects the
  `acde:backend` import (`acde:backend is not a system module`); adding
  `"entry": "index.html"` fixes it. `acdev sdk update` is documented but
  not implemented in this 2.0.7 CLI, so `.acde-sdk` was copied from the
  installed SDK by hand.

## AI tools used

- Muse (Meta) — migration design, patches, adapter layer, README.
- No other AI tools were used.

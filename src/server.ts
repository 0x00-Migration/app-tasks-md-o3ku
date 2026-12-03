/// <reference types="@acde/api/app" />
// Backend for the Dopame build (acdev 2.0.7): a native acde backend, no
// Node/Bun. Default export with a fetch() handler; the page reaches it with
// same-origin fetch('/_api/...').
//
// Data lives as plain files under the app data dir (info.dataDir), in the
// same layout the upstream Tasks.md server uses, so the frontend and the
// data format do not change:
//   tasks/<lane>/<card>.md        one file per card
//   config/tags.json              tag colours, keyed by board path
//   config/sort.json              manual lane/card order, keyed by board path
//   config/images/<uuid>.<ext>    uploaded images
//   config/stylesheets/custom.css seeded stylesheet
//
// API (same paths the frontend already calls, same response shapes):
//   GET    /_api/title            -> "" (text)
//   GET    /_api/tags/*           -> JSON object ({} when missing)
//   PATCH  /_api/tags/*           -> merge body into tags.json, 204
//   GET    /_api/sort/*           -> JSON object ({} when missing)
//   PUT    /_api/sort/*           -> merge body into sort.json, 200
//   GET    /_api/resource/*       -> [{name, files: [{name, content,
//                                  lastUpdated, createdAt}]}]
//   POST   /_api/resource/*       -> {isFile} ? write file : mkdir, 201
//   PATCH  /_api/resource/*       -> {newPath?, content?} rename/write, 204
//   DELETE /_api/resource/*       -> delete file or lane, 204
//   POST   /_api/image            -> multipart upload, 200 + image name
//   GET    /_api/image/*          -> image bytes
//
// Differences from the upstream Koa server (forced by the acde backend API):
// - acde:backend's data API has readFile/writeFile/mkdir/list only: no
//   delete, no rename, no stat. Deletes and renames are implemented with
//   tombstones (see below); lastUpdated/createdAt are always null because
//   file times cannot be read (the page tolerates missing values and sorts
//   them as "").
// - No setInterval cleanup of unused images (skipped; orphans accumulate).
// - No CORS / body-parser / static middleware: same-origin, single handler.
import { info, data } from 'acde:backend'

const enc = new TextEncoder()
const dec = new TextDecoder()

// A deleted card's file is overwritten with exactly this content; the list
// handler filters such files out. A deleted lane gets a marker file
// tasks/<lane>/.acde-deleted containing "1" ("0" = alive). Tombstones stay
// on disk (the data API cannot delete); recreating a lane tombstones any
// leftover .md files inside it, so a recreated lane starts empty.
const CARD_TOMBSTONE = '\0ACDE-TOMBSTONE\0'
const LANE_MARKER = '.acde-deleted'

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' }

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: JSON_HEADERS })
}

function text(body: string, status = 200, contentType = 'text/plain; charset=utf-8'): Response {
  return new Response(body, { status, headers: { 'content-type': contentType } })
}

async function readText(path: string): Promise<string | null> {
  try {
    return dec.decode(await data.readFile(path))
  } catch {
    return null
  }
}

async function readJson<T>(path: string, fallback: T): Promise<T> {
  const raw = await readText(path)
  if (raw === null) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

async function writeText(path: string, content: string): Promise<void> {
  await data.writeFile(path, enc.encode(content))
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await writeText(path, JSON.stringify(value))
}

async function mkdirQuiet(path: string): Promise<void> {
  try {
    await data.mkdir(path)
  } catch {
    // Already exists (or the runtime creates parents implicitly); the
    // following write will fail loudly if the directory is really missing.
  }
}

function isSafePath(rel: string): boolean {
  return rel.split('/').every((seg) => seg !== '..' && seg !== '')
}

function decodePath(raw: string): string | null {
  if (raw === '') return ''
  try {
    const decoded = decodeURIComponent(raw)
    return isSafePath(decoded) ? decoded : null
  } catch {
    return null
  }
}

function sanitizeNewPath(raw: string): string {
  // Mirror the upstream server: replace <>:"/\|?*# with a space.
  return raw.replaceAll(/<>:"\/\\\|\?\*#/g, ' ')
}

function contentTypeForImage(name: string): string {
  const ext = name.split('.').at(-1)?.toLowerCase() ?? ''
  switch (ext) {
    case 'png': return 'image/png'
    case 'jpg':
    case 'jpeg': return 'image/jpeg'
    case 'gif': return 'image/gif'
    case 'webp': return 'image/webp'
    case 'svg': return 'image/svg+xml'
    case 'avif': return 'image/avif'
    case 'bmp': return 'image/bmp'
    case 'ico': return 'image/x-icon'
    default: return 'application/octet-stream'
  }
}

function newImageId(): string {
  // crypto.randomUUID is not available in the acde backend runtime.
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

// --- seeding (idempotent; runs once per backend lifetime) ---
let seeded: Promise<void> | null = null
function ensureSeeded(): Promise<void> {
  if (!seeded) {
    seeded = (async () => {
      // data.mkdir does not promise to create parents: create each level.
      await mkdirQuiet('tasks')
      await mkdirQuiet('config')
      await mkdirQuiet('config/images')
      await mkdirQuiet('config/stylesheets')
      const customCss = await readText('config/stylesheets/custom.css')
      if (customCss === null) {
        await writeText(
          'config/stylesheets/custom.css',
          '@import url(./color-themes/adwaita.css);\n',
        )
      }
    })().catch(() => {
      // Seeding failed; retry on the next request instead of giving up.
      seeded = null
    })
  }
  return seeded
}

// --- lanes / cards ---

async function isLaneDeleted(lane: string): Promise<boolean> {
  const marker = await readText(`tasks/${lane}/${LANE_MARKER}`)
  return marker === '1'
}

async function listLanes(): Promise<string[]> {
  let names: string[]
  try {
    names = await data.list('tasks')
  } catch {
    return []
  }
  const lanes: string[] = []
  for (const name of names) {
    if (name.startsWith('.')) continue
    // A lane is a directory: listing it must succeed. A stray file in
    // tasks/ is skipped.
    try {
      await data.list(`tasks/${name}`)
    } catch {
      continue
    }
    if (await isLaneDeleted(name)) continue
    lanes.push(name)
  }
  return lanes
}

async function listLaneFiles(lane: string): Promise<{ name: string; content: string; lastUpdated: null; createdAt: null }[]> {
  let names: string[]
  try {
    names = await data.list(`tasks/${lane}`)
  } catch {
    return []
  }
  const files: { name: string; content: string; lastUpdated: null; createdAt: null }[] = []
  for (const name of names) {
    if (!name.endsWith('.md') || name.startsWith('.')) continue
    const content = await readText(`tasks/${lane}/${name}`)
    if (content === null || content === CARD_TOMBSTONE) continue
    files.push({
      name: name.slice(0, -3),
      content,
      // No stat API in acde:backend, so file times are unavailable.
      lastUpdated: null,
      createdAt: null,
    })
  }
  return files
}

async function getResource(subPath: string): Promise<Response> {
  // subPath is the board path ("" in this app); lanes live directly under
  // tasks/. Nested boards are not used by the frontend.
  if (subPath !== '') return json([])
  const lanes = await listLanes()
  const out = []
  for (const lane of lanes) {
    out.push({ name: lane, files: await listLaneFiles(lane) })
  }
  return json(out)
}

async function createResource(subPath: string, request: Request): Promise<Response> {
  let body: { isFile?: unknown; content?: unknown } = {}
  const rawBody = await request.text()
  if (rawBody) {
    try {
      body = JSON.parse(rawBody)
    } catch {
      return text('invalid json', 400)
    }
  }
  if (body.isFile) {
    const parent = subPath.split('/').slice(0, -1).join('/')
    if (parent) await mkdirQuiet(`tasks/${parent}`)
    await writeText(
      `tasks/${subPath}`,
      typeof body.content === 'string' ? body.content : '',
    )
  } else {
    // A lane (or nested directory). Only a top-level lane gets the
    // alive-marker + leftover-file tombstoning.
    await mkdirQuiet(`tasks/${subPath}`)
    if (!subPath.includes('/')) {
      await writeText(`tasks/${subPath}/${LANE_MARKER}`, '0')
      let names: string[] = []
      try {
        names = await data.list(`tasks/${subPath}`)
      } catch {
        names = []
      }
      for (const name of names) {
        if (name.endsWith('.md') && !name.startsWith('.')) {
          await writeText(`tasks/${subPath}/${name}`, CARD_TOMBSTONE)
        }
      }
    }
  }
  return text('', 201)
}

async function isDirectory(rel: string): Promise<boolean> {
  try {
    await data.list(rel)
    return true
  } catch {
    return false
  }
}

async function updateResource(subPath: string, request: Request): Promise<Response> {
  const rawBody = await request.text()
  let body: { newPath?: unknown; content?: unknown } = {}
  if (rawBody) {
    try {
      body = JSON.parse(rawBody)
    } catch {
      return text('invalid json', 400)
    }
  }
  const rawNewPath = typeof body.newPath === 'string' ? sanitizeNewPath(body.newPath) : null
  // newPath arrives with the board prefix ("" here) and no leading slash
  // after the frontend builds it; normalise a leading "/" away.
  const newPath = rawNewPath === null ? null : rawNewPath.replace(/^\//, '')
  let target = subPath
  if (newPath !== null && newPath !== subPath) {
    const newTarget = decodePath(newPath)
    if (newTarget === null) return text('invalid path', 400)
    const oldIsLane = !subPath.endsWith('.md')
    if (oldIsLane) {
      // Lane rename: copy every entry, then tombstone the old lane.
      await mkdirQuiet(`tasks/${newTarget}`)
      let names: string[] = []
      try {
        names = await data.list(`tasks/${subPath}`)
      } catch {
        names = []
      }
      for (const name of names) {
        let bytes: Uint8Array | null = null
        try {
          bytes = await data.readFile(`tasks/${subPath}/${name}`)
        } catch {
          continue
        }
        await data.writeFile(`tasks/${newTarget}/${name}`, bytes)
      }
      await writeText(`tasks/${newTarget}/${LANE_MARKER}`, '0')
      await writeText(`tasks/${subPath}/${LANE_MARKER}`, '1')
    } else {
      // Card rename / move to another lane: copy, then tombstone the old file.
      const parent = newTarget.split('/').slice(0, -1).join('/')
      if (parent) await mkdirQuiet(`tasks/${parent}`)
      const content = await readText(`tasks/${subPath}`)
      if (content === null) return text('not found', 404)
      await writeText(`tasks/${newTarget}`, content)
      await writeText(`tasks/${subPath}`, CARD_TOMBSTONE)
    }
    target = newTarget
  }
  if (typeof body.content === 'string') {
    await writeText(`tasks/${target}`, body.content)
  }
  return text('', 204)
}

async function deleteResource(subPath: string): Promise<Response> {
  if (subPath.endsWith('.md')) {
    await writeText(`tasks/${subPath}`, CARD_TOMBSTONE)
  } else {
    await writeText(`tasks/${subPath}/${LANE_MARKER}`, '1')
  }
  return text('', 204)
}

// --- tags / sort ---

async function getTags(subPath: string): Promise<Response> {
  const tags = await readJson<Record<string, unknown>>('config/tags.json', {})
  return json(tags[subPath] ?? {})
}

async function updateTags(subPath: string, request: Request): Promise<Response> {
  const tags = await readJson<Record<string, unknown>>('config/tags.json', {})
  const body = await request.text()
  tags[subPath] = body ? JSON.parse(body) : {}
  await writeJson('config/tags.json', tags)
  return text('', 204)
}

async function getSort(subPath: string): Promise<Response> {
  const sort = await readJson<Record<string, unknown>>('config/sort.json', {})
  return json(sort[subPath] ?? {})
}

async function updateSort(subPath: string, request: Request): Promise<Response> {
  const sort = await readJson<Record<string, unknown>>('config/sort.json', {})
  const body = await request.text()
  sort[subPath] = body ? JSON.parse(body) : {}
  await writeJson('config/sort.json', sort)
  return text('', 200)
}

// --- images ---

async function uploadImage(request: Request): Promise<Response> {
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return text('expected multipart form data', 400)
  }
  const file = form.get('file')
  if (!file || typeof file === 'string') return text('no file', 400)
  const originalName: string = file.name || 'file'
  const ext = originalName.split('.').at(-1) ?? ''
  const name = `${newImageId()}.${ext}`
  await mkdirQuiet('config/images')
  await data.writeFile(`config/images/${name}`, new Uint8Array(await file.arrayBuffer()))
  return text(name, 200)
}

async function serveImage(name: string): Promise<Response> {
  let bytes: Uint8Array
  try {
    bytes = await data.readFile(`config/images/${name}`)
  } catch {
    return text('not found', 404)
  }
  return new Response(bytes as unknown as BodyInit, {
    status: 200,
    headers: { 'content-type': contentTypeForImage(name) },
  })
}

// --- router ---

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      await ensureSeeded()
      const url = new URL(request.url)
      const path = url.pathname
      if (!path.startsWith('/_api')) return text('not found', 404)
      const rest = path.slice('/_api'.length) // e.g. "/resource/Todo/card.md"
      const method = request.method

      if (rest === '/title' && method === 'GET') return text('')
      if (rest === '/tags' || rest.startsWith('/tags/')) {
        const sub = rest.slice('/tags'.length)
        if (method === 'GET') return getTags(sub)
        if (method === 'PATCH') return updateTags(sub, request)
      }
      if (rest === '/sort' || rest.startsWith('/sort/')) {
        const sub = rest.slice('/sort'.length)
        if (method === 'GET') return getSort(sub)
        if (method === 'PUT') return updateSort(sub, request)
      }
      if (rest === '/resource' || rest.startsWith('/resource/')) {
        const raw = rest === '/resource' ? '' : rest.slice('/resource/'.length)
        const sub = decodePath(raw)
        if (sub === null) return text('invalid path', 400)
        if (method === 'GET') return getResource(sub)
        if (method === 'POST') return createResource(sub, request)
        if (method === 'PATCH') return updateResource(sub, request)
        if (method === 'DELETE') return deleteResource(sub)
      }
      if (rest === '/image' && method === 'POST') return uploadImage(request)
      if (rest.startsWith('/image/') && method === 'GET') {
        const name = decodePath(rest.slice('/image/'.length))
        if (name === null) return text('invalid path', 400)
        return serveImage(name)
      }
      return text('not found', 404)
    } catch (err) {
      return text(`backend error: ${err instanceof Error ? err.message : String(err)}`, 500)
    }
  },
}

// Referenced so the data dir is visible in one place: the backend reads and
// writes only under info.dataDir (paths above are relative to it).
void info.dataDir

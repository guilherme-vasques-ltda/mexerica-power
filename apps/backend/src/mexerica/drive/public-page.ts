// What a public link opens (MEP-2214): one plain page of this server, with a name, a size and a
// download. Nothing a person stored is ever shown inside it, so no HTML, SVG or script runs here.
import { escapeHtml } from '@/lib/html'
import { BRAND_NAME } from '@/mexerica/brand'
import { browserFavicon } from '@/mexerica/browser-brand'
import { browserPage } from '@/mexerica/browser-page'

import { listFiles, providerFor } from '../bot-storage/files'
import { sharedFolder } from '../bot-storage/names'
import { attachment } from '../bot-storage/objects'
import { storageFiles } from '../bot-storage/store'
import external from '../external-mcp/copy.json'
import { callerOverLimit } from '../external-mcp/limits'
import { pageHeaders, pageLanguage } from '../external-mcp/pages'

import { documentsIn } from './folders'
import copyJson from './public-copy.json'
import { linkedItem, openPublicLink } from './public-links'
import { documents, readContent } from './storage'

import type { BotStorageContext } from '../bot-storage/files'
import type { StorageFile, StorageSpace } from '../bot-storage/types'
import type { SupportedLanguage } from '@/mexerica/error-copy'
import type { Context, Hono } from 'hono'

type Copy = keyof (typeof copyJson)['en']
type Opened = NonNullable<Awaited<ReturnType<typeof openPublicLink>>>

const copies: Record<SupportedLanguage, Record<Copy, string>> = copyJson
const PAGES_PER_MINUTE = 120

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)
// Cloudflare's Email Obfuscation would swap an address in a name for a script the page's CSP blocks.
const named = (name: string) => `<!--email_off--><bdi>${escapeHtml(name)}</bdi><!--/email_off-->`

function sizeText(lang: SupportedLanguage, bytes: number) {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte']
  const step = Math.min(3, Math.floor(Math.log2(Math.max(1, bytes)) / 10))

  return new Intl.NumberFormat(lang, {
    style: 'unit',
    unit: units[step],
    unitDisplay: step ? 'short' : 'long',
    maximumFractionDigits: 1,
  }).format(bytes / 1024 ** step)
}

function page(c: Context, heading: string, body: string, status: 200 | 404 | 429 | 503 = 200) {
  pageHeaders(c)
  c.header('X-Robots-Tag', 'noindex, nofollow')

  return c.html(
    browserPage({
      lang: pageLanguage(c),
      title: `${escapeHtml(heading)} · ${BRAND_NAME}`,
      heading: named(heading),
      body,
      favicon: browserFavicon,
    }),
    status,
  )
}

const say = (c: Context, key: Copy) => copies[pageLanguage(c)][key]
const gone = (c: Context) => page(c, say(c, 'gone'), '', 404)
const alert = (c: Context) => `<p role="alert">${escapeHtml(say(c, 'offline'))}</p>`

/** Kept on a computer that is off, or marked as unavailable: nothing to download for now. */
async function reachable(ctx: BotStorageContext, file: StorageFile | null) {
  if (file?.state !== 'ready') return false
  try {
    await (await providerFor(ctx, file.location)).reachable?.()

    return true
  } catch {
    return false
  }
}

async function itemPage(
  c: Context,
  ctx: BotStorageContext,
  name: string,
  file: StorageFile | null,
  href: string,
) {
  if (!file || !(await reachable(ctx, file))) return page(c, name, alert(c), 503)
  const size = sizeText(pageLanguage(c), file.size)

  return page(
    c,
    name,
    `<p class="dest">${escapeHtml(size)}</p><a class="btn" href="${href}">${escapeHtml(say(c, 'download'))}</a>`,
  )
}

const documentName = (title: string) => `${title}.md`

async function folderPage(c: Context, space: StorageSpace, root: string, token: string) {
  const inside = c.req.query('in') ?? ''
  const folder = inside ? sharedFolder(`${root}/${inside}`) : root

  if (folder === null || !(await linkedItem(space, 'folder', folder))) return gone(c)
  const here = `/mexerica-storage/public/${token}`
  const [{ files, folders }, rows] = await Promise.all([
    listFiles(space, folder),
    documents()
      .find(documentsIn(space, folder), { projection: { 'head.title': 1, 'head.folder': 1 } })
      .toArray(),
  ])
  const names = new Set(folders)

  for (const { head } of rows)
    if (head.folder !== folder) names.add(head.folder.slice(folder.length + 1).split('/')[0] ?? '')
  const to = (path: string) => (path ? `${here}?in=${encodeURIComponent(path)}` : here)
  const item = (href: string, name: string, note = '') =>
    `<li><a href="${href}">${named(name)}</a><small>${escapeHtml(note)}</small></li>`
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
  const items = [
    ...[...names]
      .map((name) => ({ name, html: item(to(inside ? `${inside}/${name}` : name), `${name}/`) }))
      .sort(byName),
    ...[
      ...rows
        .filter(({ head }) => head.folder === folder)
        .map(({ _id, head: { title } }) => ({
          name: title,
          html: item(`${here}/documents/${_id}`, documentName(title)),
        })),
      ...files.map(({ id, name, size }) => ({
        name,
        html: item(`${here}/files/${id}`, name, sizeText(pageLanguage(c), size)),
      })),
    ].sort(byName),
  ]
  const up = inside.includes('/') ? inside.slice(0, inside.lastIndexOf('/')) : ''
  const back = inside ? `<p><a href="${to(up)}">${escapeHtml(say(c, 'back'))}</a></p>` : ''

  return page(
    c,
    baseName(folder),
    back +
      (items.length
        ? `<ul class="items">${items.map(({ html }) => html).join('')}</ul>`
        : `<p class="dest">${escapeHtml(say(c, 'empty'))}</p>`),
  )
}

const within = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`)

/** The file or document an address may hand over: its own item, or one inside its folder. */
async function reached({ space, target }: Opened, kind: 'file' | 'document', id: string) {
  const found = await linkedItem(space, kind, id)

  if (!found || found.kind === 'folder') return null
  if (target.kind === 'folder') {
    const folder = found.kind === 'file' ? found.file.folder : found.row.head.folder

    return within(folder, target.folder) ? found : null
  }
  const own = target.kind === 'file' ? target.file._id : target.row._id

  return target.kind === kind && own === id ? found : null
}

async function download(
  ctx: BotStorageContext,
  item: NonNullable<Awaited<ReturnType<typeof reached>>>,
) {
  if (item.kind === 'document') {
    const bytes = new TextEncoder().encode(await readContent(ctx, item.row.teamId, item.row.head))

    return attachment(documentName(item.row.head.title), bytes, bytes.byteLength)
  }
  if (item.file.state !== 'ready') return null
  const stored = await (await providerFor(ctx, item.file.location)).read(item.file.objectKey)

  return stored && attachment(item.file.name, stored.body, stored.size)
}

/** `ready` answers null while public links are off. Mounted at the root, as the file tickets are. */
export function registerPublicPages(app: Hono, ready: () => BotStorageContext | null) {
  const base = '/public/:token'
  const enter = async (c: Context) => {
    const ctx = ready()

    if (!ctx) return gone(c)
    if (await callerOverLimit(c, 'drive-link', PAGES_PER_MINUTE, 60))
      return page(c, external[pageLanguage(c)].tooMany, '', 429)
    const opened = await openPublicLink(c.req.param('token') ?? '')

    return opened ? { ctx, opened } : gone(c)
  }

  app.get(base, async (c) => {
    const entered = await enter(c)

    if (entered instanceof Response) return entered
    const { ctx, opened } = entered
    const { space, target } = opened
    const token = c.req.param('token')
    const here = `/mexerica-storage/public/${token}`

    if (target.kind === 'folder') return folderPage(c, space, target.folder, token)
    if (target.kind === 'file')
      return itemPage(c, ctx, target.file.name, target.file, `${here}/files/${target.file._id}`)
    const { _id, head } = target.row
    const file = await storageFiles().findOne({ _id: head.fileId })

    return itemPage(c, ctx, documentName(head.title), file, `${here}/documents/${_id}`)
  })

  for (const [path, kind] of [
    ['files', 'file'],
    ['documents', 'document'],
  ] as const)
    app.get(`${base}/${path}/:id`, async (c) => {
      const entered = await enter(c)

      if (entered instanceof Response) return entered
      const item = await reached(entered.opened, kind, c.req.param('id') ?? '')

      if (!item) return gone(c)
      const name = item.kind === 'file' ? item.file.name : documentName(item.row.head.title)
      const response = await download(entered.ctx, item).catch(() => null)

      return response ?? page(c, name, alert(c), 503)
    })
}

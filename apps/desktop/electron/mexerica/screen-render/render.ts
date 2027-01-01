// One HTML screen to one PNG and its small JPEG copy, on this computer's own Chromium: an offscreen
// window with an in-memory session, no network, no scripts, no preload. The same walls as
// `report-pdf.ts`.
import { randomUUID } from 'node:crypto'

import { BrowserWindow, nativeImage, session } from 'electron'

import { distinct, fontWarnings, layoutWarnings, placeWarnings } from './checks.ts'
import { measure, SNAPSHOT_STYLES, styleReader } from './layout.ts'
import { looseDashes, roomForAccents } from './polish.ts'

import type { ScreenWarning, UsedFont } from './checks.ts'
import type { Snapshot } from './layout.ts'
import type { DrawnScreen, Screen } from './stream.ts'

const SCHEME = 'mexerica-screen'
const TIMEOUT_MS = 30_000
const MAX_TEXT_NODES = 400
/** Moving one line can bring the next one closer, so it is measured again. */
const POLISH_ROUNDS = 4
/** The copy the Agent looks at: enough to see what sits on what, small in the answer. */
const PREVIEW_SIDE = 720
const PREVIEW_QUALITY = 80
const policy = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  'img-src data:',
  'font-src data:',
  "base-uri 'none'",
  "form-action 'none'",
  'sandbox',
].join('; ')

const documents = new Map<string, string>()
let isolated: Electron.Session | undefined

function screenSession() {
  const made = session.fromPartition('mexerica-screen-render', { cache: false })

  made.setPermissionCheckHandler(() => false)
  made.setPermissionRequestHandler((_contents, _permission, done) => done(false))
  made.webRequest.onBeforeRequest((request, done) => {
    done({ cancel: !request.url.startsWith(`${SCHEME}:`) && !request.url.startsWith('data:') })
  })
  made.protocol.handle(SCHEME, (request) => {
    const html = documents.get(request.url)

    if (!html) return new Response(null, { status: 404 })
    documents.delete(request.url)

    return new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': policy,
        'Cache-Control': 'no-store',
      },
    })
  })
  made.on('will-download', (event) => event.preventDefault())

  return made
}

type Node = {
  nodeId: number
  nodeType: number
  nodeName: string
  nodeValue: string
  children?: Node[]
  pseudoElements?: Node[]
}

/** The elements that draw text of their own, and that text. */
function textNodes(node: Node, found: { nodeId: number; text: string }[] = []) {
  if (['HEAD', 'STYLE', 'SCRIPT', 'TITLE'].includes(node.nodeName)) return found
  const own = (node.children ?? [])
    .filter((child) => child.nodeType === 3)
    .map((child) => child.nodeValue)
    .join(' ')

  if (own.trim() || node.nodeName.startsWith('::')) found.push({ nodeId: node.nodeId, text: own })
  for (const child of [...(node.children ?? []), ...(node.pseudoElements ?? [])])
    textNodes(child, found)

  return found
}

function previewOf(png: Buffer) {
  const image = nativeImage.createFromBuffer(png)
  const { width, height } = image.getSize()
  const side = width >= height ? { width: PREVIEW_SIDE } : { height: PREVIEW_SIDE }

  return image.resize({ ...side, quality: 'good' }).toJPEG(PREVIEW_QUALITY)
}

type Send = <T>(method: string, params?: object) => Promise<T>

const snapshotOf = (send: Send) =>
  send<Snapshot>('DOMSnapshot.captureSnapshot', { computedStyles: SNAPSHOT_STYLES })

/** Takes out a dash drawn by `::before` or `::after`, which has no style of its own to change. */
const NO_PSEUDO = ['before', 'after']
  .map((name) => `[data-sem-${name}]::${name}{display:none!important}`)
  .join('')

/** Sets an attribute, which needs no script in the page; a style is added to the one there is. */
async function change(send: Send, backendNodeId: number, name: string, value: string) {
  const { nodeIds } = await send<{ nodeIds: number[] }>('DOM.pushNodesByBackendIdsToFrontend', {
    backendNodeIds: [backendNodeId],
  })
  const [nodeId] = nodeIds
  const { attributes } = await send<{ attributes: string[] }>('DOM.getAttributes', { nodeId })
  const at = attributes.findIndex((each, place) => place % 2 === 0 && each === name)
  const before = at < 0 || name !== 'style' ? '' : `${attributes[at + 1] ?? ''};`

  await send('DOM.setAttributeValue', { nodeId, name, value: before + value })
}

/** Gives accents their room and takes loose dashes out, then hands over the screen as it is now. */
async function polish(send: Send, screen: Screen) {
  const warnings: ScreenWarning[] = []
  let snapshot = await snapshotOf(send)

  for (let round = 0; round < POLISH_ROUNDS; round++) {
    const { lines, shapes } = measure(snapshot)
    const { nodes, layout } = snapshot.documents[0]!
    const idOf = (node: number) => nodes.backendNodeId?.[node]
    const nameOf = (node: number) => snapshot.strings[nodes.nodeName[node] ?? -1] ?? ''
    const style = styleReader(snapshot, snapshot.documents[0]!)
    const dashes = looseDashes(shapes, screen.width)
    const changes = [
      ...dashes.map(({ node }) => {
        const pseudo = /^::(before|after)$/u.exec(nameOf(node))?.[1]

        return pseudo
          ? { node: nodes.parentIndex[node]!, name: `data-sem-${pseudo}`, value: '' }
          : { node, name: 'style', value: 'display:none!important' }
      }),
      ...roomForAccents(lines).map(({ block, kind, value }) => {
        const now =
          kind === 'padding-top'
            ? Number.parseFloat(style(layout.nodeIndex.indexOf(block), kind)) || 0
            : 0

        return { node: block, name: 'style', value: `${kind}:${String(now + value)}px!important` }
      }),
    ]

    if (!changes.length) break
    for (const { node, name, value } of changes) {
      const id = idOf(node)

      if (id !== undefined) await change(send, id, name, value)
    }
    if (dashes.length)
      warnings.push({ tipo: 'traco_retirado', trecho: `${String(dashes.length)} de enfeite` })
    snapshot = await snapshotOf(send)
  }

  return { snapshot, warnings }
}

async function capture(page: Electron.WebContents, screen: Screen): Promise<DrawnScreen> {
  page.debugger.attach('1.3')
  const send: Send = <T>(method: string, params?: object) =>
    page.debugger.sendCommand(method, params) as Promise<T>
  const { width, height } = screen

  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await send('DOM.enable')
  await send('CSS.enable')
  await send('DOM.getDocument', { depth: 0 })
  const { snapshot, warnings } = await polish(send, screen)
  const { data } = await send<{ data: string }>('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: 0, width, height, scale: 1 },
  })
  // Read after the changes: a dash taken out is no longer a node.
  const { root } = await send<{ root: Node }>('DOM.getDocument', { depth: -1 })
  const used: { text: string; fonts: UsedFont[] }[] = []

  for (const { nodeId, text } of textNodes(root).slice(0, MAX_TEXT_NODES)) {
    const { fonts } = await send<{ fonts: UsedFont[] }>('CSS.getPlatformFontsForNode', { nodeId })

    used.push({ text, fonts })
  }
  const png = Buffer.from(data, 'base64')

  return {
    png,
    preview: previewOf(png),
    warnings: distinct([
      ...layoutWarnings(snapshot, screen),
      ...placeWarnings(snapshot),
      ...warnings,
      ...fontWarnings(used),
    ]),
  }
}

export async function renderScreen(screen: Screen, fonts: string): Promise<DrawnScreen> {
  isolated ??= screenSession()
  const url = `${SCHEME}://draw/${randomUUID()}`
  const window = new BrowserWindow({
    show: false,
    width: screen.width,
    height: screen.height,
    useContentSize: true,
    skipTaskbar: true,
    webPreferences: {
      session: isolated,
      offscreen: true,
      sandbox: true,
      javascript: false,
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
    },
  })
  const page = window.webContents
  let timer: ReturnType<typeof setTimeout> | undefined

  documents.set(
    url,
    `<!doctype html><meta charset="utf-8"><style>${fonts}
html,body{margin:0}${NO_PSEUDO}::-webkit-scrollbar{display:none}</style>${screen.html}`,
  )
  try {
    page.setWindowOpenHandler(() => ({ action: 'deny' }))
    page.on('will-frame-navigate', (navigation) => navigation.preventDefault())
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS)
    })
    const drawn = page.loadURL(url).then(() => capture(page, screen))

    return await Promise.race([drawn, timeout])
  } finally {
    clearTimeout(timer)
    documents.delete(url)
    if (!window.isDestroyed()) window.destroy()
  }
}

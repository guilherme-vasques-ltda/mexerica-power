// One HTML screen to one PNG and its small JPEG copy, on this computer's own Chromium: an offscreen
// window with an in-memory session, no network, no scripts, no preload. The same walls as
// `report-pdf.ts`.
import { randomUUID } from 'node:crypto'

import { BrowserWindow, nativeImage, session } from 'electron'

import { distinct, fontWarnings, layoutWarnings, SNAPSHOT_STYLES } from './checks.ts'

import type { Snapshot, UsedFont } from './checks.ts'
import type { DrawnScreen, Screen } from './stream.ts'

const SCHEME = 'mexerica-screen'
const TIMEOUT_MS = 30_000
const MAX_TEXT_NODES = 400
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

async function capture(page: Electron.WebContents, screen: Screen): Promise<DrawnScreen> {
  page.debugger.attach('1.3')
  const send = <T>(method: string, params?: object) =>
    page.debugger.sendCommand(method, params) as Promise<T>
  const { width, height } = screen

  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  })
  const { data } = await send<{ data: string }>('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: 0, width, height, scale: 1 },
  })

  await send('DOM.enable')
  await send('CSS.enable')
  const { root } = await send<{ root: Node }>('DOM.getDocument', { depth: -1 })
  const used: { text: string; fonts: UsedFont[] }[] = []

  for (const { nodeId, text } of textNodes(root).slice(0, MAX_TEXT_NODES)) {
    const { fonts } = await send<{ fonts: UsedFont[] }>('CSS.getPlatformFontsForNode', { nodeId })

    used.push({ text, fonts })
  }
  const snapshot = await send<Snapshot>('DOMSnapshot.captureSnapshot', {
    computedStyles: SNAPSHOT_STYLES,
  })

  const png = Buffer.from(data, 'base64')

  return {
    png,
    preview: previewOf(png),
    warnings: distinct([...layoutWarnings(snapshot, screen), ...fontWarnings(used)]),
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
html,body{margin:0}::-webkit-scrollbar{display:none}</style>${screen.html}`,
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

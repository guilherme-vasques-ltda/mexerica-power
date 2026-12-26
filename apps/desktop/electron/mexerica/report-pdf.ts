import { randomUUID } from 'node:crypto'

import { session, WebContentsView } from 'electron'

import type { IpcMainInvokeEvent } from 'electron'

const maxInput = 10 * 1024 * 1024
const maxOutput = 25 * 1024 * 1024
const policy = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  'img-src data:',
  'font-src data:',
  "base-uri 'none'",
  "form-action 'none'",
  'sandbox',
].join('; ')

// Fallbacks for ordinary pages. A report's own print styles take precedence.
const defaults = `<!doctype html><meta charset="utf-8"><style media="print">
@page { size: A4; margin: 14mm }
:where(html,body) { height:auto; overflow:visible; print-color-adjust:exact }
:where(img,svg,table) { max-width:100% }
:where(h1,h2,h3) { break-after:avoid }
:where(figure,tr,img) { break-inside:avoid }
:where(pre) { white-space:pre-wrap; overflow-wrap:anywhere }
</style>`

/** One in-memory, offline print session. Never give the submitted markup an app window or preload. */
function printSession() {
  const isolated = session.fromPartition('mexerica-report-pdf', { cache: false })

  isolated.setPermissionCheckHandler(() => false)
  isolated.setPermissionRequestHandler((_contents, _permission, done) => done(false))
  isolated.webRequest.onBeforeRequest((request, done) => {
    done({
      cancel: !request.url.startsWith('mexerica-report:') && !request.url.startsWith('data:'),
    })
  })
  isolated.protocol.handle('mexerica-report', (request) => {
    const html = documents.get(request.url)

    if (!html) return new Response(null, { status: 404 })
    documents.delete(request.url)

    return new Response(defaults + html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': policy,
        'Cache-Control': 'no-store',
      },
    })
  })
  isolated.on('will-download', (event) => event.preventDefault())

  return isolated
}

const documents = new Map<string, string>()
let printer: Electron.Session | undefined
let active = 0

/** Only the main app frame can request a local print. No URL, path or upload is accepted here. */
export async function reportPdf(event: IpcMainInvokeEvent, html: unknown): Promise<Uint8Array> {
  if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame)
    throw new Error('Invalid print request')
  if (typeof html !== 'string' || !html.trim() || Buffer.byteLength(html) > maxInput || active >= 2)
    throw new Error('Report unavailable')

  printer ??= printSession()
  const view = new WebContentsView({
    webPreferences: {
      session: printer,
      sandbox: true,
      javascript: false,
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
    },
  })
  const page = view.webContents
  const url = `mexerica-report://print/${randomUUID()}`
  let timer: ReturnType<typeof setTimeout> | undefined

  active++
  documents.set(url, html)
  try {
    page.setWindowOpenHandler(() => ({ action: 'deny' }))
    page.on('will-frame-navigate', (navigation) => navigation.preventDefault())
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Print timed out')), 30_000)
    })

    await Promise.race([page.loadURL(url), timeout])
    if (documents.has(url) || page.getURL() !== url) throw new Error('Report not loaded')
    const bytes = await Promise.race([
      page.printToPDF({
        pageSize: 'A4',
        preferCSSPageSize: true,
        printBackground: true,
        generateTaggedPDF: true,
      }),
      timeout,
    ])

    if (bytes.length > maxOutput || !bytes.subarray(0, 5).equals(Buffer.from('%PDF-')))
      throw new Error('Invalid PDF')

    return bytes
  } finally {
    active--
    clearTimeout(timer)
    documents.delete(url)
    // Read the view here: once nothing points to it, garbage collection destroys its page mid-print.
    if (!page.isDestroyed()) view.webContents.close()
  }
}

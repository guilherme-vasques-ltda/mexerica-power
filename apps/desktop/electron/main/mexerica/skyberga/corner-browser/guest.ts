import { randomUUID } from 'node:crypto'
import { session, WebContentsView } from 'electron'
import { webDestination } from './destination.ts'
import { openEgress } from './egress.ts'
import { permitsModeRequest } from './request-mode.ts'
import { SKYBERGA_CORNER_SEND_ENABLED } from './send/availability.ts'
import { createSendNetwork } from './send/network.ts'

export async function createTemporaryGuest(signal: AbortSignal) {
  signal.throwIfAborted()
  const privateSession = session.fromPartition(`skyberga-corner-${randomUUID()}`, { cache: false })
  const egress = await openEgress()
  let view: WebContentsView | undefined
  let closed = false
  let manual = false
  const sending = SKYBERGA_CORNER_SEND_ENABLED
    ? createSendNetwork(privateSession, () => view?.webContents)
    : undefined

  const close = () => {
    if (closed) return
    closed = true
    signal.removeEventListener('abort', close)
    egress.close()
    if (!view?.webContents.isDestroyed()) view?.webContents.close({ waitForBeforeUnload: false })
  }

  signal.addEventListener('abort', close, { once: true })
  try {
    signal.throwIfAborted()
    privateSession.setPermissionCheckHandler(() => false)
    privateSession.setPermissionRequestHandler((_page, _permission, reply) => reply(false))
    privateSession.setDevicePermissionHandler(() => false)
    privateSession.setDisplayMediaRequestHandler((_request, reply) => reply(null))
    privateSession.setCertificateVerifyProc((request, reply) => {
      sending?.rememberCertificate(request)
      reply(-3)
    })
    privateSession.on('select-hid-device', (event, _details, reply) => {
      event.preventDefault()
      reply('')
    })
    privateSession.on('select-serial-port', (event, _ports, _page, reply) => {
      event.preventDefault()
      reply('')
    })
    privateSession.on('will-download', (event) => event.preventDefault())
    privateSession.webRequest.onBeforeRequest((request, reply) => {
      const allowed = sending?.allows(request) ?? permitsModeRequest(manual, request.method)

      reply({ cancel: closed || !webDestination(request.url) || !allowed })
    })
    await privateSession.setProxy({
      mode: 'fixed_servers',
      proxyRules: egress.proxyRules,
      proxyBypassRules: '<-loopback>',
    })
    signal.throwIfAborted()
    view = new WebContentsView({
      webPreferences: {
        session: privateSession,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        webviewTag: false,
        devTools: false,
        disableDialogs: true,
        navigateOnDragDrop: false,
        spellcheck: false,
      },
    })
    const page = view.webContents

    page.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
    page.setWindowOpenHandler(() => ({ action: 'deny' }))
    page.on('will-frame-navigate', (event) => {
      if (!webDestination(event.url)) event.preventDefault()
    })
    page.on('will-redirect', (event) => {
      if (!webDestination(event.url)) event.preventDefault()
    })
    page.on('certificate-error', (event, _url, _error, _certificate, reply) => {
      event.preventDefault()
      reply(false)
    })
    page.on('select-client-certificate', (event, _url, _certificates, reply) => {
      event.preventDefault()
      const decline: (certificate?: Electron.Certificate) => void = reply as (
        certificate?: Electron.Certificate,
      ) => void

      decline()
    })
    page.on('login', (event, _details, _auth, reply) => {
      event.preventDefault()
      reply()
    })
    page.once('destroyed', close)

    return {
      view,
      sending,
      session: privateSession,
      manual(value: boolean) {
        manual = value
      },
      close,
      async open(value: string) {
        const url = webDestination(value)

        if (!url || closed || page.isDestroyed()) return false
        try {
          await page.loadURL(url.href)

          return !closed && !page.isDestroyed() && Boolean(webDestination(page.getURL()))
        } catch {
          return false
        }
      },
    }
  } catch (error) {
    close()
    throw error
  }
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Only persistent profiles selected by the main process get an extension host.
import { rm } from 'node:fs/promises'
import path from 'node:path'

import { app, BrowserWindow, session, webContents } from 'electron'

import { logError, uncaughtException } from './log.ts'
import { browserSession, confirm, createExtensionManager, notifyChanged } from './manage.ts'
import { extensionRouter } from './mexerica/router.ts'
import { builtInHosts, manifestDirs, nativeMessaging } from './native-messaging.ts'
import { extensionsRoot } from './store.ts'
import { addedAccess } from './warnings.ts'

import type { BrowserActionApi } from './mexerica/router.ts'
import type { ElectronChromeExtensions } from 'electron-chrome-extensions'

/** Updates wait a while after launch, so an update never races the extensions starting up. */
const FIRST_UPDATE_CHECK_MS = 5 * 60_000
const UPDATE_CHECK_MS = 5 * 60 * 60_000

type Host = {
  extensions: ElectronChromeExtensions
  action: BrowserActionApi
  manager: ReturnType<typeof createExtensionManager>
}
type Startup = {
  id: string | null
  ready: Promise<void>
  abort: AbortController
}

const hosts = new WeakMap<Electron.Session, Host>()
const starts = new WeakMap<Electron.Session, Startup>()
const extensionWindows = new WeakSet<BrowserWindow>()

export const extensionHost = (browser: Electron.Session) => hosts.get(browser)

/** Pages an extension opens (its welcome page, a pop-out, options) get a window of their own. */
function openExtensionWindow(
  browser: Electron.Session,
  url: string | undefined,
  bounds: { width?: number; height?: number; left?: number; top?: number } = {},
) {
  const window = new BrowserWindow({
    width: bounds.width ?? 1000,
    height: bounds.height ?? 760,
    x: bounds.left,
    y: bounds.top,
    autoHideMenuBar: true,
    webPreferences: {
      session: browser,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  extensionWindows.add(window)
  extensionHost(browser)?.extensions.addTab(window.webContents, window)
  window.loadURL(url ?? 'about:blank').catch(() => {
    // The window shows its own load error.
  })

  return window
}

function closeExtensionWindow(window: unknown) {
  if (window instanceof BrowserWindow && extensionWindows.has(window) && !window.isDestroyed())
    window.close()
}

/** Attach only the host registered for the exact guest session, including late starts. */
const watched = new WeakSet<Electron.WebContents>()

function watchEmbedder(contents: Electron.WebContents) {
  if (watched.has(contents) || contents.session !== session.defaultSession) return
  watched.add(contents)
  contents.on('did-attach-webview', (_attach, guest) => {
    const window = BrowserWindow.fromWebContents(contents)

    if (window) extensionHost(guest.session)?.extensions.addTab(guest, window)
  })
}

let watching = false

function attachTabs(browser: Electron.Session, extensions: ElectronChromeExtensions) {
  if (!watching) app.on('web-contents-created', (_event, contents) => watchEmbedder(contents))
  watching = true
  for (const contents of webContents.getAllWebContents()) {
    watchEmbedder(contents)
    if (contents.session !== browser || contents.getType() !== 'webview') continue
    const embedder = contents.hostWebContents
    const window = embedder && BrowserWindow.fromWebContents(embedder)

    if (window) extensions.addTab(contents, window)
  }
}

async function start(browser: Electron.Session, root: string, signal: AbortSignal): Promise<void> {
  const { ElectronChromeExtensions } = await import('electron-chrome-extensions')

  signal.throwIfAborted()
  const extensions = new ElectronChromeExtensions({
    session: browser,
    createTab: (details: { url?: string }) => {
      const window = openExtensionWindow(browser, details.url)

      return Promise.resolve([window.webContents, window])
    },
    removeTab: (_tab, window) => closeExtensionWindow(window),
    createWindow: (details: {
      url?: string | string[]
      width?: number
      height?: number
      left?: number
      top?: number
    }) =>
      Promise.resolve(
        openExtensionWindow(
          browser,
          Array.isArray(details.url) ? details.url[0] : details.url,
          details,
        ),
      ),
    removeWindow: closeExtensionWindow,
    // An optional permission an extension asks for later gets the same kind of question.
    requestPermissions: (extension, permissions: { permissions?: string[]; origins?: string[] }) =>
      confirm(
        'Extension permissions',
        `"${extension.name}" wants more access`,
        addedAccess(
          {},
          { permissions: permissions.permissions, host_permissions: permissions.origins },
        ),
        'Allow',
        signal,
      ),
  })
  const { router, action } = extensionRouter(extensions, browser)
  // Only allow-listed password managers reach their own desktop app.
  const native = nativeMessaging(manifestDirs(), builtInHosts())

  router.handle('runtime.connectNative', native.connectNative, { permission: 'nativeMessaging' })
  router.handle('runtime.disconnectNative', native.disconnectNative, {
    permission: 'nativeMessaging',
  })
  router.handle('runtime.sendNativeMessage', native.sendNativeMessage, {
    permission: 'nativeMessaging',
  })
  browser.extensions.on('extension-unloaded', (_event, extension) => native.closeAll(extension.id))
  const closeNative = () => native.closeAll()

  app.once('will-quit', closeNative)
  signal.addEventListener(
    'abort',
    () => {
      app.off('will-quit', closeNative)
      closeNative()
    },
    { once: true },
  )
  // A background script that throws stops the whole extension, with nothing else to show for it.
  browser.serviceWorkers.on('console-message', (_event, { message, sourceUrl, lineNumber }) => {
    const uncaught = uncaughtException(message, sourceUrl, lineNumber)

    if (uncaught) logError(uncaught)
  })
  // The package tells observers when a badge or title changes.
  action.observers.add({ isDestroyed: () => false, send: notifyChanged })

  const manager = createExtensionManager(browser, root, signal)

  hosts.set(browser, { extensions, action, manager })
  attachTabs(browser, extensions)
  await manager.loadInstalled()
  signal.throwIfAborted()
  notifyChanged()
  const update = () => {
    void manager.checkForUpdates().catch((error: unknown) => {
      if (!signal.aborted) logError('extension updates:', error)
    })
  }
  let timer = setTimeout(() => {
    update()
    timer = setInterval(update, UPDATE_CHECK_MS)
  }, FIRST_UPDATE_CHECK_MS)

  signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
}

function initialize(browser: Electron.Session, id: string | null, root: string) {
  const existing = starts.get(browser)

  if (existing) {
    if (existing.id !== id || existing.abort.signal.aborted) throw new Error('Invalid profile')

    return existing.ready
  }
  const abort = new AbortController()
  const ready = start(browser, root, abort.signal).catch((error: unknown) => {
    hosts.delete(browser)
    abort.abort()
    for (const { id } of browser.extensions.getAllExtensions())
      browser.extensions.removeExtension(id)
    throw error
  })

  starts.set(browser, { id, ready, abort })

  return ready
}

function profileRoot(browser: Electron.Session) {
  if (!browser.storagePath || browser === browserSession() || browser === session.defaultSession)
    throw new Error('Invalid extension profile')

  return path.join(browser.storagePath, 'mexerica-extensions')
}

export async function initBrowserExtensions(): Promise<void> {
  await initialize(browserSession(), null, extensionsRoot())
}

export async function initProfileExtensions(
  browser: Electron.Session,
  profileId: string,
): Promise<void> {
  if (!profileId) throw new Error('Missing profile')
  await initialize(browser, profileId, profileRoot(browser))
}

/** Called after the user confirms removal, before clearing this partition's site data. */
export async function removeProfileExtensions(browser: Electron.Session): Promise<void> {
  if (!browser.storagePath || browser === browserSession() || browser === session.defaultSession)
    return
  const startup = starts.get(browser)
  const manager = extensionHost(browser)?.manager

  hosts.delete(browser)
  startup?.abort.abort()
  await startup?.ready.catch(() => {})
  await manager?.drained()
  for (const window of BrowserWindow.getAllWindows())
    if (extensionWindows.has(window) && window.webContents.session === browser) window.destroy()
  for (const { id } of browser.extensions.getAllExtensions()) browser.extensions.removeExtension(id)
  await rm(profileRoot(browser), { recursive: true, force: true })
}

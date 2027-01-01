// The browser's stand-in for the `electron` module: the preload and the main process's channel
// tables run in the same page, so a message between them is a function call.
import { stub } from './node/stub.ts'

type Listener = (event: unknown, ...args: unknown[]) => void

const listeners = new Map<string, Set<Listener>>()
const handlers = new Map<string, Listener>()
const mainListeners = new Map<string, Set<Listener>>()
let loadMore: (() => Promise<void>) | null = null
let loadingMore: Promise<void> | null = null

/** Registers the channel tables this page loads the first time a channel is called. */
export function loadChannelsWhenNeeded(load: () => Promise<void>) {
  loadMore = load
}

const add = (map: Map<string, Set<Listener>>, name: string, listener: Listener) => {
  const set = map.get(name) ?? new Set()

  set.add(listener)
  map.set(name, set)
}

export const webContents = {
  id: 1,
  isDestroyed: () => false,
  send: (name: string, payload: unknown) => {
    // Electron copies what crosses the bridge; a later change to it is never seen on the other side.
    const copy: unknown = structuredClone(payload)

    for (const listener of listeners.get(name) ?? []) listener({}, copy)
  },
  once: () => undefined,
  on: () => undefined,
  off: () => undefined,
  mainFrame: {},
  getURL: () => location.href,
  fromId: () => null,
  getAllWebContents: () => [],
}

const event = { sender: webContents, senderFrame: webContents.mainFrame, returnValue: undefined }

/** What a channel the browser does not have answers with: a refusal the caller can tell apart. */
export class NotInBrowser extends Error {
  readonly code = 'ENOTSUP'

  constructor(channel: string) {
    super(`Not available in the browser: ${channel}`)
    this.name = 'NotInBrowser'
  }
}

export const ipcRenderer = {
  invoke: async (name: string, ...args: unknown[]) => {
    let handler = handlers.get(name)

    if (!handler && loadMore) {
      if (!loadingMore) {
        // The web test reads this: the first screen must not need the late tables.
        console.debug(`Loading the late channel tables for ${name}`)
        loadingMore = loadMore().catch((error: unknown) => {
          loadingMore = null
          throw error
        })
      }
      await loadingMore
      handler = handlers.get(name)
    }
    if (!handler) throw new NotInBrowser(name)

    return structuredClone(await (handler as (...a: unknown[]) => unknown)(event, ...args))
  },
  send: (name: string, ...args: unknown[]) => {
    for (const listener of mainListeners.get(name) ?? []) listener(event, ...args)
  },
  sendSync: () => undefined,
  on: (name: string, listener: Listener) => add(listeners, name, listener),
  once: (name: string, listener: Listener) => add(listeners, name, listener),
  off: (name: string, listener: Listener) => listeners.get(name)?.delete(listener),
  removeListener: (name: string, listener: Listener) => listeners.get(name)?.delete(listener),
}

export const ipcMain = {
  handle: (name: string, handler: Listener) => {
    handlers.set(name, handler)
  },
  removeHandler: (name: string) => {
    handlers.delete(name)
  },
  on: (name: string, listener: Listener) => add(mainListeners, name, listener),
  once: (name: string, listener: Listener) => add(mainListeners, name, listener),
  off: (name: string, listener: Listener) => mainListeners.get(name)?.delete(listener),
}

export const contextBridge = {
  exposeInMainWorld: (key: string, value: unknown) => {
    Object.assign(window, { [key]: value })
  },
}

const page = {
  id: 1,
  webContents,
  isDestroyed: () => false,
  isFocused: () => document.hasFocus(),
  isVisible: () => !document.hidden,
  isMinimized: () => false,
}

export const BrowserWindow = {
  getAllWindows: () => [page],
  getFocusedWindow: () => (document.hasFocus() ? page : null),
  fromWebContents: () => page,
  fromId: () => page,
}

export class Notification {
  static readonly isSupported = () => false
  on = () => this
  once = () => this
  show = () => undefined
  close = () => undefined
}

export const shell = {
  openExternal: (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer')

    return Promise.resolve()
  },
}

export const app = {
  getVersion: () => '0.0.0-web',
  getName: () => 'Mexerica',
  getPath: (name: string) => `/web/${name}`,
  getAppPath: () => '/web',
  getLocale: () => navigator.language,
  getPreferredSystemLanguages: () => [...navigator.languages],
  setName: () => undefined,
  setPath: () => undefined,
  setAppUserModelId: () => undefined,
  quit: () => undefined,
  exit: () => undefined,
  isPackaged: true,
  isReady: () => true,
  whenReady: () => Promise.resolve(),
  on: () => undefined,
  once: () => undefined,
  off: () => undefined,
}

export const nativeTheme = { themeSource: 'system', on: () => undefined }
export const net = {
  isOnline: () => navigator.onLine,
  fetch: (input: RequestInfo, init?: RequestInit) => fetch(input, init),
}
export const safeStorage = { isEncryptionAvailable: () => false }

export const webFrame = { getZoomFactor: () => 1, setZoomFactor: () => undefined }
export const webUtils = { getPathForFile: () => '' }
export const powerMonitor = {
  on: () => undefined,
  off: () => undefined,
  isOnBatteryPower: () => false,
}
export const systemPreferences = {
  getUserDefault: () => undefined,
  getMediaAccessStatus: () => 'granted',
  subscribeNotification: () => 0,
  on: () => undefined,
}

// What only the computer has: present, and refusing once called.
export const dialog = stub('dialog')
export const session = stub('session')
export const screen = stub('screen')
export const desktopCapturer = stub('desktopCapturer')
export const globalShortcut = stub('globalShortcut')
export const clipboard = stub('clipboard')
export const ClipboardItem = stub('ClipboardItem')
export const nativeImage = stub('nativeImage')
export const Menu = stub('Menu')
export const MenuItem = stub('MenuItem')
export const Tray = stub('Tray')
export const protocol = stub('protocol')
export const utilityProcess = stub('utilityProcess')
export const crashReporter = stub('crashReporter')
export const autoUpdater = stub('autoUpdater')
export const BaseWindow = stub('BaseWindow')
export const powerSaveBlocker = stub('powerSaveBlocker')
export const MessageChannelMain = stub('MessageChannelMain')
export const WebContentsView = stub('WebContentsView')
export default {}

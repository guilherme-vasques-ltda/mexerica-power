import { randomUUID } from 'node:crypto'

import { BrowserWindow } from 'electron'

import { PLUGINS_BRAND_NAME } from '../../../backend/src/mexerica/brand.ts'

// Each flow gets a session of its own that keeps nothing on disk and is wiped when it closes:
// no cookie of one sign-in reaches the next, nor another account signed in to the app later.
const partition = () => `mexerica-plugins-connect-${randomUUID()}`

/** What the connect window does with a page it is about to open: only https pages load there. */
export function connectNavigation(
  url: string,
  isReturn: (url: string) => boolean,
): 'return' | 'allow' | 'block' {
  if (isReturn(url)) return 'return'
  const parsed = URL.parse(url)

  return parsed?.protocol === 'https:' && !parsed.username && !parsed.password ? 'allow' : 'block'
}

const FRAME_PROTOCOLS = new Set(['https:', 'about:', 'data:', 'blob:'])

/** A frame inside the page may also be blank or inline; it never opens another scheme. */
export function frameNavigation(
  url: string,
  isReturn: (url: string) => boolean,
): 'return' | 'allow' | 'block' {
  if (isReturn(url)) return 'return'
  const parsed = URL.parse(url)

  return parsed && FRAME_PROTOCOLS.has(parsed.protocol) && !parsed.username && !parsed.password
    ? 'allow'
    : 'block'
}

/**
 * Opens a Mexerica Plugins sign-in or key page in a window over the app. The page refuses to
 * sit inside the app's own page (`frame-ancestors 'none'`), so it gets a window of its own, modal
 * to the one that asked. Its return link is never handed to the system: the window closes and
 * resolves with it; closing the window first resolves null.
 */
export function openConnectWindow(
  parent: BrowserWindow | null,
  url: string,
  isReturn: (url: string) => boolean,
): Promise<string | null> {
  const win = new BrowserWindow({
    ...(parent ? { parent, modal: true } : {}),
    width: 520,
    height: 720,
    autoHideMenuBar: true,
    title: PLUGINS_BRAND_NAME,
    webPreferences: {
      partition: partition(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  })
  const contents = win.webContents
  const { session } = contents

  // No camera, notifications, devices or hand-off to other apps, the return link included.
  session.setPermissionRequestHandler((_wc, _permission, grant) => grant(false))
  session.setPermissionCheckHandler(() => false)
  session.setDevicePermissionHandler(() => false)

  return new Promise((resolve) => {
    let returned: string | null = null
    const finish = (next: string) => {
      if (returned !== null) return
      returned = next
      win.close()
    }
    const guard = (event: Electron.Event, next: string) => {
      const kind = connectNavigation(next, isReturn)

      if (kind === 'allow') return
      event.preventDefault()
      if (kind === 'return') finish(next)
    }

    contents.on('will-navigate', guard)
    contents.on('will-redirect', guard)
    contents.on('will-frame-navigate', (event) => {
      if (event.isMainFrame) return
      const kind = frameNavigation(event.url, isReturn)

      if (kind === 'allow') return
      event.preventDefault()
      if (kind === 'return') finish(event.url)
    })
    // A page that asks for a new window gets the same window instead; a return there ends the flow.
    contents.setWindowOpenHandler(({ url: next }) => {
      const kind = connectNavigation(next, isReturn)

      if (kind === 'return') finish(next)
      if (kind === 'allow') void contents.loadURL(next).catch(() => {})

      return { action: 'deny' }
    })
    win.on('closed', () => {
      void session.clearStorageData().catch(() => {})
      resolve(returned)
    })
    void win.loadURL(url).catch(() => {
      // The window shows the failed page; closing it cancels.
    })
  })
}

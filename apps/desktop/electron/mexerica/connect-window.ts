import { BrowserWindow } from 'electron'

import { PLUGINS_BRAND_NAME } from '../../../backend/src/mexerica/brand.ts'

// A session that keeps nothing on disk: the sign-in or key page leaves no cookie behind.
const PARTITION = 'mexerica-plugins-connect'

/** What the connect window does with a page it is about to open: only https pages load there. */
export function connectNavigation(
  url: string,
  isReturn: (url: string) => boolean,
): 'return' | 'allow' | 'block' {
  if (isReturn(url)) return 'return'
  const parsed = URL.parse(url)

  return parsed?.protocol === 'https:' && !parsed.username && !parsed.password ? 'allow' : 'block'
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
      partition: PARTITION,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  })
  const contents = win.webContents

  // No camera, notifications or hand-off to other apps, the return link included.
  contents.session.setPermissionRequestHandler((_wc, _permission, grant) => grant(false))

  return new Promise((resolve) => {
    let returned: string | null = null
    const guard = (event: Electron.Event, next: string) => {
      const kind = connectNavigation(next, isReturn)

      if (kind === 'allow') return
      event.preventDefault()
      if (kind === 'return' && returned === null) {
        returned = next
        win.close()
      }
    }

    contents.on('will-navigate', guard)
    contents.on('will-redirect', guard)
    // A page that asks for a new window gets the same window instead.
    contents.setWindowOpenHandler(({ url: next }) => {
      if (connectNavigation(next, isReturn) === 'allow') void contents.loadURL(next).catch(() => {})

      return { action: 'deny' }
    })
    win.on('closed', () => resolve(returned))
    void win.loadURL(url).catch(() => {
      // The window shows the failed page; closing it cancels.
    })
  })
}

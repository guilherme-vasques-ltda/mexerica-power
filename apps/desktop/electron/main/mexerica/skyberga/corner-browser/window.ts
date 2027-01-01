import { BrowserWindow, screen } from 'electron'
import type { WebContentsView } from 'electron'
import type { CornerBrowserView } from '../../../../../shared/mexerica/skyberga-corner.ts'

const SMALL = { width: 350, body: 185 }
const LARGE = { width: 560, body: 325 }
const MARGIN = 16

export function createCornerWindow(
  document: string,
  preload: string,
  guest: WebContentsView,
  stop: () => void,
) {
  const win = new BrowserWindow({
    width: SMALL.width,
    height: SMALL.body + 48,
    show: false,
    type: 'panel',
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    skipTaskbar: true,
    resizable: false,
    fullscreenable: false,
    webPreferences: {
      preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      devTools: false,
    },
  })
  const page = guest.webContents
  let state: CornerBrowserView | undefined
  let header = 48

  win.setAlwaysOnTop(true, 'floating')
  win.setContentProtection(true)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())
  win.contentView.addChildView(guest)
  guest.setVisible(false)
  guest.setBorderRadius(12)
  page.on('before-input-event', (event) => {
    if (state?.state.mode !== 'manual') event.preventDefault()
  })
  page.on('before-mouse-event', (event) => {
    if (state?.state.mode !== 'manual') event.preventDefault()
  })
  win.once('closed', stop)
  win.webContents.once('render-process-gone', () => win.destroy())
  page.once('render-process-gone', () => win.destroy())

  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea

  win.setPosition(
    Math.max(area.x, area.x + area.width - SMALL.width - MARGIN),
    Math.max(area.y, area.y + area.height - SMALL.body - 48 - MARGIN),
  )

  function layout() {
    if (!state || win.isDestroyed() || page.isDestroyed()) return
    const old = win.getBounds()
    const area = screen.getDisplayMatching(old).workArea
    const size = state.expanded ? LARGE : SMALL
    const final = state.state.mode === 'done' || state.state.mode === 'stopped'
    const body = final ? 0 : Math.min(size.body, area.height - header - MARGIN)
    const width = Math.min(size.width, area.width)
    const height = Math.min(header + Math.max(0, body), area.height)

    win.setBounds({
      x: Math.max(area.x, Math.min(old.x + old.width - width, area.x + area.width - width)),
      y: Math.max(area.y, Math.min(old.y + old.height - height, area.y + area.height - height)),
      width,
      height,
    })
    guest.setBounds({ x: 1, y: header - 1, width: width - 2, height: Math.max(0, body) })
    guest.setVisible(body > 0)
  }

  return {
    win,
    async ready() {
      try {
        await win.loadURL(document)

        return !win.isDestroyed()
      } catch {
        if (!win.isDestroyed()) win.destroy()

        return false
      }
    },
    accepts(frame: Electron.WebFrameMain | null) {
      return !win.isDestroyed() && frame === win.webContents.mainFrame && frame?.url === document
    },
    resize(value: unknown) {
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 40 || value > 360) return
      if (value === header) return
      header = value
      layout()
    },
    display(next: CornerBrowserView) {
      if (win.isDestroyed()) return
      const enteringManual = state?.state.mode !== 'manual' && next.state.mode === 'manual'
      const leavingManual = state?.state.mode === 'manual' && next.state.mode !== 'manual'

      state = next
      layout()
      if (!win.isVisible()) win.showInactive()
      if (enteringManual && !page.isDestroyed()) {
        win.focus()
        page.focus()
      } else if (leavingManual) win.webContents.focus()
    },
  }
}

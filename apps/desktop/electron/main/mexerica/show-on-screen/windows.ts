// The two small windows of "Show on screen": the frozen screen to frame an area on, and the
// floating panel that listens and shows the preview. Each page reaches only its own handlers.
import { fileURLToPath } from 'node:url'

import { BrowserWindow, screen } from 'electron'

import { isPanelAction } from '../../../../shared/mexerica/show-on-screen.ts'
import { markAuxiliaryWindow } from '../auxiliary-windows.ts'

import { cropScreen } from './capture.ts'

import type {
  PanelAction,
  PanelView,
  RegionResult,
} from '../../../../shared/mexerica/show-on-screen.ts'
import type { FrozenScreen } from './capture.ts'
import type { Display, IpcMainInvokeEvent } from 'electron'

const PAGE = 'local-runtime/show-on-screen.html'
const PANEL_WIDTH = 400
const PANEL_MARGIN = 24
const PAINT_LIMIT_MS = 10_000

const pageUrl = (page: 'select' | 'panel') =>
  `${process.env.VITE_DEV_SERVER_URL ?? 'app://./'}${PAGE}?page=${page}`

function createPage(
  page: 'select' | 'panel',
  bounds: Electron.Rectangle,
  handlers: Record<string, (argument: unknown) => unknown>,
): BrowserWindow {
  const win = new BrowserWindow({
    ...bounds,
    ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
    show: false,
    frame: false,
    resizable: false,
    movable: page === 'panel',
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    enableLargerThanScreen: true,
    webPreferences: {
      preload: fileURLToPath(new URL('./show-on-screen-preload.cjs', import.meta.url)),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: page === 'panel',
    },
  })
  const contents = win.webContents

  markAuxiliaryWindow(win)
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  })
  win.setMenuBarVisibility(false)
  // Another app recording or sharing the screen does not see the picture or the preview.
  win.setContentProtection(true)
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.on('will-attach-webview', (event) => event.preventDefault())
  for (const [name, handle] of Object.entries(handlers))
    contents.ipc.handle(`show-on-screen-page:${name}`, (event: IpcMainInvokeEvent, argument) =>
      event.senderFrame === contents.mainFrame ? handle(argument) : null,
    )

  return win
}

/** Shows the frozen screen and answers with the framed area; closing it in any way cancels. */
export function openSelection(frozen: Extract<FrozenScreen, { ok: true }>): {
  result: Promise<RegionResult>
  cancel: () => void
} {
  let settle: (result: RegionResult) => void = () => {}
  const win = createPage('select', frozen.display.bounds, {
    frame: () => new Uint8Array(frozen.image.toJPEG(92)),
    painted: () => {
      clearTimeout(limit)
      win.show()
      win.focus()
    },
    pick: (region) => {
      if (region === null) return settle({ ok: false, reason: 'cancelled' })
      const bytes = cropScreen(frozen.image, region)

      settle(bytes ? { ok: true, bytes } : { ok: false, reason: 'failed' })
    },
  })
  const limit = setTimeout(() => settle({ ok: false, reason: 'failed' }), PAINT_LIMIT_MS)
  const result = new Promise<RegionResult>((resolve) => {
    settle = (value) => {
      clearTimeout(limit)
      resolve(value)
      if (!win.isDestroyed()) win.destroy()
    }
  })

  win.once('closed', () => settle({ ok: false, reason: 'cancelled' }))
  win.webContents.once('render-process-gone', () => settle({ ok: false, reason: 'failed' }))
  win.loadURL(pageUrl('select')).catch(() => settle({ ok: false, reason: 'failed' }))

  return { result, cancel: () => settle({ ok: false, reason: 'cancelled' }) }
}

function panelBounds(display: Display, height: number): Electron.Rectangle {
  const { x, y, width, height: available } = display.workArea
  const fitted = Math.min(height, available - PANEL_MARGIN * 2)

  return {
    x: Math.round(x + (width - PANEL_WIDTH) / 2),
    y: Math.round(y + available - fitted - PANEL_MARGIN),
    width: PANEL_WIDTH,
    height: fitted,
  }
}

export function createPanel(onAction: (action: PanelAction) => void) {
  let win: BrowserWindow | null = null
  let view: PanelView | null = null
  let display: Display | null = null
  let height = 0

  function close(): void {
    const closing = win

    win = null
    view = null
    height = 0
    if (closing && !closing.isDestroyed()) closing.destroy()
  }

  /** Only the preview takes the keyboard: while listening, the app in use keeps it. */
  function reveal(): void {
    if (!win || win.isDestroyed() || height === 0) return
    if (view?.kind === 'preview') {
      win.show()
      win.focus()
    } else if (!win.isVisible()) win.showInactive()
  }

  function open(): void {
    display ??= screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const home = display
    const created = createPage('panel', panelBounds(home, 120), {
      view: () => view,
      act: (action) => {
        if (isPanelAction(action)) onAction(action)
      },
      resize: (measured) => {
        if (typeof measured !== 'number' || !Number.isFinite(measured) || win !== created) return
        const next = Math.max(48, Math.ceil(measured))

        if (next === height) return
        const first = height === 0

        height = next
        created.setBounds(panelBounds(home, next))
        if (first) reveal()
      },
    })

    win = created
    created.once('closed', () => {
      if (win !== created) return
      close()
      onAction({ kind: 'cancel' })
    })
    created.webContents.once('render-process-gone', () => created.destroy())
    created.loadURL(pageUrl('panel')).catch(() => created.destroy())
  }

  return {
    show(next: PanelView | null): void {
      if (!next) return close()
      const changed = view?.kind !== next.kind

      view = next
      if (!win) open()
      else {
        win.webContents.send('show-on-screen-page:view', next)
        if (changed) reveal()
      }
    },
    /** The panel opens on the screen the area was framed on. */
    place(next: Display): void {
      display = next
    },
    focus: reveal,
    close,
  }
}

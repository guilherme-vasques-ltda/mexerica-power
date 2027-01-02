import { app, BrowserWindow, screen } from 'electron'
import { CORNER_PAGE_IPC, isCornerResult } from '../../../../../shared/mexerica/skyberga-corner.ts'
import { loadNativeGestures } from '../../../sidebar-gestures.ts'
import { staysBehind } from '../stays-behind.ts'
import { appearanceArgs } from '../window-appearance.ts'
import { cornerActionGate } from './action-gate.ts'
import type { WebContentsView } from 'electron'
import type {
  CornerBrowserAction,
  CornerBrowserView,
} from '../../../../../shared/mexerica/skyberga-corner.ts'

const SMALL = { width: 350, body: 185 }
const LARGE = { width: 560, body: 325 }
const MARGIN = 16
const RETURN_FOCUS_MS = 1000
const BUTTONS = new Set([
  'pause',
  'resume',
  'stop',
  'close',
  'expand',
  'shrink',
  'take',
  'return',
  'open-page',
  'copy',
])

function actionOf(value: unknown): CornerBrowserAction | null {
  if (!value || typeof value !== 'object' || !('type' in value) || typeof value.type !== 'string')
    return null
  if (value.type !== 'answer')
    return BUTTONS.has(value.type) ? (value as CornerBrowserAction) : null

  return 'id' in value &&
    typeof value.id === 'string' &&
    value.id.length === 36 &&
    'yes' in value &&
    typeof value.yes === 'boolean'
    ? { type: 'answer', id: value.id, yes: value.yes }
    : null
}

export function createCornerWindow(
  document: string,
  preload: string,
  guest: WebContentsView,
  stop: () => void,
  act: (action: CornerBrowserAction) => void | Promise<void>,
  partition: string,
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
      partition,
      additionalArguments: appearanceArgs(),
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
  let askedAt = 0
  let focusRequestedFor: string | undefined
  let returnFocus: { id: string; until: number } | undefined
  const appActive = () => {
    if (process.platform !== 'darwin' || !app.isActive()) return false
    try {
      return loadNativeGestures().isFrontmostApp()
    } catch {
      return false
    }
  }

  const focusQuestion = (id: string | undefined) => {
    if (
      !id ||
      state?.state.mode !== 'asking' ||
      state.state.question.id !== id ||
      !appActive() ||
      win.isDestroyed() ||
      !win.isVisible()
    )
      return
    focusRequestedFor = undefined
    win.focus()
    win.webContents.focus()
  }

  const activate = () => {
    if (state?.state.mode !== 'asking' || !appActive()) return
    const { id } = state.state.question

    returnFocus = { id, until: performance.now() + RETURN_FOCUS_MS }
    focusQuestion(focusRequestedFor)
  }
  const windowFocused = (_event: Electron.Event, focused: BrowserWindow) => {
    if (focused === win) return
    if (!returnFocus) {
      focusQuestion(focusRequestedFor)

      return
    }
    const { id, until } = returnFocus

    returnFocus = undefined
    if (performance.now() <= until && !win.isFocused()) focusQuestion(id)
  }
  const deactivate = () => {
    returnFocus = undefined
  }

  app.on('browser-window-focus', windowFocused)
  app.on('did-become-active', activate)
  app.on('did-resign-active', deactivate)
  win.once('closed', () => {
    app.off('browser-window-focus', windowFocused)
    app.off('did-become-active', activate)
    app.off('did-resign-active', deactivate)
  })

  staysBehind(win)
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
    const final = isCornerResult(state.state)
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

  const accepts = (frame: Electron.WebFrameMain | null) =>
    !win.isDestroyed() && frame === win.webContents.mainFrame && frame?.url === document
  const ipc = win.webContents.ipc

  ipc.handle(`${CORNER_PAGE_IPC}:current`, (event) => (accepts(event.senderFrame) ? state : null))
  ipc.handle(`${CORNER_PAGE_IPC}:resize`, (event, value: unknown) => {
    if (!accepts(event.senderFrame) || !Number.isInteger(value) || typeof value !== 'number') return
    if (value < 40 || value > 360 || value === header) return
    header = value
    layout()
  })
  ipc.handle(`${CORNER_PAGE_IPC}:action`, async (event, value: unknown) => {
    if (!accepts(event.senderFrame) || !win.isVisible()) return
    const action = actionOf(value)

    if (!action) return
    if (
      action.type === 'answer' &&
      (state?.state.mode !== 'asking' || action.id !== state.state.question.id)
    )
      return
    const permission = cornerActionGate(
      action,
      win.isFocused(),
      performance.now() - askedAt,
      appActive(),
    )

    if (permission === 'focus-required' && action.type === 'answer') {
      focusRequestedFor = action.id
      focusQuestion(focusRequestedFor)

      return permission
    }
    if (permission === 'allow') await act(action)
  })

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
    display(next: CornerBrowserView) {
      if (win.isDestroyed()) return
      const enteringManual = state?.state.mode !== 'manual' && next.state.mode === 'manual'
      const leavingManual = state?.state.mode === 'manual' && next.state.mode !== 'manual'
      const asking =
        next.state.mode === 'asking' &&
        (state?.state.mode !== 'asking' || state.state.question.id !== next.state.question.id)
      const appWasActive = asking && appActive()
      const askingInActiveApp = appWasActive && Boolean(BrowserWindow.getFocusedWindow())

      if (asking || next.state.mode !== 'asking') {
        focusRequestedFor = undefined
        returnFocus = undefined
      }
      if (asking) {
        askedAt = performance.now()
        if (next.state.mode === 'asking' && !appWasActive)
          focusRequestedFor = next.state.question.id
      }
      state = next
      layout()
      win.webContents.send(`${CORNER_PAGE_IPC}:view`, next)
      if (!win.isVisible()) win.showInactive()
      if (askingInActiveApp) {
        win.focus()
        win.webContents.focus()
      }
      if (enteringManual && !page.isDestroyed()) {
        win.focus()
        page.focus()
      } else if (leavingManual) win.webContents.focus()
    },
  }
}

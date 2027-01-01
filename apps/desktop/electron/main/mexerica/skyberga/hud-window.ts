// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createRequire } from 'node:module'
import { isAbsolute } from 'node:path'

import { activeLocaleCode } from '../../i18n.ts'

import { createBarPlace } from './bar-place.ts'
import { createPointerForwardingGate } from './pointer-forwarding-gate.ts'
import { letKeyboardGo } from './windows.ts'

import type { BarPlaceOptions } from './bar-place.ts'
import type { BarMove } from '../../../../../../packages/skyberga/src/bar.ts'
import type { BrowserWindow, BrowserWindowConstructorOptions, Point, Rectangle } from 'electron'

export const HUD_URL = 'app://./local-runtime/skyberga-hud.html'
export const HUD_PARTITION = 'skyberga-hud'

type Focus = 'passive' | 'composer' | 'approval'
export type HudInputScope = { windowId: number; bounds: Rectangle; keyboard: boolean } | null

type HudOptions = {
  /** Trusted bundled local document and preload, both resolved by main. */
  document: string
  preload: string
  partition?: string
  onInputScope: (scope: HudInputScope) => void
  onUnavailable?: (win: BrowserWindow) => void
  /** Main obtains cursor positions in Electron screen coordinates (DIP). */
  cursor?: () => Point
  workArea?: (bounds: Rectangle) => Rectangle | undefined
  /** Hangs the panel from the top of the screen, where the person can drag it. */
  bar?: BarPlaceOptions & { moved: () => void; giveKeyboardBack: () => void }
}

export function createSkybergaHudWindow(
  BrowserWindow: new (options: BrowserWindowConstructorOptions) => BrowserWindow,
  options: HudOptions,
) {
  if (
    (options.document !== HUD_URL && !isAbsolute(options.document)) ||
    !isAbsolute(options.preload)
  )
    throw new TypeError('Skyberga HUD needs bundled absolute paths')
  const x11 = options.bar?.platform === 'linux'
  const win = new BrowserWindow({
    type: x11 ? 'normal' : process.platform === 'win32' ? 'toolbar' : 'panel',
    width: 420,
    height: 190,
    show: false,
    focusable: x11,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    skipTaskbar: true,
    resizable: false,
    fullscreenable: false,
    // Without it macOS keeps a window below the menu bar.
    ...(options.bar ? { enableLargerThanScreen: true } : {}),
    webPreferences: {
      preload: options.preload,
      partition: options.partition,
      additionalArguments: ['--mexerica-skyberga=hud', `--mexerica-locale=${activeLocaleCode()}`],
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
    },
  })
  let focus: Focus = 'passive'
  let focusedTicket: string | null = null

  let clickThrough = false
  let answering = true
  const getScreen = () =>
    (createRequire(import.meta.url)('electron') as typeof import('electron')).screen
  const cursor =
    options.cursor ??
    (['darwin', 'win32'].includes(process.platform) && process.versions.electron
      ? () => getScreen().getCursorScreenPoint()
      : undefined)
  const pointer =
    cursor &&
    createPointerForwardingGate({
      cursor,
      bounds: () => win.getBounds(),
      forward: (forward) => {
        if (!win.isDestroyed()) win.setIgnoreMouseEvents(true, { forward })
      },
      enter: ({ x, y }) => {
        if (!win.webContents.isDestroyed())
          win.webContents.sendInputEvent({ type: 'mouseMove', x, y })
      },
    })

  function setClickThrough(next: boolean) {
    if (win.isDestroyed() || next === clickThrough) return
    pointer?.stop()
    clickThrough = next
    win.setIgnoreMouseEvents(next, { forward: false })
    pointer?.update(win.isVisible(), next)
    updateInputScope()
  }

  const bar =
    options.bar &&
    createBarPlace(
      { getBounds: () => win.getBounds(), setBounds: (bounds) => win.setBounds(bounds, false) },
      options.bar,
    )

  function placed(moved: boolean) {
    if (!moved) return
    pointer?.stop()
    updateInputScope()
    options.bar?.moved()
  }

  function captureExclusion(): number | null {
    if (win.isDestroyed()) return null
    const id = Number(/^window:(\d+):/.exec(win.getMediaSourceId())?.[1])

    return Number.isSafeInteger(id) && id > 0 ? id : null
  }

  function updateInputScope() {
    pointer?.update(!win.isDestroyed() && win.isVisible(), clickThrough)
    const windowId = !win.isDestroyed() && win.isVisible() ? captureExclusion() : null

    options.onInputScope(
      windowId === null || clickThrough
        ? null
        : {
            windowId,
            bounds: win.getBounds(),
            keyboard: focus !== 'passive' && win.isFocused(),
          },
    )
  }

  function resizeContent(size: { width: number; height: number }) {
    if (
      !size ||
      !Number.isFinite(size.width) ||
      size.width <= 0 ||
      !Number.isFinite(size.height) ||
      size.height <= 0 ||
      win.isDestroyed()
    )
      return
    if (bar) return placed(bar.resize(size))
    const bounds = win.getBounds()
    let area: Rectangle | undefined

    try {
      area =
        options.workArea?.(bounds) ??
        (process.versions.electron ? getScreen().getDisplayMatching(bounds).workArea : undefined)
    } catch {
      return
    }
    if (!area || ![area.x, area.y, area.width, area.height].every(Number.isFinite)) return
    const left = Math.ceil(area.x)
    const top = Math.ceil(area.y)
    const right = Math.floor(area.x + area.width)
    const bottom = Math.floor(area.y + area.height)

    if (!Number.isFinite(right) || !Number.isFinite(bottom) || right <= left || bottom <= top)
      return

    const maxWidth = Math.min(480, Math.max(1, right - left - 16))
    const maxHeight = Math.max(1, bottom - top - 16)
    const width = Math.min(maxWidth, Math.max(320, Math.ceil(size.width)))
    const height = Math.min(maxHeight, Math.max(120, Math.ceil(size.height)))
    const x = Math.max(left, Math.min(bounds.x, right - width))
    const y = Math.max(top, Math.min(bounds.y, bottom - height))

    if (x === bounds.x && y === bounds.y && width === bounds.width && height === bounds.height)
      return

    win.setBounds({ x, y, width, height }, false)
    // The old mouse hit and polling delay belong to the previous bounds.
    pointer?.stop()
    updateInputScope()
  }

  win.setContentProtection(true)
  if (bar) win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-frame-navigate', (event) => event.preventDefault())
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())
  win.webContents.on('did-start-loading', () => options.onUnavailable?.(win))
  // An empty bar has no Stop on it. Closing it ends the session, and Live with it.
  win.webContents.on('render-process-gone', () => {
    if (!win.isDestroyed()) win.destroy()
  })
  win.on('unresponsive', () => {
    answering = false
    options.onUnavailable?.(win)
  })
  win.on('responsive', () => {
    answering = true
  })
  win.on('show', updateInputScope)
  win.on('hide', () => {
    options.onUnavailable?.(win)
    updateInputScope()
  })
  win.on('move', updateInputScope)
  win.on('resize', updateInputScope)
  win.on('focus', updateInputScope)
  win.on('blur', () => {
    focus = 'passive'
    focusedTicket = null
    if (!x11 && !win.isDestroyed()) letKeyboardGo(win, options.bar?.giveKeyboardBack)
    updateInputScope()
  })
  win.on('closed', () => {
    pointer?.stop()
    options.onInputScope(null)
  })

  function setFocus(next: Focus, ticketId?: string) {
    if (win.isDestroyed() || (next === 'approval' && !ticketId)) return
    focus = next
    focusedTicket = next === 'approval' ? (ticketId ?? null) : null
    if (next !== 'passive') setClickThrough(false)
    if (next !== 'passive') win.setFocusable(true)
    else if (!x11) letKeyboardGo(win, options.bar?.giveKeyboardBack)
    // On Windows a window that takes the keyboard also gets a button in the taskbar.
    if (process.platform === 'win32') win.setSkipTaskbar(true)
    if (next === 'passive') {
      if (process.platform !== 'win32' && win.isFocused()) win.blur()
      win.showInactive()
    } else {
      win.showInactive()
      win.focus()
    }
    updateInputScope()
  }

  const ready = options.document === HUD_URL ? win.loadURL(HUD_URL) : win.loadFile(options.document)

  return {
    win,
    ready,
    show: () => setFocus('passive'),
    setFocus,
    setClickThrough,
    resizeContent,
    /** The person can see it and use it, so nothing else needs to say what Live sends. */
    shown: () => bar !== undefined && !win.isDestroyed() && win.isVisible() && answering,
    buttonAt(x: number, y: number) {
      if (
        !options.bar ||
        !answering ||
        clickThrough ||
        win.isDestroyed() ||
        !win.isVisible() ||
        win.isMinimized() ||
        win.webContents.isDestroyed() ||
        win.webContents.isLoadingMainFrame()
      )
        return null
      const frame = win.getContentBounds()
      const zoom = win.webContents.getZoomFactor()
      const point = { x: frame.x + x * zoom, y: frame.y + y * zoom }
      const within = (rect: Rectangle) =>
        point.x >= rect.x &&
        point.x < rect.x + rect.width &&
        point.y >= rect.y &&
        point.y < rect.y + rect.height

      return within(frame) && options.bar.screens().some(({ bounds }) => within(bounds))
        ? point
        : null
    },
    frame: () => bar?.frame() ?? { notch: null, home: false },
    moveBar(step: BarMove) {
      if (win.isDestroyed() || clickThrough) return
      placed(bar?.move(step) ?? false)
      options.bar?.moved()
    },
    /** Goes to the screen where the work is, and never stays over the target. */
    follow(target: Rectangle | null) {
      if (!win.isDestroyed()) placed(bar?.follow(target) ?? false)
    },
    dropsAt(target: Rectangle) {
      if (!win.isDestroyed()) placed(bar?.dropsAt(target) ?? false)
    },
    screensChanged() {
      if (!win.isDestroyed()) placed(bar?.refresh() ?? false)
    },
    // ScreenCaptureKit adapters must exclude this CGWindowID from their capture filter.
    captureExclusion,
    approvalFocused: (ticketId: string) =>
      focusedTicket === ticketId && focus === 'approval' && !win.isDestroyed() && win.isFocused(),
  }
}

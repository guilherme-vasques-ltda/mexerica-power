// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createRequire } from 'node:module'
import { isAbsolute } from 'node:path'

import { createPointerForwardingGate } from './pointer-forwarding-gate.ts'

import type { BrowserWindow, BrowserWindowConstructorOptions, Point, Rectangle } from 'electron'

export const HUD_URL = 'app://./local-runtime/skyberga-hud.html'

type Focus = 'passive' | 'composer' | 'approval'
export type HudInputScope = { windowId: number; bounds: Rectangle; keyboard: boolean } | null

type HudOptions = {
  /** Trusted bundled local document and preload, both resolved by main. */
  document: string
  preload: string
  partition?: string
  onInputScope: (scope: HudInputScope) => void
  clickThrough?: boolean
  /** Main obtains cursor positions in Electron screen coordinates (DIP). */
  cursor?: () => Point
  workArea?: (bounds: Rectangle) => Rectangle | undefined
  anchor?: boolean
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
  const win = new BrowserWindow({
    type: 'panel',
    width: 420,
    height: 190,
    show: false,
    focusable: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    skipTaskbar: true,
    resizable: false,
    fullscreenable: false,
    webPreferences: {
      preload: options.preload,
      partition: options.partition,
      additionalArguments: ['--mexerica-skyberga=hud'],
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
    },
  })
  let focus: Focus = 'passive'
  let focusedTicket: string | null = null

  let clickThrough = false
  const getScreen = () =>
    (createRequire(import.meta.url)('electron') as typeof import('electron')).screen
  const cursor =
    options.cursor ??
    (process.platform === 'darwin' && process.versions.electron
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
    const x = options.anchor
      ? Math.max(left, right - width - 8)
      : Math.max(left, Math.min(bounds.x, right - width))
    const y = options.anchor
      ? Math.max(top, bottom - height - 8)
      : Math.max(top, Math.min(bounds.y, bottom - height))

    if (x === bounds.x && y === bounds.y && width === bounds.width && height === bounds.height)
      return

    win.setBounds({ x, y, width, height }, false)
    // The old mouse hit and polling delay belong to the previous bounds.
    pointer?.stop()
    updateInputScope()
  }

  win.setContentProtection(true)
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-frame-navigate', (event) => event.preventDefault())
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())
  win.on('show', updateInputScope)
  win.on('hide', updateInputScope)
  win.on('move', updateInputScope)
  win.on('resize', updateInputScope)
  win.on('focus', updateInputScope)
  win.on('blur', () => {
    focus = 'passive'
    focusedTicket = null
    if (!win.isDestroyed()) win.setFocusable(false)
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
    win.setFocusable(next !== 'passive')
    if (next === 'passive') {
      if (win.isFocused()) win.blur()
      win.showInactive()
    } else {
      win.showInactive()
      win.focus()
    }
    updateInputScope()
  }

  if (options.clickThrough) setClickThrough(true)
  const ready = options.document === HUD_URL ? win.loadURL(HUD_URL) : win.loadFile(options.document)

  return {
    win,
    ready,
    show: () => setFocus('passive'),
    setFocus,
    setClickThrough,
    resizeContent,
    // ScreenCaptureKit adapters must exclude this CGWindowID from their capture filter.
    captureExclusion,
    approvalFocused: (ticketId: string) =>
      focusedTicket === ticketId && focus === 'approval' && !win.isDestroyed() && win.isFocused(),
  }
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { app, BrowserWindow, globalShortcut } from 'electron'

import { appWindow } from '../../../mexerica/app-window.ts'
import { bundleRoot } from '../../local-runtime/index.ts'
import { screenHost } from '../../local-runtime/mac-screen.ts'
import { askMacPermission, readDesktopMacPermissions } from '../../mac-permissions.ts'
import { showMainWindow } from '../../windows.ts'

import { captureSource } from './capture.ts'
import { captureFrontmostWindow } from './frontmost.ts'
import { listWindowSources } from './sources.ts'

export const WINDOW_CAPTURE_SHORTCUT = 'CommandOrControl+Shift+2'
export const WINDOW_CAPTURE_OPEN_PICKER = 'window-capture:open-picker'
export const WINDOW_CAPTURE_RESULT = 'window-capture:result'

type State = { enabled: boolean }

let state: State = { enabled: true }
let registered = false

const settingsFile = () => join(app.getPath('userData'), 'window-capture.json')

export function readWindowCaptureSettings(): State {
  try {
    const parsed = JSON.parse(readFileSync(settingsFile(), 'utf8')) as { enabled?: unknown }

    return { enabled: parsed.enabled !== false }
  } catch {
    return { enabled: true }
  }
}

function saveWindowCaptureSettings(next: State): void {
  try {
    writeFileSync(settingsFile(), JSON.stringify(next))
  } catch {
    // An unwritable profile keeps today's choice for this run only.
  }
}

function unregisterShortcut(): void {
  if (!registered) return
  try {
    globalShortcut.unregister(WINDOW_CAPTURE_SHORTCUT)
  } catch {
    // ignore teardown and OS shortcut churn
  }
  registered = false
}

function registerShortcut(): void {
  unregisterShortcut()
  if (!state.enabled) return
  try {
    registered = globalShortcut.register(WINDOW_CAPTURE_SHORTCUT, () => {
      void onShortcut()
    })
  } catch {
    registered = false
  }
}

function sendToWindow(win: BrowserWindow, channel: string, payload?: unknown): void {
  if (win.isDestroyed()) return
  if (payload === undefined) win.webContents.send(channel)
  else win.webContents.send(channel, payload)
}

async function onShortcut(): Promise<void> {
  if (!state.enabled) return
  const focused = BrowserWindow.getFocusedWindow()

  if (focused && !focused.isDestroyed() && BrowserWindow.fromWebContents(focused.webContents)) {
    sendToWindow(focused, WINDOW_CAPTURE_OPEN_PICKER)

    return
  }
  if (process.platform === 'darwin') {
    const result = await captureFrontmostWindow()

    if (result.kind === 'refused') return
    const win = showMainWindow()

    if (result.kind === 'captured')
      sendToWindow(win, WINDOW_CAPTURE_RESULT, {
        ok: true,
        bytes: result.bytes,
        text: result.text,
        count: result.count,
      })
    else sendToWindow(win, WINDOW_CAPTURE_OPEN_PICKER)

    return
  }
  const win = showMainWindow()

  sendToWindow(win, WINDOW_CAPTURE_OPEN_PICKER)
}

export function initWindowCapture(): void {
  state = readWindowCaptureSettings()
  registerShortcut()
}

export function disposeWindowCapture(): void {
  unregisterShortcut()
}

export function configureWindowCapture(enabled: unknown): State {
  state = { enabled: enabled === true }
  saveWindowCaptureSettings(state)
  registerShortcut()

  return state
}

async function screenBlocked(): Promise<boolean> {
  if (process.platform !== 'darwin') return false
  const permissions = await readDesktopMacPermissions(screenHost(bundleRoot()))

  return permissions?.screen === false
}

export const windowCaptureChannels = {
  'window-capture:getState': (event: unknown) =>
    appWindow(event as never) ? state : { enabled: true },
  'window-capture:setEnabled': (event: unknown, enabled: unknown) =>
    appWindow(event as never) ? configureWindowCapture(enabled) : state,
  'window-capture:list': async (event: unknown) => {
    if (!appWindow(event as never)) return { ok: false, reason: 'failed' }
    if (await screenBlocked()) return { ok: false, reason: 'permission' }
    try {
      return { ok: true, sources: await listWindowSources() }
    } catch {
      return { ok: false, reason: 'failed' }
    }
  },
  'window-capture:capture': async (event: unknown, id: unknown) => {
    if (!appWindow(event as never)) return { ok: false, reason: 'failed' }
    if (await screenBlocked()) return { ok: false, reason: 'permission' }

    return captureSource(id)
  },
  'window-capture:requestPermission': async (event: unknown) => {
    if (!appWindow(event as never)) return { ok: false }
    if (process.platform === 'darwin') await askMacPermission('screen', screenHost(bundleRoot()))

    return { ok: true }
  },
} as const

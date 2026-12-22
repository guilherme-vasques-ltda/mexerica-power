// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { app, BrowserWindow, globalShortcut } from 'electron'

import { authSession } from '../../../auth-session.ts'
import { appWindow } from '../../../mexerica/app-window.ts'
import { bundleRoot } from '../../local-runtime/index.ts'
import { screenHost } from '../../local-runtime/mac-screen.ts'
import { askMacPermission, readDesktopMacPermissions } from '../../mac-permissions.ts'
import { accountKeyOf } from '../../window-session-core.ts'
import { showMainWindow } from '../../windows.ts'
import { preferences } from '../skyberga/preferences.ts'

import { captureSource } from './capture.ts'
import { captureFrontmostWindow } from './frontmost.ts'
import { listWindowSources, PROTECTED_WINDOW_NAMES } from './sources.ts'

import type { UserProtectedApp } from './frontmost.ts'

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

export function userProtectedApps(): readonly UserProtectedApp[] {
  try {
    const { api, userId } = authSession.context()
    const key = accountKeyOf(api, userId)

    return key ? preferences(app.getPath('userData')).load(key).userApps : []
  } catch {
    return []
  }
}

export const protectedNames = () => [
  ...PROTECTED_WINDOW_NAMES,
  ...userProtectedApps().map((entry) => entry.name),
]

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

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function captureOnMac(behindApp: boolean): Promise<void> {
  if (await screenBlocked()) {
    sendToWindow(showMainWindow(), WINDOW_CAPTURE_RESULT, { ok: false, reason: 'permission' })

    return
  }
  if (behindApp) {
    app.hide()
    await wait(400)
  }
  const result = await captureFrontmostWindow({ userApps: userProtectedApps() })
  const win = showMainWindow()

  if (result.kind === 'captured')
    sendToWindow(win, WINDOW_CAPTURE_RESULT, {
      ok: true,
      bytes: result.bytes,
      text: result.text,
      count: result.count,
    })
  else
    sendToWindow(win, WINDOW_CAPTURE_RESULT, {
      ok: false,
      reason: result.kind === 'refused' ? 'protected' : 'failed',
    })
}

async function onShortcut(): Promise<void> {
  if (!state.enabled) return
  const focused = BrowserWindow.getFocusedWindow()
  const ownFocused = Boolean(focused && !focused.isDestroyed())

  if (process.platform === 'darwin') {
    await captureOnMac(ownFocused)

    return
  }
  sendToWindow(ownFocused && focused ? focused : showMainWindow(), WINDOW_CAPTURE_OPEN_PICKER)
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

export async function screenBlocked(): Promise<boolean> {
  if (process.platform !== 'darwin') return false
  const permissions = await readDesktopMacPermissions(screenHost(bundleRoot()))

  return permissions?.screen === false
}

export const windowCaptureChannels = {
  'window-capture:getState': (event: unknown) =>
    appWindow(event as never) ? state : { enabled: true },
  'window-capture:setEnabled': (event: unknown, enabled: unknown) =>
    appWindow(event as never) ? configureWindowCapture(enabled) : state,
  'window-capture:start': (event: unknown) => {
    if (!appWindow(event as never) || !state.enabled) return { ok: false }
    if (process.platform !== 'darwin') return { ok: true, picker: true }
    void captureOnMac(true)

    return { ok: true, picker: false }
  },
  'window-capture:list': async (event: unknown) => {
    if (!appWindow(event as never) || !state.enabled || process.platform === 'darwin')
      return { ok: false, reason: 'failed' }
    if (await screenBlocked()) return { ok: false, reason: 'permission' }
    try {
      return { ok: true, sources: await listWindowSources(protectedNames()) }
    } catch {
      return { ok: false, reason: 'failed' }
    }
  },
  'window-capture:capture': async (event: unknown, id: unknown) => {
    if (!appWindow(event as never) || !state.enabled || process.platform === 'darwin')
      return { ok: false, reason: 'failed' }
    if (await screenBlocked()) return { ok: false, reason: 'permission' }

    return captureSource(id, { protectedNames: protectedNames() })
  },
  'window-capture:requestPermission': async (event: unknown) => {
    if (!appWindow(event as never)) return { ok: false }
    if (process.platform === 'darwin') await askMacPermission('screen', screenHost(bundleRoot()))

    return { ok: true }
  },
} as const

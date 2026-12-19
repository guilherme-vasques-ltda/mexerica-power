// Main-process side of dictation in other apps: registers the system shortcut (on by default,
// saved under userData), holds the one microphone owner across windows, sends each press to one
// window only, tells every window to drop a dictation when a meeting takes the microphone, and
// writes the text to the clipboard. It keeps no dictated text.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { app, BrowserWindow, clipboard, globalShortcut, webContents } from 'electron'

import {
  isValidShortcut,
  parseGlobalDictationSettings,
} from '../../../../../packages/personal-areas/src/global-dictation.ts'
import { t } from '../i18n'

import type { GlobalDictationSettings } from '../../../../../packages/personal-areas/src/global-dictation.ts'
import type { IpcMainInvokeEvent, WebContents } from 'electron'

type MicKind = 'chat' | 'global' | 'meeting'

/** The renderer holding the microphone, with how many captures of each kind it opened. */
let holder: { id: number; kinds: Map<MicKind, number> } | null = null
let lastFocusedWindow: number | null = null
let settings: GlobalDictationSettings = parseGlobalDictationSettings(null)
let registeredShortcut: string | null = null

const settingsFile = () => join(app.getPath('userData'), 'global-dictation.json')

function readSettings(): GlobalDictationSettings {
  try {
    return parseGlobalDictationSettings(JSON.parse(readFileSync(settingsFile(), 'utf8')))
  } catch {
    return parseGlobalDictationSettings(null)
  }
}

function saveSettings(): void {
  try {
    writeFileSync(settingsFile(), JSON.stringify(settings))
  } catch {
    // An unwritable profile keeps today's choice for this run only.
  }
}

const holds = (kind: MicKind) => (holder?.kinds.get(kind) ?? 0) > 0

/** A running dictation keeps its window; otherwise the window in use gets the press. */
function dictationTarget(): WebContents | undefined {
  const owner = holder && holds('global') ? webContents.fromId(holder.id) : undefined

  if (owner && !owner.isDestroyed()) return owner
  const windows = BrowserWindow.getAllWindows()
    .filter((win) => !win.isDestroyed())
    .toSorted((a, b) => a.id - b.id)
  const chosen =
    BrowserWindow.getFocusedWindow() ??
    windows.find((win) => win.id === lastFocusedWindow) ??
    windows[0]

  return chosen && !chosen.isDestroyed() ? chosen.webContents : undefined
}

/** Drops any capture in every window; a meeting start also drops the chat's dictation. */
function broadcastCancel(meeting: boolean): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('global-dictation:cancel', { meeting })
  }
}

function unregisterCurrent(): void {
  if (!registeredShortcut) return
  try {
    globalShortcut.unregister(registeredShortcut)
  } catch {
    // ignore unregister failures during teardown or OS shortcut churn
  }
  registeredShortcut = null
}

export function disposeGlobalDictation(): void {
  unregisterCurrent()
}

/** Applies the saved choice at launch; a taken shortcut stays off without a prompt. */
export function initGlobalDictation(): void {
  app.on('browser-window-focus', (_event, win) => {
    lastFocusedWindow = win.id
  })
  configureGlobalDictation(readSettings(), { persist: false })
}

export function configureGlobalDictation(
  patch: { enabled?: boolean; shortcut?: string },
  options: { persist: boolean } = { persist: true },
): { ok: boolean; error?: string; state: GlobalDictationSettings } {
  const shortcut = patch.shortcut !== undefined ? patch.shortcut.trim() : settings.shortcut

  if (!isValidShortcut(shortcut)) {
    return {
      ok: false,
      error: t('Use at least one modifier key with a letter, number or function key.'),
      state: settings,
    }
  }
  unregisterCurrent()
  if (!(patch.enabled ?? settings.enabled)) {
    settings = { enabled: false, shortcut }
    if (options.persist) saveSettings()
    broadcastCancel(false)

    return { ok: true, state: settings }
  }

  let registered: boolean

  try {
    registered = globalShortcut.register(shortcut, () => {
      dictationTarget()?.send('global-dictation:triggered', {
        pausedForMeeting: holds('meeting'),
      })
    })
  } catch {
    registered = false
  }
  if (!registered) {
    settings = { enabled: false, shortcut }
    broadcastCancel(false)

    return {
      ok: false,
      error: t('Another app already uses this shortcut. Choose a different one.'),
      state: settings,
    }
  }
  registeredShortcut = shortcut
  settings = { enabled: true, shortcut }
  if (options.persist) saveSettings()

  return { ok: true, state: settings }
}

function forget(id: number): void {
  if (holder?.id === id) holder = null
}

function claimMic(sender: WebContents, kind: MicKind): boolean {
  if (holder && holder.id !== sender.id) {
    if (kind !== 'meeting' || holds('meeting')) return false
    holder = null
  }
  if (kind === 'meeting') broadcastCancel(true)
  if (!holder) {
    const id = sender.id

    holder = { id, kinds: new Map() }
    sender.once('destroyed', () => forget(id))
    sender.once('render-process-gone', () => forget(id))
    sender.once('did-navigate', () => forget(id))
  }
  holder.kinds.set(kind, (holder.kinds.get(kind) ?? 0) + 1)

  return true
}

function releaseMic(id: number, kind: MicKind): void {
  if (holder?.id !== id) return
  const left = (holder.kinds.get(kind) ?? 0) - 1

  if (left > 0) holder.kinds.set(kind, left)
  else holder.kinds.delete(kind)
  if (holder.kinds.size === 0) holder = null
}

const isMicKind = (kind: unknown): kind is MicKind =>
  kind === 'chat' || kind === 'global' || kind === 'meeting'

export const globalDictationChannels = {
  'global-dictation:get-state': () => settings,
  'global-dictation:configure': (
    _event: unknown,
    patch: { enabled?: boolean; shortcut?: string },
  ) => configureGlobalDictation(patch),
  'global-dictation:mic': (event: IpcMainInvokeEvent, action: unknown, kind: unknown) => {
    if (!isMicKind(kind)) return { ok: false }
    if (action === 'claim') return { ok: claimMic(event.sender, kind) }
    releaseMic(event.sender.id, kind)

    return { ok: true }
  },
  'global-dictation:copy': (_event: unknown, text: string) => {
    const clean = typeof text === 'string' ? text.trim() : ''

    if (clean) void clipboard.writeText(clean)

    return { ok: Boolean(clean) }
  },
} as const

// Main-process side of dictation in other apps: registers the system shortcut (on by default,
// saved under userData), sends each press to one window only, tells every window to drop a
// capture when a meeting recording starts, and writes the text to the clipboard. It keeps no
// dictated text.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { app, BrowserWindow, clipboard, globalShortcut } from 'electron'

import {
  isValidShortcut,
  parseGlobalDictationSettings,
} from '../../../../../packages/personal-areas/src/global-dictation.ts'
import { t } from '../i18n'

import type { GlobalDictationSettings } from '../../../../../packages/personal-areas/src/global-dictation.ts'
import type { IpcMainInvokeEvent } from 'electron'

const meetingWindows = new Set<number>()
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

/** The oldest open window owns the dictation, so two windows never capture at once. */
function dictationWindow(): BrowserWindow | undefined {
  return BrowserWindow.getAllWindows()
    .filter((win) => !win.isDestroyed())
    .sort((a, b) => a.id - b.id)[0]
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
      dictationWindow()?.webContents.send('global-dictation:triggered', {
        pausedForMeeting: meetingWindows.size > 0,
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

function setMeetingActive(event: IpcMainInvokeEvent, active: boolean): { ok: boolean } {
  const id = event.sender.id

  if (active) {
    if (!meetingWindows.has(id)) {
      meetingWindows.add(id)
      event.sender.once('destroyed', () => meetingWindows.delete(id))
    }
    broadcastCancel(true)
  } else meetingWindows.delete(id)

  return { ok: true }
}

export const globalDictationChannels = {
  'global-dictation:get-state': () => settings,
  'global-dictation:configure': (
    _event: unknown,
    patch: { enabled?: boolean; shortcut?: string },
  ) => configureGlobalDictation(patch),
  'global-dictation:set-meeting-active': (event: IpcMainInvokeEvent, active: unknown) =>
    setMeetingActive(event, active === true),
  'global-dictation:copy': (_event: unknown, text: string) => {
    const clean = typeof text === 'string' ? text.trim() : ''

    if (clean) void clipboard.writeText(clean)

    return { ok: Boolean(clean) }
  },
} as const

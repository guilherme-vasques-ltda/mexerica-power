// Electron main-process bridge for global dictation shortcut registration and clipboard delivery.
// Registers a real OS globalShortcut (on by default, saved under userData), pauses during local
// meeting recording, and always copies the dictated transcript to the clipboard.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { app, BrowserWindow, clipboard, globalShortcut } from 'electron'

import {
  createGlobalDictationController,
  isValidShortcut,
  parseGlobalDictationSettings,
} from '../../../../../packages/personal-areas/src/global-dictation.ts'
import { t } from '../i18n'

import type { GlobalDictationState } from '../../../../../packages/personal-areas/src/global-dictation.ts'

let meetingActive = false
let registeredShortcut: string | null = null

const controller = createGlobalDictationController({
  inserter: {
    // Native cross-app keystroke injection is not wired; always deliver safely via OS clipboard.
    insertIntoFocused: async () => false,
    copyToClipboard: async (text) => {
      await clipboard.writeText(text)
    },
  },
  isMeetingRecording: () => meetingActive,
})

const settingsFile = () => join(app.getPath('userData'), 'global-dictation.json')

function readSettings() {
  try {
    return parseGlobalDictationSettings(JSON.parse(readFileSync(settingsFile(), 'utf8')))
  } catch {
    return parseGlobalDictationSettings(null)
  }
}

function saveSettings(enabled: boolean, shortcut: string): void {
  try {
    writeFileSync(settingsFile(), JSON.stringify({ enabled, shortcut }))
  } catch {
    // An unwritable profile keeps today's choice for this run only.
  }
}

function sendToMainWindow(channel: string, payload: unknown): void {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]

  if (win && !win.isDestroyed()) {
    win.webContents.send(channel, payload)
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
  controller.configure({ enabled: false })
}

/** Applies the saved choice at launch; a taken shortcut stays off without a prompt. */
export function initGlobalDictation(): void {
  const saved = readSettings()

  configureGlobalDictation(saved, { persist: false })
}

export function configureGlobalDictation(
  patch: { enabled?: boolean; shortcut?: string },
  options: { persist: boolean } = { persist: true },
): {
  ok: boolean
  error?: string
  state: GlobalDictationState
} {
  const prev = controller.getState()
  const wantEnabled = patch.enabled ?? prev.enabled
  const rawShortcut = patch.shortcut !== undefined ? patch.shortcut.trim() : prev.shortcut

  if (patch.shortcut !== undefined && !isValidShortcut(rawShortcut)) {
    return {
      ok: false,
      error: t('Use at least one modifier key with a letter, number or function key.'),
      state: controller.getState(),
    }
  }

  unregisterCurrent()

  if (!wantEnabled) {
    if (options.persist) saveSettings(false, rawShortcut)

    return { ok: true, state: controller.configure({ enabled: false, shortcut: rawShortcut }) }
  }

  let registered: boolean

  try {
    registered = globalShortcut.register(rawShortcut, () => {
      if (meetingActive) {
        sendToMainWindow('global-dictation:triggered', { pausedForMeeting: true })

        return
      }
      sendToMainWindow('global-dictation:triggered', { pausedForMeeting: false })
    })
  } catch {
    registered = false
  }

  if (!registered) {
    return {
      ok: false,
      error: t('Another app already uses this shortcut. Choose a different one.'),
      state: controller.configure({ enabled: false, shortcut: rawShortcut }),
    }
  }

  registeredShortcut = rawShortcut
  if (options.persist) saveSettings(true, rawShortcut)

  return { ok: true, state: controller.configure({ enabled: true, shortcut: rawShortcut }) }
}

export const globalDictationChannels = {
  'global-dictation:get-state': () => controller.getState(),
  'global-dictation:configure': (
    _event: unknown,
    patch: { enabled?: boolean; shortcut?: string },
  ) => configureGlobalDictation(patch),
  'global-dictation:set-meeting-active': (_event: unknown, active: boolean) => {
    meetingActive = active

    return { ok: true }
  },
  'global-dictation:save-last': async (_event: unknown, text: string) => {
    const clean = typeof text === 'string' ? text.trim() : ''

    if (!clean) return { ok: false, state: controller.getState() }
    const result = await controller.finish(clean)

    return { ok: true, delivery: result.kind, state: controller.getState() }
  },
  'global-dictation:copy-last': async () => ({
    ok: await controller.copyLastDictation(),
    state: controller.getState(),
  }),
} as const

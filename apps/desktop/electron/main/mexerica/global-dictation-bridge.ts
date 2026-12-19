// Electron main-process bridge for global dictation shortcut registration and clipboard delivery.
// Registers a real OS globalShortcut (default off), pauses automatically during local meeting
// recording, and always copies the dictated transcript to the clipboard so nothing is lost.
import { BrowserWindow, clipboard, globalShortcut } from 'electron'

import {
  createGlobalDictationController,
  isValidShortcut,
} from '../../../../../packages/personal-areas/src/global-dictation.ts'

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

export function configureGlobalDictation(patch: { enabled?: boolean; shortcut?: string }): {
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
      error: 'Invalid shortcut format. Use modifiers plus a key, e.g. CommandOrControl+Shift+D.',
      state: controller.getState(),
    }
  }

  unregisterCurrent()

  if (!wantEnabled) {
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
      error: 'Could not register that shortcut. It may already be used by another app.',
      state: controller.configure({ enabled: false, shortcut: rawShortcut }),
    }
  }

  registeredShortcut = rawShortcut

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

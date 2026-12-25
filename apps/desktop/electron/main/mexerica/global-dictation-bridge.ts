// Main-process side of dictation in other apps: registers the system shortcut (on by default,
// saved under userData), holds the one microphone owner across windows, sends each press to one
// window only, tells every window to drop a dictation when a meeting takes the microphone, and
// writes the text to the clipboard. It keeps no dictated text. It also knows which windows have a
// meeting no note holds yet, so an automatic update waits for it.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { app, BrowserWindow, clipboard, globalShortcut, webContents } from 'electron'

import {
  isValidShortcut,
  parseGlobalDictationSettings,
} from '../../../../../packages/personal-areas/src/global-dictation.ts'
import { t } from '../i18n.ts'

import { isAuxiliaryWindow } from './auxiliary-windows.ts'

import type { GlobalDictationSettings } from '../../../../../packages/personal-areas/src/global-dictation.ts'
import type { IpcMainInvokeEvent, WebContents } from 'electron'

type MicKind = 'chat' | 'global' | 'meeting'

/** The one capture holding the microphone, by renderer and kind. */
let holder: { id: number; kind: MicKind } | null = null
let takingOver = false
const releaseWaiters = new Set<() => void>()
/** Bumped whenever a renderer's page goes away, so a claim made by the old page is void. */
const pages = new Map<number, number>()
/** Renderers with a meeting being recorded, saved or kept, and since when. */
const unsavedMeetings = new Map<number, number>()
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

const holds = (kind: MicKind) => holder?.kind === kind

/** Whether any window is recording a meeting now. */
export const meetingHoldsMic = () => holds('meeting')

/** Audio kept for longer than this no longer holds an automatic update: past a weekend or a
 * short trip, nobody is coming back for it. */
export const UNSAVED_MEETING_MS = 7 * 24 * 60 * 60_000

/** Whether an automatic restart now would lose a meeting in some window. */
export const meetingUnsaved = () =>
  [...unsavedMeetings.values()].some((since) => Date.now() - since < UNSAVED_MEETING_MS)

/** A running dictation keeps its window; otherwise the window in use gets the press. */
function dictationTarget(): WebContents | undefined {
  const owner = holder && holds('global') ? webContents.fromId(holder.id) : undefined

  if (owner && !owner.isDestroyed()) return owner
  const windows = BrowserWindow.getAllWindows()
    .filter((win) => !win.isDestroyed() && !isAuxiliaryWindow(win))
    .toSorted((a, b) => a.id - b.id)
  const focused = BrowserWindow.getFocusedWindow()
  const chosen =
    (focused && !isAuxiliaryWindow(focused) ? focused : undefined) ??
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
    if (!isAuxiliaryWindow(win)) lastFocusedWindow = win.id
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

const MEETING_TAKEOVER_MS = 2_000

function setHolder(next: typeof holder): void {
  holder = next
  if (next) return
  for (const wake of releaseWaiters) wake()
}

function watch(sender: WebContents): void {
  const id = sender.id

  if (pages.has(id)) return
  pages.set(id, 0)
  const forget = () => {
    pages.set(id, (pages.get(id) ?? 0) + 1)
    if (holder?.id === id) setHolder(null)
    unsavedMeetings.delete(id)
  }

  sender.on('did-navigate', forget)
  sender.on('render-process-gone', forget)
  sender.once('destroyed', () => {
    forget()
    pages.delete(id)
  })
}

/** Resolves once the holder lets go, or after the takeover limit for a window that hangs. */
function released(): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      releaseWaiters.delete(done)
      resolve()
    }
    const timer = setTimeout(done, MEETING_TAKEOVER_MS)

    releaseWaiters.add(done)
  })
}

/** Nothing shares the microphone; a meeting waits for a dictation to stop, then takes it. */
async function claimMic(sender: WebContents, kind: MicKind): Promise<boolean> {
  if (takingOver) return false
  watch(sender)
  if (holder) {
    if (kind !== 'meeting' || holder.kind === 'meeting') return false
    const page = pages.get(sender.id)

    takingOver = true
    broadcastCancel(true)
    await released()
    takingOver = false
    if (holder || sender.isDestroyed() || pages.get(sender.id) !== page) return false
  } else if (kind === 'meeting') broadcastCancel(true)
  setHolder({ id: sender.id, kind })

  return true
}

function releaseMic(id: number, kind: MicKind): void {
  if (holder?.id === id && holder.kind === kind) setHolder(null)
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
    if (action === 'claim') return claimMic(event.sender, kind).then((ok) => ({ ok }))
    releaseMic(event.sender.id, kind)

    return { ok: true }
  },
  'meeting:unsaved': ({ sender }: IpcMainInvokeEvent, unsaved: unknown) => {
    watch(sender)
    if (unsaved !== true) unsavedMeetings.delete(sender.id)
    else if (!unsavedMeetings.has(sender.id)) unsavedMeetings.set(sender.id, Date.now())
  },
  'global-dictation:copy': (_event: unknown, text: string) => {
    const clean = typeof text === 'string' ? text.trim() : ''

    if (clean) void clipboard.writeText(clean)

    return { ok: Boolean(clean) }
  },
} as const

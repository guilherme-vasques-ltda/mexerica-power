// Pure controller for system-wide dictation with guaranteed clipboard rescue fallback.
// Runtime imports stay free of Electron so this loads under plain `node --test`.

export const MAX_GLOBAL_DICTATION_MS = 5 * 60_000
/**
 * Four keys on purpose: Ctrl/Cmd+Shift+D is taken by VS Code, Chrome, Firefox, Slack and
 * Finder, and a global shortcut swallows the keys for every other app.
 */
export const DEFAULT_GLOBAL_DICTATION_SHORTCUT = 'CommandOrControl+Alt+Shift+D'
export const DEFAULT_GLOBAL_DICTATION_ENABLED = true

export type GlobalDictationSettings = { enabled: boolean; shortcut: string }

export type GlobalDictationPhase = 'idle' | 'listening' | 'transcribing'

export type GlobalDictationState = {
  enabled: boolean
  shortcut: string
  phase: GlobalDictationPhase
  startedAtMs: number | null
  pausedForMeeting: boolean
  lastTranscript: string | null
  lastDelivery: 'inserted' | 'copied' | null
}

export type DictationDeliveryResult =
  { kind: 'inserted'; text: string } | { kind: 'copied'; text: string; reason: string }

export type DictationInserter = {
  /** Attempts to insert text into the currently focused field outside the app. */
  insertIntoFocused: (text: string) => Promise<boolean>
  /** Always-safe fallback so the dictated text is never lost. */
  copyToClipboard: (text: string) => Promise<void>
}

const ACCELERATOR_MODIFIERS = new Set([
  'CommandOrControl',
  'Command',
  'Control',
  'Alt',
  'Option',
  'Shift',
])

/** One or more modifiers and one key: a bare key would be swallowed in every app. */
export function isValidShortcut(value: string): boolean {
  const parts = value.trim().split('+')
  const key = parts.at(-1) ?? ''
  const modifiers = parts.slice(0, -1)

  return (
    value.trim().length <= 64 &&
    modifiers.length > 0 &&
    modifiers.every((part) => ACCELERATOR_MODIFIERS.has(part)) &&
    new Set(modifiers).size === modifiers.length &&
    /^([A-Z0-9.,/]|Space|F([1-9]|1\d|2[0-4]))$/.test(key)
  )
}

/** Reads saved settings, falling back to the defaults for anything missing or malformed. */
export function parseGlobalDictationSettings(raw: unknown): GlobalDictationSettings {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>

  return {
    enabled: typeof value.enabled === 'boolean' ? value.enabled : DEFAULT_GLOBAL_DICTATION_ENABLED,
    shortcut:
      typeof value.shortcut === 'string' && isValidShortcut(value.shortcut)
        ? value.shortcut.trim()
        : DEFAULT_GLOBAL_DICTATION_SHORTCUT,
  }
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'OS'])

/**
 * Builds an Electron accelerator from a pressed key combination, or null while only
 * modifiers are held or when no modifier is used (a bare key would hijack typing).
 */
export function acceleratorFromKeys(
  event: {
    key: string
    code: string
    ctrlKey: boolean
    metaKey: boolean
    altKey: boolean
    shiftKey: boolean
  },
  mac: boolean,
): string | null {
  if (MODIFIER_KEYS.has(event.key)) return null
  const fromCode = /^Key([A-Z])$/.exec(event.code)?.[1] ?? /^Digit(\d)$/.exec(event.code)?.[1]
  const named: Record<string, string> = { Space: 'Space', Period: '.', Comma: ',', Slash: '/' }
  const key =
    fromCode ?? named[event.code] ?? (/^F([1-9]|1\d|2[0-4])$/.test(event.key) ? event.key : null)

  if (!key) return null
  const modifiers = [
    (mac ? event.metaKey : event.ctrlKey) ? 'CommandOrControl' : null,
    mac && event.ctrlKey ? 'Control' : null,
    event.altKey ? 'Alt' : null,
    event.shiftKey ? 'Shift' : null,
  ].filter((part): part is string => part !== null)

  if (modifiers.length === 0) return null

  return [...modifiers, key].join('+')
}

/** Electron accelerator to the app's 'mod+shift+d' combo form used by Kbd and comboText. */
export function acceleratorToCombo(accelerator: string): string {
  const names: Record<string, string> = {
    CommandOrControl: 'mod',
    Command: 'mod',
    Control: 'ctrl',
    Alt: 'alt',
    Option: 'alt',
    Shift: 'shift',
  }

  return accelerator
    .split('+')
    .map((part) => names[part] ?? part.toLowerCase())
    .join('+')
}

export function createGlobalDictationController(deps: {
  inserter: DictationInserter
  isMeetingRecording: () => boolean
  now?: () => number
}) {
  const now = deps.now ?? Date.now
  let state: GlobalDictationState = {
    enabled: false,
    shortcut: DEFAULT_GLOBAL_DICTATION_SHORTCUT,
    phase: 'idle',
    startedAtMs: null,
    pausedForMeeting: false,
    lastTranscript: null,
    lastDelivery: null,
  }
  const listeners = new Set<(next: GlobalDictationState) => void>()

  const emit = (patch: Partial<GlobalDictationState>) => {
    state = { ...state, ...patch }
    for (const listener of listeners) listener(state)

    return state
  }

  return {
    getState: (): GlobalDictationState => state,
    subscribe(listener: (next: GlobalDictationState) => void): () => void {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    configure(patch: { enabled?: boolean; shortcut?: string }): GlobalDictationState {
      const nextShortcut =
        patch.shortcut !== undefined
          ? isValidShortcut(patch.shortcut)
            ? patch.shortcut.trim()
            : state.shortcut
          : state.shortcut
      const enabled = patch.enabled ?? state.enabled

      if (!enabled) {
        return emit({
          enabled: false,
          shortcut: nextShortcut,
          phase: 'idle',
          startedAtMs: null,
          pausedForMeeting: false,
          lastTranscript: null,
          lastDelivery: null,
        })
      }

      return emit({ enabled, shortcut: nextShortcut })
    },
    /** Starts listening only when enabled and no local meeting is recording. */
    start():
      { ok: true } | { ok: false; reason: 'disabled' | 'meeting_active' | 'already_active' } {
      if (!state.enabled) return { ok: false, reason: 'disabled' }
      if (deps.isMeetingRecording()) {
        emit({ pausedForMeeting: true, phase: 'idle', startedAtMs: null })

        return { ok: false, reason: 'meeting_active' }
      }
      if (state.phase !== 'idle') return { ok: false, reason: 'already_active' }
      emit({ phase: 'listening', startedAtMs: now(), pausedForMeeting: false })

      return { ok: true }
    },
    /** Enforces the 5-minute safety cap for hands-free sessions. */
    hasTimedOut(): boolean {
      if (state.phase !== 'listening' || state.startedAtMs === null) return false

      return now() - state.startedAtMs >= MAX_GLOBAL_DICTATION_MS
    },
    markTranscribing(): GlobalDictationState {
      if (state.phase !== 'listening') return state

      return emit({ phase: 'transcribing' })
    },
    async finish(rawText: string): Promise<DictationDeliveryResult> {
      const text = rawText.trim()

      emit({ phase: 'idle', startedAtMs: null, pausedForMeeting: false })
      if (!text) return { kind: 'copied', text: '', reason: 'empty' }
      let inserted = false

      try {
        inserted = await deps.inserter.insertIntoFocused(text)
      } catch {
        inserted = false
      }
      if (inserted) {
        emit({ lastTranscript: text, lastDelivery: 'inserted' })

        return { kind: 'inserted', text }
      }
      await deps.inserter.copyToClipboard(text)
      emit({ lastTranscript: text, lastDelivery: 'copied' })

      return { kind: 'copied', text, reason: 'insertion_unavailable' }
    },
    cancel(): GlobalDictationState {
      return emit({ phase: 'idle', startedAtMs: null, pausedForMeeting: false })
    },
    async copyLastDictation(): Promise<boolean> {
      if (!state.lastTranscript) return false
      await deps.inserter.copyToClipboard(state.lastTranscript)

      return true
    },
  }
}

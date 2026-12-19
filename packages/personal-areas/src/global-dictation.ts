// Pure controller for system-wide dictation with guaranteed clipboard rescue fallback.
// Runtime imports stay free of Electron so this loads under plain `node --test`.

export const MAX_GLOBAL_DICTATION_MS = 5 * 60_000
export const DEFAULT_GLOBAL_DICTATION_SHORTCUT = 'CommandOrControl+Shift+D'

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

export function isValidShortcut(value: string): boolean {
  const trimmed = value.trim()

  return trimmed.length >= 3 && trimmed.length <= 64 && /[a-z0-9]$/i.test(trimmed)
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

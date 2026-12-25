// Pure state machine for bot-free local meeting recording on Desktop.
// Runtime imports stay free of Electron so this loads under plain `node --test`.

export type LocalMeetingPhase = 'idle' | 'recording' | 'transcribing' | 'saved' | 'error'

export type LocalMeetingSnapshot = {
  phase: LocalMeetingPhase
  title: string
  startedAtMs: number | null
  durationMs: number
}

export type StartLocalMeetingInput = {
  title: string
  /** Explicit confirmation that participants were notified before recording begins. */
  consentConfirmed: boolean
  nowMs?: number
}

export const DEFAULT_MEETING_TITLE = 'Meeting recording'

export function initialLocalMeetingSnapshot(): LocalMeetingSnapshot {
  return {
    phase: 'idle',
    title: '',
    startedAtMs: null,
    durationMs: 0,
  }
}

export function createLocalMeetingController() {
  let state: LocalMeetingSnapshot = initialLocalMeetingSnapshot()

  const emit = (next: LocalMeetingSnapshot) => {
    state = next

    return state
  }

  return {
    isRecording: () => state.phase === 'recording',
    start(input: StartLocalMeetingInput): LocalMeetingSnapshot {
      if (!input.consentConfirmed) {
        throw new Error('Confirm participant consent before starting local recording.')
      }
      if (state.phase === 'recording' || state.phase === 'transcribing') {
        throw new Error('A local meeting recording is already in progress.')
      }

      return emit({
        phase: 'recording',
        title: input.title.trim().slice(0, 200) || DEFAULT_MEETING_TITLE,
        startedAtMs: input.nowMs ?? Date.now(),
        durationMs: 0,
      })
    },
    markTranscribing(nowMs = Date.now()): LocalMeetingSnapshot {
      if (state.phase !== 'recording') return state
      const durationMs = state.startedAtMs === null ? 0 : Math.max(0, nowMs - state.startedAtMs)

      return emit({ ...state, phase: 'transcribing', durationMs })
    },
    markSaved(): LocalMeetingSnapshot {
      if (state.phase !== 'transcribing') return state

      return emit({ ...state, phase: 'saved' })
    },
    fail(): LocalMeetingSnapshot {
      return emit({ ...state, phase: 'error' })
    },
    cancel(): LocalMeetingSnapshot {
      return emit(initialLocalMeetingSnapshot())
    },
  }
}

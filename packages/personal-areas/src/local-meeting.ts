// Pure state machine for bot-free local meeting recording on Desktop.
// Runtime imports stay free of Electron so this loads under plain `node --test`.

export type LocalMeetingPhase =
  'idle' | 'recording' | 'transcribing' | 'summarizing' | 'saved' | 'error'

export type LocalMeetingSnapshot = {
  phase: LocalMeetingPhase
  meetingId: string | null
  title: string
  startedAtMs: number | null
  durationMs: number
  noteId: string | null
  error: string | null
  includeSystemAudio: boolean
}

export type StartLocalMeetingInput = {
  meetingId: string
  title: string
  /** Explicit confirmation that participants were notified before recording begins. */
  consentConfirmed: boolean
  includeSystemAudio?: boolean
  nowMs?: number
}

export const DEFAULT_MEETING_TITLE = 'Meeting recording'

export function initialLocalMeetingSnapshot(): LocalMeetingSnapshot {
  return {
    phase: 'idle',
    meetingId: null,
    title: '',
    startedAtMs: null,
    durationMs: 0,
    noteId: null,
    error: null,
    includeSystemAudio: false,
  }
}

export function createLocalMeetingController() {
  let state: LocalMeetingSnapshot = initialLocalMeetingSnapshot()
  const listeners = new Set<(next: LocalMeetingSnapshot) => void>()

  const emit = (next: LocalMeetingSnapshot) => {
    state = next
    for (const listener of listeners) listener(state)

    return state
  }

  return {
    getState: (): LocalMeetingSnapshot => state,
    subscribe(listener: (next: LocalMeetingSnapshot) => void): () => void {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    isRecording: () => state.phase === 'recording',
    start(input: StartLocalMeetingInput): LocalMeetingSnapshot {
      if (!input.consentConfirmed) {
        throw new Error('Confirm participant consent before starting local recording.')
      }
      if (
        state.phase === 'recording' ||
        state.phase === 'transcribing' ||
        state.phase === 'summarizing'
      ) {
        throw new Error('A local meeting recording is already in progress.')
      }

      return emit({
        phase: 'recording',
        meetingId: input.meetingId,
        title: input.title.trim().slice(0, 200) || DEFAULT_MEETING_TITLE,
        startedAtMs: input.nowMs ?? Date.now(),
        durationMs: 0,
        noteId: null,
        error: null,
        includeSystemAudio: Boolean(input.includeSystemAudio),
      })
    },
    markTranscribing(nowMs = Date.now()): LocalMeetingSnapshot {
      if (state.phase !== 'recording') return state
      const durationMs = state.startedAtMs === null ? 0 : Math.max(0, nowMs - state.startedAtMs)

      return emit({ ...state, phase: 'transcribing', durationMs })
    },
    markSummarizing(): LocalMeetingSnapshot {
      if (state.phase !== 'transcribing') return state

      return emit({ ...state, phase: 'summarizing' })
    },
    markSaved(noteId: string): LocalMeetingSnapshot {
      if (state.phase !== 'transcribing' && state.phase !== 'summarizing') return state

      return emit({ ...state, phase: 'saved', noteId, error: null })
    },
    fail(message: string): LocalMeetingSnapshot {
      return emit({ ...state, phase: 'error', error: message.trim() || 'Recording failed.' })
    },
    cancel(): LocalMeetingSnapshot {
      return emit(initialLocalMeetingSnapshot())
    },
  }
}

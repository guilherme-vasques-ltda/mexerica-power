import { useSyncExternalStore } from 'react'

import { getLocalMeetingSnapshot, subscribeLocalMeeting } from './localMeetingSession'

import type { LocalMeetingUIState } from './localMeetingSession'

/** Local recording needs the Desktop's transcription bridge; web builds hide it. */
export const canRecordLocalMeeting = (): boolean =>
  typeof window !== 'undefined' && 'voiceTranscribe' in (window.api ?? {})

export const useLocalMeetingPhase = (): LocalMeetingUIState['phase'] =>
  useSyncExternalStore(subscribeLocalMeeting, getLocalMeetingSnapshot, getLocalMeetingSnapshot)
    .phase

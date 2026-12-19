import { CheckCircle2, Copy, Download, RotateCw, Square, X } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import {
  cancelLocalMeeting,
  copyRecoveryText,
  dismissMeetingRecovery,
  downloadRecoveryAudio,
  getLocalMeetingSnapshot,
  recoveryForActiveTeam,
  retrySaveMeetingRecovery,
  stopAndSaveLocalMeeting,
  subscribeLocalMeeting,
} from './localMeetingSession'

import type { LocalMeetingUIState } from './localMeetingSession'

const formatElapsed = (elapsedMs: number) => {
  const totalSec = Math.max(0, Math.floor(elapsedMs / 1_000))
  const min = Math.floor(totalSec / 60)
  const sec = totalSec % 60

  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}

function statusText(state: LocalMeetingUIState): string {
  switch (state.phase) {
    case 'starting':
      return t('Waiting for microphone permission…')
    case 'recording':
      return `${t('Recording locally')} · ${formatElapsed(state.elapsedMs)}`
    case 'transcribing':
      return t('Transcribing meeting…')
    case 'saving':
      return t('Saving to Meetings…')
    case 'idle':
    case 'error':
      return state.error ?? t('Could not save meeting note')
  }
}

/**
 * App-level floating pill for local meeting recording. Stays visible across navigation
 * so leaving Notes never drops an active recording, and exposes retry/copy/download recovery
 * actions when transcription or saving fails.
 */
export function LocalMeetingIndicator() {
  const state = useSyncExternalStore(
    subscribeLocalMeeting,
    getLocalMeetingSnapshot,
    getLocalMeetingSnapshot,
  )
  const [, recheck] = useState(0)

  useEffect(() => {
    if (!state.recovery) return
    const timer = setInterval(() => recheck((n) => n + 1), 1_000)

    return () => clearInterval(timer)
  }, [state.recovery])

  if (state.phase === 'idle') return null
  if (state.recovery && !recoveryForActiveTeam()) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 z-floating flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-full border border-line-control bg-surface-raised py-1.5 pl-4 pr-2 text-[12.5px] text-main shadow-[var(--surface-shadow)]"
    >
      {state.phase === 'recording' ? (
        <span className="size-2.5 shrink-0 rounded-full bg-status-danger" aria-hidden />
      ) : (
        <CheckCircle2 className="size-4 shrink-0 text-secondary" aria-hidden />
      )}
      <span className="font-medium">{statusText(state)}</span>

      {state.phase === 'starting' && (
        <Button size="xs" variant="ghost" onClick={cancelLocalMeeting}>
          <X className="size-3.5" aria-hidden />
          {t('Cancel')}
        </Button>
      )}

      {state.phase === 'recording' && (
        <>
          <Button size="xs" variant="ghost" onClick={cancelLocalMeeting}>
            <X className="size-3.5" aria-hidden />
            {t('Cancel')}
          </Button>
          <Button size="xs" variant="destructive" onClick={() => void stopAndSaveLocalMeeting()}>
            <Square className="size-3" aria-hidden />
            {t('Stop and save')}
          </Button>
        </>
      )}

      {state.phase === 'error' && state.recovery && (
        <>
          {state.error !== t('Audio kept for download') && (
            <Button size="xs" variant="secondary" onClick={() => void retrySaveMeetingRecovery()}>
              <RotateCw className="size-3" aria-hidden />
              {t('Try again')}
            </Button>
          )}
          <Button size="xs" variant="ghost" onClick={() => void copyRecoveryText()}>
            <Copy className="size-3" aria-hidden />
            {t('Copy text')}
          </Button>
          {state.recovery.audioBlob && (
            <Button size="xs" variant="ghost" onClick={downloadRecoveryAudio}>
              <Download className="size-3" aria-hidden />
              {t('Download audio')}
            </Button>
          )}
          <Button size="xs" variant="ghost" onClick={dismissMeetingRecovery}>
            <X className="size-3.5" aria-hidden />
            {t('Close')}
          </Button>
        </>
      )}
    </div>
  )
}

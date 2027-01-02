import { Loader2, Square } from 'lucide-react'
import { useEffect, useSyncExternalStore } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { isLocalMeetingRecording } from '../meetings/localMeetingSession'

import { cancelDictationSession } from './dictationSession'
import { useKeepsDesktopOpen } from '../desktop-updates/restartActivity'
import { globalDictation, onDictationNotice } from './globalDictationSession'
import { microphoneMissingText, onMicrophoneGone } from './microphone'

import type { DictationNotice } from './globalDictationCapture'

/** The microphone opening while the window is in the background is always announced. */
function announceBackgroundListening(): void {
  if (typeof Notification === 'undefined') return
  try {
    const notice = new Notification(t('Dictation is listening'), {
      body: t('Press the shortcut again to stop and copy the text.'),
      silent: true,
    })

    notice.onclick = () => window.focus()
  } catch {
    // The in-app bar still shows the microphone is on.
  }
}

function showNotice(notice: DictationNotice, reason?: string): void {
  switch (notice) {
    case 'paused_for_meeting':
      toast.info(
        t('Dictation paused'),
        t('Global dictation pauses automatically while recording a meeting.'),
      )
      break
    case 'no_team':
      toast.info(t('Dictation stopped'), t('Sign in and open a team to use dictation.'))
      break
    case 'mic_busy':
      toast.info(
        t('Dictation paused'),
        t('The microphone is already recording in a conversation. Finish that first.'),
      )
      break
    case 'team_changed':
      toast.info(t('Dictation stopped'), t('You changed teams, so this dictation was discarded.'))
      break
    case 'mic_unavailable':
      toast.error(
        t('Could not start dictation'),
        t('Check microphone permission in your system settings and try again.'),
      )
      break
    case 'mic_missing':
      toast.error(t('Could not start dictation'), microphoneMissingText())
      break
    case 'listening_in_background':
      announceBackgroundListening()
      break
    case 'time_limit':
      toast.info(
        t('Safety limit reached'),
        t('Stopping global dictation at 5 minutes and copying transcript.'),
      )
      break
    case 'no_speech':
      toast.info(t('No speech detected'), t('Try speaking closer to your microphone.'))
      break
    case 'copied':
      toast.success(t('Dictation copied'), t('Ready to paste where your cursor is.'))
      break
    case 'failed':
      toast.error(t('Dictation failed'), reason ?? t('Check your connection and try again.'))
      break
  }
}

/**
 * App-level listener for the system dictation shortcut: shows the bar while the microphone is
 * on and turns capture notices into toasts. The capture itself lives in `globalDictationSession`.
 */
export function GlobalDictationHost() {
  const phase = useSyncExternalStore(
    (listener) => globalDictation.subscribe(listener),
    () => globalDictation.phase(),
    () => globalDictation.phase(),
  )

  useKeepsDesktopOpen(phase !== 'idle')

  useEffect(() => {
    const offNotice = onDictationNotice(showNotice)
    const offGone = onMicrophoneGone(() =>
      toast.error(
        t('The microphone was disconnected'),
        t('The recording stopped. The app does not switch to another microphone by itself.'),
      ),
    )
    const offTrigger = window.api?.onGlobalDictationTriggered?.((payload) => {
      if (payload.pausedForMeeting) {
        globalDictation.cancel()
        showNotice('paused_for_meeting')

        return
      }
      void globalDictation.toggle()
    })
    const offCancel = window.api?.onGlobalDictationCancel?.(({ meeting }) => {
      globalDictation.cancel()
      if (meeting && !isLocalMeetingRecording()) cancelDictationSession()
    })

    return () => {
      offNotice()
      offGone()
      offTrigger?.()
      offCancel?.()
      globalDictation.cancel()
    }
  }, [])

  if (phase === 'idle' || phase === 'starting') return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 z-floating flex -translate-x-1/2 items-center gap-2 rounded-full border border-line-control bg-surface-raised py-1.5 pl-4 pr-2 text-[12.5px] text-main shadow-[var(--surface-shadow)]"
    >
      {phase === 'recording' ? (
        <span className="size-2.5 shrink-0 rounded-full bg-status-danger" aria-hidden />
      ) : (
        <Loader2 className="size-3.5 shrink-0 animate-spin text-secondary" aria-hidden />
      )}
      <span className="font-medium">
        {phase === 'recording' ? t('Dictating…') : t('Copying dictation…')}
      </span>
      {phase === 'recording' && (
        <Button size="xs" variant="destructive" onClick={() => void globalDictation.stop()}>
          <Square className="size-3" aria-hidden />
          {t('Stop & copy')}
        </Button>
      )}
    </div>
  )
}

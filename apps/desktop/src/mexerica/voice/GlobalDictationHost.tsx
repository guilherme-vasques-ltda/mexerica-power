import { Loader2, Mic, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { MAX_GLOBAL_DICTATION_MS } from '../../../../../packages/personal-areas/src/global-dictation'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { activeTeam } from '../../lib/analytics'
import { isLocalMeetingRecording } from '../meetings/localMeetingSession'

type HostPhase = 'idle' | 'recording' | 'transcribing'

/** The microphone opening while the window is in the background is always announced. */
function announceBackgroundListening(): void {
  if (document.hasFocus() || typeof Notification === 'undefined') return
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

/**
 * App-level listener for the OS global dictation shortcut. Records from the microphone
 * (pausing whenever a local meeting is active), enforces a 5-minute safety limit, transcribes
 * via the existing voice IPC, and copies the result to the OS clipboard.
 */
export function GlobalDictationHost() {
  const [phase, setPhase] = useState<HostPhase>('idle')
  const phaseRef = useRef<HostPhase>('idle')
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const capTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const setHostPhase = (next: HostPhase) => {
    phaseRef.current = next
    setPhase(next)
  }

  const releaseMedia = () => {
    if (capTimerRef.current !== null) {
      clearTimeout(capTimerRef.current)
      capTimerRef.current = null
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop()
      streamRef.current = null
    }
    recorderRef.current = null
  }

  const stopAndCopy = async () => {
    if (phaseRef.current !== 'recording') return
    const recorder = recorderRef.current
    const mimeType = recorder?.mimeType || 'audio/webm'

    setHostPhase('transcribing')
    try {
      if (recorder && recorder.state !== 'inactive') {
        await new Promise<void>((resolve) => {
          recorder.addEventListener('stop', () => resolve(), { once: true })
          recorder.stop()
        })
      }
    } finally {
      releaseMedia()
    }

    const blob = new Blob(chunksRef.current, { type: mimeType })

    chunksRef.current = []
    const teamId = activeTeam()

    if (blob.size === 0 || !teamId || !window.api?.voiceTranscribe) {
      setHostPhase('idle')
      toast.info(t('Dictation stopped'), t('Sign in and open a team to use dictation.'))

      return
    }

    try {
      const bytes = new Uint8Array(await blob.arrayBuffer())
      const result = await window.api.voiceTranscribe(
        teamId,
        {
          filename: `dictation-${String(Date.now())}.webm`,
          bytes,
          contentType: mimeType,
        },
        t('Global voice dictation'),
      )
      const text = typeof result?.text === 'string' ? result.text.trim() : ''

      if (!text) {
        toast.info(t('No speech detected'), t('Try speaking closer to your microphone.'))
      } else {
        await window.api.globalDictationSaveLast?.(text)
        toast.success(t('Dictation copied'), t('Ready to paste where your cursor is.'))
      }
    } catch {
      toast.error(t('Dictation failed'), t('Check your connection and try again.'))
    } finally {
      setHostPhase('idle')
    }
  }

  const startRecording = async () => {
    if (phaseRef.current !== 'idle') return
    if (isLocalMeetingRecording()) {
      toast.info(
        t('Dictation paused'),
        t('Global dictation pauses automatically while recording a meeting.'),
      )

      return
    }
    if (!navigator.mediaDevices?.getUserMedia) return
    if (!activeTeam()) {
      toast.info(t('Dictation stopped'), t('Sign in and open a team to use dictation.'))

      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })

      streamRef.current = stream
      chunksRef.current = []
      const recorder = new MediaRecorder(stream)

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.start(500)
      recorderRef.current = recorder
      setHostPhase('recording')
      announceBackgroundListening()
      capTimerRef.current = setTimeout(() => {
        toast.info(
          t('Safety limit reached'),
          t('Stopping global dictation at 5 minutes and copying transcript.'),
        )
        void stopAndCopy()
      }, MAX_GLOBAL_DICTATION_MS)
    } catch {
      releaseMedia()
      setHostPhase('idle')
      toast.error(
        t('Could not start dictation'),
        t('Check microphone permission in your system settings and try again.'),
      )
    }
  }

  useEffect(() => {
    const off = window.api?.onGlobalDictationTriggered?.((payload) => {
      if (payload.pausedForMeeting || isLocalMeetingRecording()) {
        toast.info(
          t('Dictation paused'),
          t('Global dictation pauses automatically while recording a meeting.'),
        )

        return
      }
      if (phaseRef.current === 'recording') {
        void stopAndCopy()
      } else if (phaseRef.current === 'idle') {
        void startRecording()
      }
    })

    return () => {
      off?.()
      releaseMedia()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (phase === 'idle') return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 left-1/2 z-floating flex -translate-x-1/2 items-center gap-2 rounded-full border border-line-control bg-surface-raised py-1.5 pl-3.5 pr-2 text-[12.5px] text-main shadow-[var(--surface-shadow)]"
    >
      {phase === 'recording' ? (
        <Mic className="size-3.5 shrink-0 text-status-danger" aria-hidden />
      ) : (
        <Loader2 className="size-3.5 shrink-0 animate-spin text-secondary" aria-hidden />
      )}
      <span className="font-medium">
        {phase === 'recording' ? t('Global dictation active…') : t('Copying dictation…')}
      </span>
      {phase === 'recording' && (
        <Button size="xs" variant="secondary" onClick={() => void stopAndCopy()}>
          <Square className="size-3" aria-hidden />
          {t('Stop & copy')}
        </Button>
      )}
    </div>
  )
}

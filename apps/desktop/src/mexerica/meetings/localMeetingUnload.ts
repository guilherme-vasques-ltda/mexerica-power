// Closing, quitting or restarting while a meeting is being recorded, saved or kept: the window
// stays and says why, and the main process holds an automatic update until the meeting is safe.
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { activeTeam } from '../../lib/analytics'

import type { LocalMeetingUIState } from './localMeetingSave'

let bound = false

/** The bar shows only in the team that recorded the meeting, so elsewhere nothing points to it. */
function sayKept({ error, recovery }: LocalMeetingUIState): void {
  if (recovery && recovery.scope.teamId !== activeTeam())
    toast.info(t('Local meeting'), t('Unsaved changes'))
  else
    toast.info(
      error ?? t('Could not save meeting note'),
      recovery?.audioBlob
        ? t('You can download the audio file from the recovery bar.')
        : t('Your meeting text is kept here. Retry saving or copy it.'),
    )
}

function sayWhy(state: LocalMeetingUIState): void {
  switch (state.phase) {
    case 'idle':
      return
    case 'starting':
      toast.info(t('Waiting for microphone permission…'))

      return
    case 'recording':
      toast.info(
        t('Recording locally'),
        t('A meeting is being recorded and uses the microphone. Try again when it ends.'),
      )

      return
    case 'transcribing':
      toast.info(t('Transcribing meeting…'))

      return
    case 'saving':
      toast.info(t('Saving to Meetings…'))

      return
    case 'error':
      sayKept(state)
  }
}

/** Binds once per window, at its first meeting. */
export function bindUnloadGuard(
  state: () => LocalMeetingUIState,
  subscribe: (listener: () => void) => () => void,
): void {
  if (bound || typeof window === 'undefined') return
  bound = true
  window.addEventListener('beforeunload', (event) => {
    if (state().phase === 'idle') return
    event.preventDefault()
    event.returnValue = ''
    sayWhy(state())
  })
  let unsaved = false

  subscribe(() => {
    if (unsaved === (state().phase !== 'idle')) return
    unsaved = !unsaved
    void window.api?.meetingUnsaved?.(unsaved).catch(() => undefined)
  })
}

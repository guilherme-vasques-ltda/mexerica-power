// The app's one "Show on screen" session, wired to the main process, the shared microphone and
// the conversation open in this window.
import { api } from '../../api'
import { activeTeam } from '../../lib/analytics'
import { onMeetingStarting } from '../meetings/meetingStartSignal'
import { createDictationCapture } from '../voice/globalDictationCapture'
import { systemDictationDeps } from '../voice/globalDictationSession'
import { openComposer } from '../window-capture/composerTarget'

import { createShowOnScreen } from './session'

import type { AskResult } from './session'

export const showOnScreen = createShowOnScreen({
  select: () =>
    window.api?.showOnScreenSelect?.() ?? Promise.resolve({ ok: false, reason: 'cancelled' }),
  cancelSelect: () => void window.api?.showOnScreenCancelSelect?.(),
  destination: () => openComposer()?.destination?.() ?? null,
  ask: async ({ key }, { bytes, text }, current) => {
    const path = await window.api?.showOnScreenSave?.(bytes)

    if (!path) throw new Error('The picture could not be saved')
    let result: AskResult = 'moved'

    try {
      if (current()) result = (await openComposer()?.ask?.(key, path, text)) ?? 'moved'

      return result
    } finally {
      if (result === 'moved') void window.api?.showOnScreenDiscard?.(path)
    }
  },
  activeTeam,
  micBusy: systemDictationDeps.micBusy,
  createVoice: (hooks) =>
    createDictationCapture({
      ...systemDictationDeps,
      ...hooks,
      // The panel is on screen the whole time, so no system notice is needed.
      inBackground: () => false,
    }),
  publish: (view) => void window.api?.showOnScreenPanel?.(view),
  allowScreen: () => void api.windowCaptureRequestPermission(),
  raise: () => void window.api?.showOnScreenRaise?.(),
})

onMeetingStarting(() => showOnScreen.meetingStarting())

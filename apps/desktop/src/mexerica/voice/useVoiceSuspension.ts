import { useEffect, useState } from 'react'

import { api } from '../../api'
import { onSettingsChanged } from '../../components/agent/panel/sessionSettingsChanged'

import { voiceSuspensionOf } from './voice-mark'

import type { VoiceSuspension } from './voice-mark'

/**
 * Whether the Full Access switch of a conversation is on but suspended by a request said in a live
 * call, as the server says it. Read again when a turn starts or ends and when the mode is saved.
 * Kept apart from the mode the panel caches: that one stays what is in effect, since a copy or an
 * edit of the conversation starts in it.
 */
export function useVoiceSuspension(
  sessionId: string | undefined,
  streaming: boolean,
): VoiceSuspension | undefined {
  const [state, setState] = useState<{ sessionId: string; suspension?: VoiceSuspension }>()

  useEffect(() => {
    if (!sessionId) return
    let alive = true
    const load = () =>
      void api.agentGetAutoModeBypass(sessionId).then(
        (answer) => {
          if (alive) setState({ sessionId, suspension: voiceSuspensionOf(answer) })
        },
        () => {
          // Unreachable or not created yet: nothing to say.
        },
      )
    const stop = onSettingsChanged(sessionId, load)

    load()

    return () => {
      alive = false
      stop()
    }
  }, [sessionId, streaming])

  return sessionId && state?.sessionId === sessionId ? state.suspension : undefined
}

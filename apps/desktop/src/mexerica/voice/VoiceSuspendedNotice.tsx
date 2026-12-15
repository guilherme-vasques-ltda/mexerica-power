import { PhoneCall } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { onSettingsChanged } from '../../components/agent/panel/sessionSettingsChanged'

import { voiceSuspensionOf, voiceSuspensionText } from './voice-mark'

import type { VoiceSuspension } from './voice-mark'

/**
 * Above the composer of a conversation whose Full Access switch is on but suspended by a request
 * said in a live call: why, and how it comes back. Read again when the turn starts or ends and
 * when the mode is saved; nothing shows when the server says nothing.
 */
export function VoiceSuspendedNotice({
  sessionId,
  streaming,
}: {
  sessionId: string
  streaming: boolean
}) {
  const [state, setState] = useState<{ sessionId: string; suspension?: VoiceSuspension }>()

  useEffect(() => {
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
  const suspension = state?.sessionId === sessionId ? state.suspension : undefined

  if (!suspension) return null

  return (
    <div
      role="status"
      className="mx-3 mb-1.5 flex items-start gap-1.5 rounded-md bg-surface-muted px-2.5 py-1.5 text-[12px] text-secondary"
    >
      <PhoneCall className="mt-[2px] size-3.5 shrink-0" strokeWidth={1.8} aria-hidden />
      <span className="min-w-0">{voiceSuspensionText(suspension)}</span>
    </div>
  )
}

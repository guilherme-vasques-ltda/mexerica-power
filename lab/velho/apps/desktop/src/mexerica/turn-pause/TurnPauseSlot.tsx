import { useSyncExternalStore } from 'react'

import { subscribeTurnGuards, turnGuardState } from '../turn-guards/turnGuards'

import { useTurnPause } from './state'
import { TurnPauseCard } from './TurnPauseCard'

/** Above the composer: the card of a paused turn, when the server announced it and one is open. */
export function TurnPauseSlot({
  streamId,
  sessionId,
  teamId,
}: {
  streamId: string | null | undefined
  sessionId: string | undefined
  teamId: string | undefined
}) {
  const live = useSyncExternalStore(subscribeTurnGuards, () => turnGuardState(streamId))
  const { pause, capabilities, key } = useTurnPause(sessionId, teamId, live?.paused?.pauseId)

  if (!pause || !sessionId) return null

  return (
    <TurnPauseCard
      key={pause.id}
      pause={pause}
      capabilities={capabilities}
      sessionId={sessionId}
      teamId={teamId}
      queryKey={key}
    />
  )
}

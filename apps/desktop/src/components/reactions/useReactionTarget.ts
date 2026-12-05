// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMemo } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useReactionsOn } from '../../mexerica/reactions/state'

import type { ReactionTarget } from './reactionStore'

/** Where the signed-in viewer reacts, or undefined where they may not (the backend agrees). */
export function useReactionTarget(
  teamId: string | undefined,
  sessionId: string | undefined,
  canReact: boolean,
): ReactionTarget | undefined {
  const user = useCurrentUser()
  const on = useReactionsOn()

  return useMemo(
    () =>
      on && canReact && teamId && sessionId && user
        ? { teamId, sessionId, viewer: { type: 'user', id: user.id, name: user.name } }
        : undefined,
    [on, canReact, teamId, sessionId, user],
  )
}

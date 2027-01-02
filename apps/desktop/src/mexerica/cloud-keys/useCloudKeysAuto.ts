import { useEffect } from 'react'

import { parseCloudKeys } from '../../../shared/mexerica/cloud-keys'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { refreshInputRequests } from '../../lib/inputRequestRefresh'

import type { AgentConversation } from '../../api/agent-types'

/** Each request once: refused, it is the person's to answer. */
const tried = new Set<string>()

/** Gives the keys the person lets this computer give by itself, wherever they are in the app. */
export function useCloudKeysAuto(
  teamId: string,
  listing: readonly Pick<AgentConversation, 'canManage' | 'inputRequests'>[] | undefined,
) {
  const userId = useCurrentUser()?.id

  useEffect(() => {
    for (const row of listing ?? []) {
      // Only its owner's device gives anything.
      if (!userId || !row.canManage) continue
      for (const { id, status, cloudKeys } of row.inputRequests ?? []) {
        const ask = status === 'open' ? parseCloudKeys(cloudKeys) : null

        if (!ask || tried.has(id)) continue
        tried.add(id)
        void window.api.cloudKeysGive(teamId, ask, true).then(
          ({ given }) => {
            if (given) refreshInputRequests()
          },
          // The card is still there to answer.
          () => undefined,
        )
      }
    }
  }, [teamId, listing, userId])
}

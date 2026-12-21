// Mexerica (MEP-1574, slice 7): a delivery a reads gate let through may wait in the queue behind
// another turn. Before it is published or a turn starts, it is checked again against what is stored
// now, under the consent the gate passed with. If any of it changed, the delivery is dropped.
import { config } from '@/config'
import { getTeamMembership } from '@/lib/identity'

import { liveDestinationPrivate } from './destination'
import { loadLiveSource } from './source'
import { standingOf } from './standing'

import type { ReadsDeps } from './runner'

const liveDeps: Pick<ReadsDeps, 'loadSource' | 'isMember' | 'destinationPrivate'> = {
  loadSource: loadLiveSource,
  isMember: async (userId, teamId) => Boolean(await getTeamMembership(userId, teamId)),
  destinationPrivate: (live) =>
    liveDestinationPrivate(live.userId, live.teamId, live.targetSessionId),
}

export async function readsDeliveryStands(
  triggerId: string,
  sessionId: string,
  consent: string,
  deps: Pick<ReadsDeps, 'loadSource' | 'isMember' | 'destinationPrivate'> = liveDeps,
  enabled: boolean = config.mexericaGateReads.enabled,
): Promise<boolean> {
  if (!enabled) return false
  const standing = await standingOf(deps, triggerId, { consent })

  return 'live' in standing && standing.live.targetSessionId === sessionId
}

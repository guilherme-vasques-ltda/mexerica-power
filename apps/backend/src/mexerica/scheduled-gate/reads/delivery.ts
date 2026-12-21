// Mexerica (MEP-1574, slice 7): a delivery a reads gate let through never waits in the shared
// queue and never goes to an outside channel. It is checked against what is stored now, under the
// consent the gate passed with, before anything is done for it, and a busy conversation drops it.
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

/** The run claim for a delivery that stands, or null: it never waits in the shared queue. */
export async function claimReadsDelivery(
  triggerId: string | undefined,
  sessionId: string,
  consent: string,
  claim: () => Promise<(() => void) | null>,
  stands: typeof readsDeliveryStands = readsDeliveryStands,
): Promise<(() => void) | null> {
  if (!triggerId || !(await stands(triggerId, sessionId, consent))) return null

  return await claim()
}

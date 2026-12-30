// What each of the person's Bots has on its plate, for Berga's routing
// (MEP-715): steps waiting to start, Tasks running now and steps waiting on the
// person, read for every eligible Bot with one query.
import { isCrashed } from './run-crash'
import { bergaRequests } from './dispatch-store'

import type { BergaRequestDoc, BergaScope, StoredStep } from './dispatch-store'
import type { Collection } from 'mongodb'

export type BotQueue = {
  botId: string
  /** Steps accepted but not yet running. */
  queued: number
  /** The Tasks running now, by session id. */
  inProgress: string[]
  /** Steps waiting on an answer from the person. */
  needsUser: number
}

type QueueStep = Pick<StoredStep, 'botId' | 'status' | 'sessionId'> & Partial<StoredStep>

export function summarizeQueues(
  botIds: readonly string[],
  requests: readonly { steps: readonly QueueStep[] }[],
): BotQueue[] {
  const queues = new Map(
    botIds.map((botId) => [botId, { botId, queued: 0, inProgress: [] as string[], needsUser: 0 }]),
  )

  for (const { steps } of requests)
    for (const step of steps) {
      const queue = queues.get(step.botId)

      if (!queue || isCrashed(step)) continue
      if (step.status === 'pending' || step.status === 'starting') queue.queued++
      else if (step.status === 'running') queue.inProgress.push(step.sessionId)
      else if (step.status === 'waiting') queue.needsUser++
    }

  return [...queues.values()]
}

export async function agentQueues(
  scope: BergaScope,
  botIds: readonly string[],
  requests: Pick<Collection<BergaRequestDoc>, 'find'> = bergaRequests(),
  mode?: 'unpaused',
): Promise<BotQueue[]> {
  if (!botIds.length) return []
  const open = await requests
    .find(
      {
        userId: scope.userId,
        teamId: scope.teamId,
        status: 'running',
        ...(mode === 'unpaused'
          ? { pausedAt: { $exists: false }, expiringAt: { $exists: false } }
          : {}),
        'steps.botId': { $in: [...botIds] },
      },
      {
        projection: {
          'steps.botId': 1,
          'steps.status': 1,
          'steps.sessionId': 1,
          'steps.reasonCode': 1,
        },
      },
    )
    .toArray()

  return summarizeQueues(botIds, open)
}

/** The queues of the Bots Berga may delegate to: the person's own. */
export function overviewQueues(
  scope: BergaScope,
  bots: readonly { botId: string; access: 'delegate' | 'group' }[],
  requests?: Pick<Collection<BergaRequestDoc>, 'find'>,
): Promise<BotQueue[]> {
  const owned = bots.filter((bot) => bot.access === 'delegate').map((bot) => bot.botId)

  return agentQueues(scope, owned, requests)
}

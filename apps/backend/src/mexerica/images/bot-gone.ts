// What a deleted Bot, team or account left at fal.ai is asked to stop, while the order still says
// what to stop and the key is still there to ask with.
import { decryptLinearSecret } from '@/lib/byos/secrets'

import { sameTeam } from '../team-data/sign-in-erasure'
import { falFetch } from './net'
import { stopAtFal } from './orders'
import { eraseAccountImages, imageOrderCollection, mongoImageKeyStore } from './store'

import type { ImageDeps } from './orders'
import type { ImageOrder } from './types'
import type { Filter } from 'mongodb'

type StopDeps = Pick<ImageDeps, 'keys' | 'sealer' | 'http'>

const liveDeps = (): StopDeps => ({
  keys: mongoImageKeyStore(),
  sealer: { open: decryptLinearSecret },
  http: falFetch,
})

/** Runs before the orders are erased. fal.ai may finish, and charge, all the same. */
async function stopImages(whose: Filter<ImageOrder>, deps: StopDeps): Promise<void> {
  // First: a send still under way then finds its order closed, and stops what it sent by itself.
  await imageOrderCollection().updateMany(
    { ...whose, state: { $in: ['waiting', 'sending', 'uncertain'] } },
    { $set: { state: 'canceled', updatedAt: new Date() }, $unset: { leaseUntil: '' } },
  )
  const running = await imageOrderCollection()
    .find({ ...whose, state: 'running' })
    .toArray()

  await Promise.all(
    running.map(async (order) => {
      if (order.requestId) await stopAtFal(deps, order, order.requestId).catch(() => undefined)
    }),
  )
}

export const stopBotImages = (botId: string, deps = liveDeps()) => stopImages({ botId }, deps)

/** Stops, then erases, everything image creation keeps for a person. */
export async function endAccountImages(userId: string, deps = liveDeps()): Promise<void> {
  await stopImages({ ownerUserId: userId }, deps)
  await eraseAccountImages(userId)
}

/** Stops, then erases, a team's orders. The keys stay: they are each person's. */
export async function endTeamImages(teamId: string, deps = liveDeps()): Promise<void> {
  const whose = { teamId: sameTeam(teamId) }

  await stopImages(whose, deps)
  await imageOrderCollection().deleteMany(whose)
}

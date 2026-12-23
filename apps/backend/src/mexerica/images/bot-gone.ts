// What a deleted Bot, team or account left at fal.ai is asked to stop, while the order still says
// what to stop and the key is still there to ask with.
import { decryptLinearSecret } from '@/lib/byos/secrets'

import { sameTeam } from '../team-data/sign-in-erasure'
import { falFetch } from './net'
import { stopAtFal } from './orders'
import { eraseAccountImages, imageOrderCollection, mongoImageKeyStore } from './store'

import type { ImageDeps } from './orders'
import type { ImageOrder } from './types'
import type { StoredVoiceKey } from '@/mexerica/voice/keys'
import type { Filter } from 'mongodb'

type StopDeps = Pick<ImageDeps, 'keys' | 'sealer' | 'http'>

const liveDeps = (): StopDeps => ({
  keys: mongoImageKeyStore(),
  sealer: { open: decryptLinearSecret },
  http: falFetch,
})

/** Closes the orders fal.ai is not known to have, and answers the ones it has. */
async function closeOrders(whose: Filter<ImageOrder>): Promise<ImageOrder[]> {
  // First: a send still under way then finds its order closed, and stops what it sent by itself.
  await imageOrderCollection().updateMany(
    { ...whose, state: { $in: ['waiting', 'sending', 'uncertain'] } },
    { $set: { state: 'canceled', updatedAt: new Date() }, $unset: { leaseUntil: '' } },
  )

  return imageOrderCollection()
    .find({ ...whose, state: 'running' })
    .toArray()
}

/** Never fails. fal.ai may finish, and charge, all the same. */
async function askToStop(deps: StopDeps, running: ImageOrder[], key?: StoredVoiceKey) {
  await Promise.all(
    running.map(async (order) => {
      if (order.requestId) await stopAtFal(deps, order, order.requestId, key).catch(() => undefined)
    }),
  )
}

/** Runs before the orders are erased. */
const stopImages = async (whose: Filter<ImageOrder>, deps: StopDeps) =>
  askToStop(deps, await closeOrders(whose))

export const stopBotImages = (botId: string, deps = liveDeps()) => stopImages({ botId }, deps)

/** Erases everything image creation keeps for a person, and asks fal.ai to stop what it has. */
export async function endAccountImages(userId: string, deps = liveDeps()): Promise<void> {
  const running = await closeOrders({ ownerUserId: userId })
  // Without a key there is nothing to ask with, and the erasure goes on all the same.
  const key = running.length ? await deps.keys.get(userId, 'fal').catch(() => null) : null

  // With the key in hand, so neither the key nor what is erased next waits for fal.ai's answer.
  if (key) void askToStop(deps, running, key)
  await eraseAccountImages(userId)
}

/** Stops, then erases, a team's orders. The keys stay: they are each person's. */
export async function endTeamImages(teamId: string, deps = liveDeps()): Promise<void> {
  const whose = { teamId: sameTeam(teamId) }

  await stopImages(whose, deps)
  await imageOrderCollection().deleteMany(whose)
}

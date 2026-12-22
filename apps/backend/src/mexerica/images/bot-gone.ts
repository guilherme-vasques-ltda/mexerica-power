// What a deleted Bot left at fal.ai is asked to stop, while the order still says what to stop.
import { decryptLinearSecret } from '@/lib/byos/secrets'

import { falFetch } from './net'
import { stopAtFal } from './orders'
import { imageOrderCollection, mongoImageKeyStore } from './store'

import type { ImageDeps } from './orders'

type StopDeps = Pick<ImageDeps, 'keys' | 'sealer' | 'http'>

const liveDeps = (): StopDeps => ({
  keys: mongoImageKeyStore(),
  sealer: { open: decryptLinearSecret },
  http: falFetch,
})

/** Runs before the orders are erased. fal.ai may finish, and charge, all the same. */
export async function stopBotImages(botId: string, deps: StopDeps = liveDeps()): Promise<void> {
  // First: a send still under way then finds its order closed, and stops what it sent by itself.
  await imageOrderCollection().updateMany(
    { botId, state: { $in: ['waiting', 'sending', 'uncertain'] } },
    { $set: { state: 'canceled', updatedAt: new Date() }, $unset: { leaseUntil: '' } },
  )
  const running = await imageOrderCollection().find({ botId, state: 'running' }).toArray()

  await Promise.all(
    running.map(async (order) => {
      if (order.requestId) await stopAtFal(deps, order, order.requestId).catch(() => undefined)
    }),
  )
}

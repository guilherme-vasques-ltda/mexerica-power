// What image creation keeps for each person, for the registry: key, Bots let in, orders and use.
import { eraseAccountImages, imageOrderCollection, imageUsageCollection } from '../images/store'

import { sameTeam, sweepErasedAccountRows } from './sign-in-erasure'

import type { TeamDataEntry } from './types'

/** An order that ends as its account is erased can write after the receipt. */
const sweep = sweepErasedAccountRows([
  ['mexerica_image_choices', '_id'],
  ['mexerica_image_orders', 'ownerUserId'],
  ['mexerica_image_usage', 'payerUserId'],
])

export const IMAGES_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_image_keys',
    holds: "Each person's sealed fal.ai key",
    exported: false,
    why: 'A key is a secret, and it belongs to the person, not the team',
    reconnect: () =>
      Promise.resolve([
        {
          category: 'mexerica:image-keys',
          reason:
            'fal.ai keys are personal secrets and stay with each account on the source server',
          nextAction: 'On another server, each member adds their fal.ai key again in Settings',
        },
      ]),
    eraseAccount: eraseAccountImages,
  },
  {
    collection: 'mexerica_image_choices',
    holds: 'Which of their Bots each person lets create images',
    exported: false,
    why: "A choice of the Bots' maker, made with their own key",
    eraseAccount: eraseAccountImages,
    sweep,
  },
  {
    collection: 'mexerica_image_orders',
    holds: 'Each image a Bot asked for: its text, size, most it could cost and how it ended',
    exported: false,
    why: "A request to the person's own account; the finished image is in the Bot's files",
    eraseTeam: (teamId) => imageOrderCollection().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: eraseAccountImages,
    sweep,
    expiresWithin: '90 days',
  },
  {
    collection: 'mexerica_image_usage',
    holds: "How many images each Bot sent per day, paid by its maker's key",
    exported: false,
    why: 'Counters that hold the daily limit',
    eraseTeam: (teamId) => imageUsageCollection().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: eraseAccountImages,
    sweep,
    expiresWithin: '2 days',
  },
]

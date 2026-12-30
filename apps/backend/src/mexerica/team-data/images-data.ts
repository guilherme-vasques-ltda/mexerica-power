// What image creation keeps for each person, for the registry: key, Bots let in, orders and use.
import { endAccountImages, endTeamImages } from '../images/bot-gone'
import { falPassCollection, falRequestCollection } from '../images/relay-store'
import { imageUsageCollection } from '../images/store'

import { sameTeam, sweepErasedAccountRows } from './sign-in-erasure'

import type { TeamDataEntry } from './types'

const eraseAccount = (userId: string) => endAccountImages(userId)

/** An order that ends as its account is erased can write after the receipt. */
const sweep = sweepErasedAccountRows([
  ['mexerica_image_choices', '_id'],
  ['mexerica_image_orders', 'ownerUserId'],
  ['mexerica_image_usage', 'payerUserId'],
  ['mexerica_fal_passes', 'ownerUserId'],
  ['mexerica_fal_requests', 'ownerUserId'],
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
    eraseAccount,
  },
  {
    collection: 'mexerica_image_choices',
    holds:
      'Which of their Bots each person lets create images or send their own requests to fal.ai',
    exported: false,
    why: "A choice of the Bots' maker, made with their own key",
    eraseAccount,
    sweep,
  },
  {
    collection: 'mexerica_image_orders',
    holds: 'Each image a Bot asked for: its text, size, most it could cost and how it ended',
    exported: false,
    why: "A request to the person's own account; the finished image is in the Bot's files",
    eraseTeam: (teamId) => endTeamImages(teamId),
    eraseAccount,
    sweep,
    expiresWithin: '90 days',
  },
  {
    collection: 'mexerica_image_usage',
    holds: "How many images each Bot sent per day, paid by its maker's key",
    exported: false,
    why: 'Counters that hold the daily limit',
    eraseTeam: (teamId) => imageUsageCollection().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount,
    sweep,
    expiresWithin: '2 days',
  },
  {
    collection: 'mexerica_fal_passes',
    holds:
      'Each batch a Bot asked to send to fal.ai: its texts, settings, cost and what the person decided',
    exported: false,
    why: "A request to the person's own account; its pass only works on this server",
    eraseTeam: (teamId) => falPassCollection().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount,
    sweep,
    expiresWithin: '90 days',
  },
  {
    collection: 'mexerica_fal_requests',
    holds: 'Which request each Bot sent to fal.ai, without its content',
    exported: false,
    why: "It only lets the same Bot ask about a request on the person's own account",
    eraseTeam: (teamId) => falRequestCollection().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount,
    sweep,
    expiresWithin: '90 days',
  },
]

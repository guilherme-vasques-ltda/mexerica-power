// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { MAX_ACCOUNT_BOTS } from '../account-bots'
import { membershipIn, teamMembers } from '../composio-departure-marks'

import { availableProvider } from './availability'
import { accountFilter, badBot, knownProvider, notFound, ownBots } from './connections'
import { connectionView } from './grants'
import { notMember } from './membership'
import { officialMcpConnections, ready } from './store'

import type { Account } from './connections'

const botIds = z.array(z.string().min(1).max(160)).max(MAX_ACCOUNT_BOTS)

export const accessReviewBody = z.strictObject({
  reviewedAt: z.iso.datetime(),
  before: botIds,
  after: botIds,
})

/** Apply the complete reviewed choice in one write. */
export async function saveAccountAccessReview(input: Account & z.infer<typeof accessReviewBody>) {
  const wanted = [...new Set(input.after)]
  const before = new Set(input.before)
  const added = wanted.filter((id) => !before.has(id))
  const provider = added.length ? availableProvider(input.provider) : knownProvider(input.provider)

  await ready()
  const membership = membershipIn(await teamMembers(input.teamId), input.userId)

  if (membership.state !== 'active') throw notMember()
  const mine = {
    ...accountFilter(input, provider),
    ...(membership.entries === 1
      ? { $or: [{ membership: membership.generation }, { membership: { $exists: false } }] }
      : { membership: membership.generation }),
    status: { $ne: 'closing' as const },
  }

  if (added.length && !(await ownBots(input, added))) throw badBot()
  const updated = await officialMcpConnections().findOneAndUpdate(
    {
      ...mine,
      ...(added.length ? { status: 'active' as const } : {}),
      updatedAt: new Date(input.reviewedAt),
      botIds: input.before,
    },
    {
      $set: {
        botIds: wanted,
        updatedAt: new Date(Math.max(Date.now(), Date.parse(input.reviewedAt) + 1)),
      },
    },
    { returnDocument: 'after' },
  )

  if (updated) return connectionView(updated)
  if (!(await officialMcpConnections().findOne(mine, { projection: { _id: 1 } }))) throw notFound()
  throw new AppError(
    409,
    'connection_policy_changed',
    'These permissions changed; reload them and try again',
  )
}

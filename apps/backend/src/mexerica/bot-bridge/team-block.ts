// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentMessages } from '@/lib/agent/db/shared'
import { withTransaction } from '@/lib/db'

import { linkProvider, supportsDelivery } from './providers'
import { bridgeLinks } from './store'

import type { Link, Turn } from './store'

function cancelReceiptWrites(userId: string, linkId: string, turn: Turn) {
  const message = {
    userId,
    sessionId: turn.channel,
    messageId: `bridge-request-${turn.id}`,
    role: 'user' as const,
    'metadata.source': 'nuphos',
    'metadata.sender.type': 'user',
    'metadata.sender.id': userId,
    moderationRemovedAt: { $exists: false },
    textRemovedAt: { $exists: false },
  }

  return [
    {
      updateOne: {
        filter: {
          ...message,
          'externalBotReceipt.linkId': linkId,
          'externalBotReceipt.epoch': turn.epoch,
          'externalBotReceipt.state': { $in: ['pending', 'claimed'] },
        },
        update: { $set: { 'externalBotReceipt.state': 'canceled' } },
      },
    },
    {
      updateOne: {
        filter: { ...message, externalBotReceipt: { $exists: false } },
        update: {
          $set: {
            externalBotReceipt: {
              linkId,
              epoch: turn.epoch,
              state: 'canceled' as const,
              expiresAt: turn.expiresAt,
              ...(turn.noticeAcceptedAt && { noticeAcceptedAt: turn.noticeAcceptedAt }),
              ...(turn.fetchedAt && { fetchedAt: turn.fetchedAt }),
            },
          },
        },
      },
    },
  ]
}

async function revokeLink(id: string, teamIds: readonly string[]) {
  const filter = { _id: id, teamId: { $in: [...teamIds] } }

  await withTransaction(async (session) => {
    const link = await bridgeLinks()
      .aggregate<Pick<Link, 'provider' | 'userId' | 'turns'> & { now: Date }>(
        [
          { $match: filter },
          {
            $project: {
              userId: 1,
              provider: 1,
              'turns.id': 1,
              'turns.channel': 1,
              'turns.epoch': 1,
              'turns.state': 1,
              'turns.expiresAt': 1,
              'turns.noticeAcceptedAt': 1,
              'turns.fetchedAt': 1,
              now: '$$NOW',
            },
          },
        ],
        { session },
      )
      .next()

    if (!link) return
    const canceled = link.turns.filter(
      (turn) => (turn.state === 'pending' || turn.state === 'claimed') && turn.expiresAt > link.now,
    )

    await bridgeLinks().updateOne(
      filter,
      {
        $set: {
          revoked: true,
          grants: [],
          ...(canceled.length && { 'turns.$[queued].state': 'canceled' }),
        },
        $unset: {
          invite: '',
          bearer: '',
          bell: '',
          schedule: '',
          agent: '',
          ...(canceled.length && { 'turns.$[queued].claimUntil': '' as const }),
        },
      },
      {
        session,
        ...(canceled.length && {
          arrayFilters: [{ 'queued.id': { $in: canceled.map((turn) => turn.id) } }],
        }),
      },
    )

    if (canceled.length && supportsDelivery(linkProvider(link)))
      await agentMessages().bulkWrite(
        canceled.flatMap((turn) => cancelReceiptWrites(link.userId, id, turn)),
        { session, ordered: false },
      )
  })
}

/** End delivery from existing links. Commit one link and its receipts at a time. */
export async function revokeBlockedTeamLinks(teamIds: readonly string[]) {
  if (!teamIds.length) return
  const candidates = bridgeLinks().find(
    { teamId: { $in: [...teamIds] } },
    { projection: { _id: 1 } },
  )

  for await (const link of candidates) await revokeLink(link._id, teamIds)
}

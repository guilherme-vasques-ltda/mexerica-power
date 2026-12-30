// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentMessages } from '@/lib/agent/db/shared'
import { withTransaction } from '@/lib/db'

import { bridgeLinks } from './store'

import type { Link } from './store'

async function revokeLink(id: string, teamIds: readonly string[]) {
  const filter = { _id: id, teamId: { $in: [...teamIds] } }

  await withTransaction(async (session) => {
    const link = await bridgeLinks()
      .aggregate<Pick<Link, 'userId' | 'turns'> & { now: Date }>(
        [
          { $match: filter },
          {
            $project: {
              userId: 1,
              'turns.id': 1,
              'turns.channel': 1,
              'turns.epoch': 1,
              'turns.state': 1,
              'turns.expiresAt': 1,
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

    if (canceled.length)
      await agentMessages().bulkWrite(
        canceled.map((turn) => ({
          updateOne: {
            filter: {
              userId: link.userId,
              sessionId: turn.channel,
              messageId: `bridge-request-${turn.id}`,
              'externalBotReceipt.linkId': id,
              'externalBotReceipt.epoch': turn.epoch,
              'externalBotReceipt.state': { $in: ['pending', 'claimed'] },
            },
            update: { $set: { 'externalBotReceipt.state': 'canceled' } },
          },
        })),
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

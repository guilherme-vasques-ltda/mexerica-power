// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { withTransaction } from '@/lib/db'

import { saveReceipts } from './receipts'
import { activeClock, bridgeLinks, channelGuard, live, member, turnActive } from './store'
import { touch } from './turns'

import type { Grant, Link, Scope } from './store'

/** Record only an authorized inbox consultation. Discovery, ping and room enumeration do not call this. */
export async function consulted(scope: Scope, binding: Link, grant: Grant, ids: string[]) {
  const guard = await channelGuard(scope, grant.channel)
  let completed = false

  await withTransaction(async (session) => {
    completed = false
    await member(scope, session)
    await touch(guard, session)
    const current = await bridgeLinks().findOneAndUpdate(
      {
        ...live(scope),
        _id: binding._id,
        bearer: binding.bearer,
        'grants.epoch': grant.epoch,
        $expr: { $and: [activeClock, ...ids.map((id) => turnActive(id, grant.epoch, 'claimed'))] },
      },
      [
        {
          $set: {
            grants: {
              $map: {
                input: '$grants',
                in: {
                  $cond: [
                    { $eq: ['$$this.epoch', grant.epoch] },
                    { $mergeObjects: ['$$this', { lastCheckInAt: '$$NOW' }] },
                    '$$this',
                  ],
                },
              },
            },
            ...(ids.length && {
              turns: {
                $map: {
                  input: '$turns',
                  in: {
                    $cond: [
                      { $in: ['$$this.id', ids] },
                      {
                        $mergeObjects: [
                          '$$this',
                          { fetchedAt: { $ifNull: ['$$this.fetchedAt', '$$NOW'] } },
                        ],
                      },
                      '$$this',
                    ],
                  },
                },
              },
            }),
          },
        },
      ],
      { session, returnDocument: 'after' },
    )

    if (!current) return
    await saveReceipts(
      scope,
      binding._id,
      current.turns.filter((turn) => ids.includes(turn.id)),
      session,
    )
    completed = true
  })

  return completed
}

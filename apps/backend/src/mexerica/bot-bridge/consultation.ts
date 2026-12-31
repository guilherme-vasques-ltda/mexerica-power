// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { withTransaction } from '@/lib/db'

import { consultationOpen } from '../berga/consultation'
import { linkProvider, supportsDelivery } from './providers'
import { saveReceipts } from './receipts'
import {
  activeClock,
  bridgeLinks,
  channelGuard,
  live,
  member,
  turnActive,
  unavailable,
} from './store'
import { canFetch, checkout } from './turn-deadline'
import { touch } from './turns'

import type { Grant, Link, Scope, Turn } from './store'

/** Leaves out a Berga step's question that may not go out now. */
export async function allowedOut(scope: Scope, turns: Turn[]) {
  const open = await Promise.all(
    turns.map(({ consultation, ...turn }) =>
      consultation
        ? consultationOpen(scope, { ...turn, consultation }, true)
        : Promise.resolve(true),
    ),
  )

  return turns.filter((_, index) => open[index])
}

/** Reserve the whole inbox result and record its evidence in one transaction. */
export async function claimInbox(scope: Scope, binding: Link, grant: Grant, limit: number) {
  const guard = await channelGuard(scope, grant.channel)
  const filter = {
    ...live(scope),
    _id: binding._id,
    bearer: binding.bearer,
    'grants.epoch': grant.epoch,
  }
  let waiting: { id: string; question: string }[] = []

  await withTransaction(async (session) => {
    waiting = []
    await member(scope, session)
    await touch(guard, session)
    const current = await bridgeLinks()
      .aggregate<Link & { mongoNow: Date }>([{ $match: filter }, { $set: { mongoNow: '$$NOW' } }], {
        session,
      })
      .next()

    if (!current) throw unavailable()
    const fetchable = current.turns.filter(
      (turn) =>
        turn.channel === grant.channel &&
        turn.epoch === grant.epoch &&
        canFetch(turn, current.mongoNow),
    )
    const ready = (await allowedOut(scope, fetchable)).slice(0, limit)

    for (const turn of ready) {
      const claimed = await bridgeLinks().updateOne(
        { ...filter, $expr: { $and: [activeClock, turnActive(turn.id, grant.epoch, turn.state)] } },
        checkout(current, turn, current.mongoNow),
        {
          session,
          arrayFilters: [
            { 'target.id': turn.id, 'target.epoch': grant.epoch, 'target.state': turn.state },
          ],
        },
      )

      if (claimed.matchedCount) waiting.push({ id: turn.id, question: turn.text })
    }

    if (!supportsDelivery(linkProvider(current))) return
    const ids = waiting.map(({ id }) => id)
    const recorded = await bridgeLinks().findOneAndUpdate(
      {
        ...filter,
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

    if (!recorded) throw unavailable()
    await saveReceipts(
      scope,
      binding._id,
      recorded.turns.filter((turn) => ids.includes(turn.id)),
      session,
    )
  })

  return waiting
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import {
  activeClock,
  bridgeLinks,
  channelGuard,
  channelText,
  conflict,
  dueDeletion,
  hash,
  linkLife,
  live,
  member,
  turnActive,
  unavailable,
} from './store'
import { privateAddressProviderIds } from './providers'
import { append, touch } from './turns'

import type { Link, Scope, Turn } from './store'

export async function connector(
  secret: string,
  room: string | undefined,
  {
    global,
    allowed,
    disabledTeams,
    fromAddress = false,
  }: {
    global: boolean
    allowed: readonly Scope[]
    disabledTeams: readonly string[]
    /** The secret came in the connector's address: only providers that need it accept that. */
    fromAddress?: boolean
  },
) {
  if (!global && !allowed.length) return
  const binding = await bridgeLinks().findOne({
    ...(!global && { $or: [...allowed] }),
    teamId: { $nin: [...disabledTeams] },
    bearer: hash(secret),
    revoked: { $ne: true },
    ...(fromAddress && { provider: { $in: privateAddressProviderIds } }),
    $expr: activeClock,
  })

  if (!binding) return
  const scope = { teamId: binding.teamId, userId: binding.userId }

  await member(scope)
  await bridgeLinks().updateOne({ _id: binding._id, bearer: binding.bearer }, [
    { $set: { seenAt: '$$NOW', expiresAt: linkLife() } },
    { $unset: 'bell.missedAt' },
  ])
  const grant = binding.grants.find(
    (item) =>
      !item.paused &&
      (room ? item.kind === 'room' && item.channel === room : item.kind === 'direct'),
  )

  if (!grant) return room ? undefined : { pull: () => null, reply: () => 'rejected' }
  const filter = () => ({
    ...live(scope),
    _id: binding._id,
    bearer: binding.bearer,
    'grants.epoch': grant.epoch,
  })
  const validTurn = (id: string) => ({
    ...filter(),
    $expr: { $and: [activeClock, turnActive(id, grant.epoch)] },
  })

  return {
    async pull() {
      const guard = await channelGuard(scope, grant.channel)
      let job: Turn | undefined

      await withTransaction(async (session) => {
        job = undefined
        await member(scope, session)
        await touch(guard, session)
        const current = await bridgeLinks()
          .aggregate<Link & { mongoNow: Date }>(
            [{ $match: filter() }, { $set: { mongoNow: '$$NOW' } }],
            { session },
          )
          .next()

        if (!current) return
        const turn = current.turns.find(
          (item) =>
            item.epoch === grant.epoch &&
            item.state === 'pending' &&
            item.expiresAt > current.mongoNow,
        )

        if (!turn) return
        const claimed = await bridgeLinks().updateOne(
          {
            ...validTurn(turn.id),
            turns: {
              $elemMatch: { id: turn.id, state: 'pending' },
            },
          },
          { $set: { 'turns.$[target].state': 'claimed' } },
          {
            session,
            arrayFilters: [
              { 'target.id': turn.id, 'target.epoch': grant.epoch, 'target.state': 'pending' },
            ],
          },
        )

        if (claimed.matchedCount) job = turn
      })
      const opened = job as Turn | undefined

      if (!opened || !(await bridgeLinks().findOne(validTurn(opened.id)))) return null
      await member(scope)

      return { id: opened.id, question: opened.text }
    },
    async reply(id: string, text: string) {
      const guard = await channelGuard(scope, grant.channel)
      const digest = hash(text)
      const current = await bridgeLinks().findOne(validTurn(id))
      const turn = current?.turns.find((item) => item.id === id && item.epoch === grant.epoch)

      if (turn?.state === 'answered') return turn.answerHash === digest ? 'duplicate' : 'conflict'
      if (!turn || turn.state !== 'claimed') return 'rejected'
      try {
        const result = await append(
          scope,
          grant,
          `bridge-reply-${turn.id}`,
          channelText(text),
          {
            version: 1,
            source: 'agent.thread',
            sender: {
              type: 'agent',
              id: binding._id,
              displayName: binding.name,
            },
            sentAt: new Date().toISOString(),
            replyTo: {
              id: `bridge-request-${turn.id}`,
              authorName: 'Mexerica',
              text: channelText(turn.text),
            },
          },
          guard,
          async (session) => {
            if (await dueDeletion(scope.userId, session)) throw unavailable()
            await member(scope, session)
            const changed = await bridgeLinks().updateOne(
              {
                ...validTurn(id),
                turns: {
                  $elemMatch: {
                    id,
                    epoch: grant.epoch,
                    state: 'claimed',
                  },
                },
              },
              {
                $set: { 'turns.$[target].state': 'answered', 'turns.$[target].answerHash': digest },
              },
              {
                session,
                arrayFilters: [
                  { 'target.id': id, 'target.epoch': grant.epoch, 'target.state': 'claimed' },
                ],
              },
            )

            if (!changed.matchedCount) throw conflict()
          },
          async (session) => {
            if (!(await bridgeLinks().findOne(validTurn(id), { session, projection: { _id: 1 } })))
              throw conflict()
          },
        )

        return result ? 'applied' : 'rejected'
      } catch (error) {
        if (!(error instanceof AppError) || error.status !== 409) throw error
        const fresh = (await bridgeLinks().findOne(validTurn(id)))?.turns.find(
          (item) => item.id === id && item.epoch === grant.epoch,
        )

        if (fresh?.state !== 'answered') return 'rejected'

        return fresh.answerHash === digest ? 'duplicate' : 'conflict'
      }
    },
  }
}

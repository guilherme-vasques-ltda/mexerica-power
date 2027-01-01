// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { appendTranscriptMessages } from '@/lib/agent/db/transcript'
import { AppError } from '@/lib/errors'

import { agentDue } from './agents'
import { ringFor } from './bell'
import { linkProvider, supportsDelivery } from './providers'
import { requestMessageId, saveReceipts } from './receipts'
import {
  activeClock,
  after,
  bridgeLinks,
  channelGuard,
  channelText,
  conflict,
  live,
  member,
  source,
  turnLimit,
  unavailable,
} from './store'
import { turnMinutes } from './turn-deadline'

import type { ConsultationRef } from '../berga/consultation'
import type { Grant, Scope, Turn } from './store'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { ClientSession, Filter } from 'mongodb'

// A request past its deadline can no longer be fetched nor answered: it leaves on the next one.
// Answered ones stay until then, only to recognise a retry; the limit counts what still waits.
const liveTurns = { $filter: { input: '$turns', cond: { $gt: ['$$this.expiresAt', '$$NOW'] } } }
const queuedTurns = {
  $filter: {
    input: liveTurns,
    as: 'turn',
    cond: { $in: ['$$turn.state', ['pending', 'claimed']] },
  },
}

export async function touch(guard: Filter<AgentConversation>, session: ClientSession) {
  const result = await agentConversations().updateOne(
    guard,
    {
      $inc: { externalBotBridgeFence: 1 },
    },
    { session },
  )

  if (!result.matchedCount) throw unavailable()
}

export function append(
  scope: Scope,
  grant: Grant,
  messageId: string,
  text: string,
  metadata: MessageMetadata,
  guard: Filter<AgentConversation>,
  beforeAppend: (session: ClientSession) => Promise<void>,
  afterAppend?: (session: ClientSession) => Promise<void>,
) {
  return appendTranscriptMessages(
    {
      ...scope,
      sessionId: grant.channel,
      title: '',
      firstMessage: '',
      preserveTitle: true,
      messages: [{ id: messageId, role: 'user', parts: [{ type: 'text', text }], metadata }],
    },
    guard,
    beforeAppend,
    afterAppend,
  )
}

export async function ask(
  scope: Scope,
  id: string,
  channel: string,
  request: string,
  text: string,
  berga?: {
    epoch: string
    answerBy: Date
    consultation: ConsultationRef
    /** Records the person's approval in the same transaction that queues the question. */
    approve: (session: ClientSession) => Promise<void>
  },
) {
  const [name, guard, binding] = await Promise.all([
    member(scope),
    channelGuard(scope, channel),
    source(scope, id),
  ])
  const grant = binding?.grants.find((item) => item.channel === channel && !item.paused)

  if (!grant || !binding || (berga && grant.epoch !== berga.epoch)) throw unavailable()
  const provider = linkProvider(binding)
  const track = supportsDelivery(provider)
  const previous = binding.turns.find(
    (turn) => turn.channel === channel && turn.request === request,
  )

  if (previous) {
    if (
      previous.epoch !== grant.epoch ||
      previous.text !== text ||
      previous.expiresAt <= binding.mongoNow
    )
      throw conflict()

    return { id: previous.id }
  }
  const expiresAt = berga?.answerBy ?? after(turnMinutes(binding, binding.mongoNow))
  const turn: Omit<Turn, 'expiresAt'> = {
    id: randomUUID(),
    request,
    channel,
    epoch: grant.epoch,
    text,
    state: 'pending',
    ...(berga && { consultation: berga.consultation }),
  }
  const result = await append(
    scope,
    grant,
    requestMessageId(turn.id),
    `@${binding.name}\n${channelText(text)}`,
    {
      version: 1,
      source: 'nuphos',
      sender: { type: 'user', id: scope.userId, displayName: name },
      sentAt: new Date().toISOString(),
    },
    guard,
    async (session) => {
      await member(scope, session)
      const before = track ? await source(scope, id, session) : undefined
      const changed = await bridgeLinks().updateOne(
        {
          ...live(scope),
          _id: id,
          'grants.epoch': grant.epoch,
          turns: { $not: { $elemMatch: { request, channel } } },
          $expr: { $and: [activeClock, { $lt: [{ $size: queuedTurns }, turnLimit] }] },
        },
        [
          {
            $set: {
              turns: {
                $concatArrays: [
                  liveTurns,
                  [
                    {
                      $mergeObjects: [
                        { $literal: turn },
                        { expiresAt, ...(track && { createdAt: '$$NOW' }) },
                      ],
                    },
                  ],
                ],
              },
            },
          },
        ],
        { session },
      )

      if (!changed.matchedCount) throw conflict()
      await berga?.approve(session)
      if (before) {
        const current = await source(scope, id, session)
        const kept = new Set(current?.turns.map((item) => item.id))

        await saveReceipts(
          scope,
          id,
          before.turns.filter((item) => !kept.has(item.id)),
          session,
        )
      }
    },
    track
      ? async (session) => {
          const current = await source(scope, id, session)
          const added = current?.turns.find((item) => item.id === turn.id)

          if (added) await saveReceipts(scope, id, [added], session)
          if (provider === 'grok') await ringFor(id, session)
        }
      : undefined,
  ).catch(async (error: unknown) => {
    if (!(error instanceof AppError) || error.code !== 'bridge_conflict') throw error
    await channelGuard(scope, channel)
    const current = await source(scope, id)
    const stored = current?.turns.find(
      (item) => item.request === request && item.channel === channel,
    )

    if (
      current?.grants.some((item) => item.epoch === grant.epoch) &&
      stored?.epoch === grant.epoch &&
      stored.text === text &&
      stored.expiresAt > current.mongoNow
    )
      return stored
    throw error
  })

  if (!result) throw unavailable()
  await agentDue(id).catch(() => {})

  return { id: 'id' in result ? result.id : turn.id }
}

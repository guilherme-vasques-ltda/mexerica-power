import { describe, expect, test } from 'bun:test'

import { OpenAbRpcError } from '@/lib/claude-code-preview/openab-acp-errors'
import { AppError } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { usageHolds } from './bot-presence'
import { agentConversations } from './db'
import { clearSpent } from './db/participants'
import { noteReplyFailed } from './reply-failed'

import type * as dbActual from '@/lib/db'

const memory = portabilityDb()

useDb({ db: (() => memory) as unknown as typeof dbActual.db })

const signedOut = () => new AppError(409, 'runtime_login_required', 'Sign the agent in again.')
const offline = () => new AppError(409, 'runtime_offline', 'The computer is offline.')

/** A channel with a member's post, and a Bot owned by someone who is not in it. */
async function seed(bot: string) {
  await agentConversations().insertOne({
    sessionId: `${bot}-channel`,
    userId: 'member',
    teamId: 'team',
    title: 'Chat',
    messageCount: 1,
  } as never)
  await agentConversations().insertOne({
    sessionId: bot,
    userId: 'owner',
    teamId: 'team',
    title: 'Scribe',
    agentRuntime: 'claude-code',
  } as never)
}

describe('a channel reply that failed (#4179)', () => {
  test('because the Agent is signed out tells its owner, once however often it fails', async () => {
    const told: { userIds: string[]; push: unknown }[] = []

    await seed('bot-a')
    for (let post = 0; post < 3; post++)
      await noteReplyFailed('bot-a-channel', 'bot-a', signedOut(), (userIds, push) => {
        told.push({ userIds, push })
      })

    expect(told).toEqual([
      {
        userIds: ['owner'],
        push: expect.objectContaining({
          sessionId: 'bot-a',
          teamId: 'team',
          title: 'Agent signed out',
          body: expect.stringContaining('Scribe could not reply in a channel'),
        }),
      },
    ])
  })

  test('for any other reason does not tell its owner', async () => {
    const told: string[][] = []

    await seed('bot-b')
    await noteReplyFailed('bot-b-channel', 'bot-b', offline(), (userIds) => {
      told.push(userIds)
    })

    expect(told).toEqual([])
  })

  test('keeps why as a code, one record per Bot, and none of the error text (MEP-430)', async () => {
    await seed('bot-c')
    await noteReplyFailed('bot-c-channel', 'bot-c', offline(), () => {})
    await noteReplyFailed(
      'bot-c-channel',
      'bot-c',
      new Error('401 Unauthorized: invalid api key sk-not-a-real-key'),
      () => {},
    )
    const channel = await agentConversations().findOne({ sessionId: 'bot-c-channel' })

    expect(channel?.timelineEvents).toEqual([
      {
        kind: 'agent_reply_failed',
        at: expect.any(Date),
        actorId: 'system',
        agentId: 'bot-c',
        reason: 'auth',
      },
    ])
  })
})

describe('a Bot refused for an allowance no reset gives back', () => {
  const refused = (limit: string) =>
    new OpenAbRpcError(
      `**Internal Error** (code: -32603)\nInternal error: The model provider refused the request: Key limit exceeded (${limit} limit): $1.00 of $1.00`,
      -32603,
    )

  async function failedIn(bot: string, error: Error, gaveUp = false) {
    await seed(bot)
    await agentConversations().updateOne(
      { sessionId: `${bot}-channel` },
      { $set: { kind: 'channel', agentSessionIds: [bot] } },
    )
    await noteReplyFailed(`${bot}-channel`, bot, error, () => {}, gaveUp)
  }
  const hold = (bot: string) => usageHolds([{ userId: 'owner', sessionId: bot }])

  test('reads as out of usage until it replies again', async () => {
    await failedIn('bot-spent', refused('total'))
    expect(await hold('bot-spent')).toEqual([{}])
    await clearSpent('bot-spent')
    expect(await hold('bot-spent')).toEqual([undefined])
  })

  test('reads as out of usage once the queue gives up on a limit that would reset', async () => {
    await failedIn('bot-gave-up', refused('daily'), true)
    expect(await hold('bot-gave-up')).toEqual([{}])
  })

  test('is left to its queue when the limit resets', async () => {
    await failedIn('bot-daily', refused('daily'))
    expect(await hold('bot-daily')).toEqual([undefined])
  })
})

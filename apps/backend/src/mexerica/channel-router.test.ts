// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { postChannelMessage } from '@/lib/agent/channel-chat'
import { agentConversations, agentMessages } from '@/lib/agent/db'
import { clearPendingUserMessages, enqueuePendingUserMessage } from '@/lib/agent/pending-messages'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import type { AgentConversation } from '@/lib/agent/db'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type * as dbActual from '@/lib/db'

const TEAM = 'team'
const BOTS = ['ana', 'ana-maria', 'rui']
let memory = portabilityDb()
let woken: string[] = []
let nameLookupUnavailable = false

useDb({
  db: () => ({
    ...memory,
    collection: (name: string) => ({
      ...memory.collection(name),
      ...(nameLookupUnavailable && name === 'agent_conversations'
        ? {
            find: () => {
              throw new Error('name lookup unavailable')
            },
          }
        : {}),
    }),
  }),
})
useAgentDb({
  appendConversationMessages: async ({ sessionId, userId, messages }) => {
    const stored = await agentMessages().countDocuments({ sessionId, userId })

    for (const [offset, message] of messages.entries())
      await agentMessages().insertOne({
        sessionId,
        userId,
        index: stored + offset,
        messageId: message.id,
        role: message.role,
        parts: message.parts,
        metadata: message.metadata,
      } as never)

    return true
  },
})
useIdentity({
  getTeamMembership: async () => ({ role: 'MEMBER' }),
  getTeamMembers: async () => [{ id: 'owner', name: 'Owner' }] as never,
})
useAgentRunStore({ getActiveAgentRunForSession: async () => null })

const person: MessageMetadata = {
  version: 1,
  sender: { type: 'user', id: 'owner', displayName: 'Owner' },
  source: 'nuphos',
  sentAt: new Date().toISOString(),
}

async function seed(sessionId: string, title: string, extra: Partial<AgentConversation> = {}) {
  await agentConversations().insertOne({
    sessionId,
    userId: `${sessionId}-owner`,
    teamId: TEAM,
    title,
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...extra,
  })
}

let posts = 0

async function say(text: string, metadata: MessageMetadata = person) {
  posts++
  woken = []
  for (const id of BOTS) await clearPendingUserMessages(`${id}-owner`, id)
  const channel = (await agentConversations().findOne({ sessionId: 'channel' }))!

  await postChannelMessage(channel, { id: `m${String(posts)}`, text, metadata })

  return woken.sort((a, b) => a.localeCompare(b))
}

beforeEach(async () => {
  memory = portabilityDb()
  posts = 0
  nameLookupUnavailable = false
  installTurnRunner({
    claimAgentRunOrEnqueue: async (args) => {
      woken.push(args.sessionId)
      await enqueuePendingUserMessage(args.userId, args.sessionId, args.message)

      return { mode: 'queued' }
    },
  })
  await seed('channel', 'Team room', { userId: 'owner', kind: 'channel', agentSessionIds: BOTS })
  await seed('ana', 'Ana')
  await seed('ana-maria', 'Ana Maria')
  await seed('rui', 'Rui')
  await agentMessages().insertOne({
    sessionId: 'channel',
    userId: 'owner',
    index: 0,
    messageId: 'from-rui',
    role: 'user',
    parts: [{ type: 'text', text: 'Done' }],
    metadata: {
      version: 1,
      sender: { type: 'agent', id: 'rui', displayName: 'Rui' },
      source: 'agent.thread',
      sourceSessionId: 'rui',
      sentAt: new Date().toISOString(),
    },
  } as never)
})
afterEach(async () => {
  resetTurnRunner()
  for (const id of BOTS) await clearPendingUserMessages(`${id}-owner`, id)
})

describe('who a person’s channel post wakes', () => {
  test('a post that addresses no Bot wakes every Bot, as before', async () => {
    expect(await say('hello all')).toEqual(BOTS)
    expect(await say('mail me at a@b.com')).toEqual(BOTS)
    expect(await say('mail john@rui.dev')).toEqual(BOTS)
  })

  test('@Name wakes only that Bot, case aside', async () => {
    expect(await say('@rui can you check?')).toEqual(['rui'])
  })

  test('a directed legacy message remains context when its recipient lookup fails', async () => {
    nameLookupUnavailable = true

    expect(await say('@Rui this request is only for you')).toEqual([])
    const stored = await agentMessages().findOne({ sessionId: 'channel', messageId: 'm1' })

    expect(stored?.metadata?.botMentions).toEqual([])
  })

  test('the longest name wins, and a name only part of a word is no mention', async () => {
    expect(await say('@Ana Maria, please')).toEqual(['ana-maria'])
    expect(await say('@Ana and @Rui')).toEqual(['ana', 'rui'])
    expect(await say('@Anabel?')).toEqual(BOTS)
    expect(await say('(@rui)')).toEqual(['rui'])
  })

  test('a reply to a Bot’s post wakes that Bot, and an @Name adds another', async () => {
    const reply = { ...person, replyTo: { id: 'from-rui', authorName: 'Rui', text: 'Done' } }

    expect(await say('thanks, one more thing', reply)).toEqual(['rui'])
    expect(await say('@Ana see this', reply)).toEqual(['ana', 'rui'])
    expect(
      await say('@Ana see this', {
        ...reply,
        botMentions: [{ id: 'ana', mode: 'reference' }],
      }),
    ).toEqual(['rui'])
  })

  test('a post that is not a person’s wakes every Bot, whatever it names', async () => {
    const trigger: MessageMetadata = {
      version: 1,
      sender: { type: 'system', id: 'trigger:t1', displayName: 'Daily report' },
      source: 'agent.resource',
      sentAt: new Date().toISOString(),
    }

    expect(await say('@Rui the report is in', trigger)).toEqual(BOTS)
  })

  test('a reply to a post the channel lacks, or with no id, wakes every Bot', async () => {
    expect(
      await say('hm', { ...person, replyTo: { id: 'gone', authorName: 'X', text: 'y' } }),
    ).toEqual(BOTS)
    expect(await say('hm', { ...person, replyTo: { authorName: 'Rui', text: 'Done' } })).toEqual(
      BOTS,
    )
  })
})

test('an explicit Bot can be called or cited independently of namesakes and without a fallback broadcast', async () => {
  await agentConversations().updateOne({ sessionId: 'rui' }, { $set: { title: 'Ana' } })
  expect(await say('@Ana', { ...person, botMentions: [{ id: 'rui', mode: 'wake' }] })).toEqual([
    'rui',
  ])
  expect(await say('@Ana', { ...person, botMentions: [{ id: 'rui', mode: 'reference' }] })).toEqual(
    [],
  )
  expect(
    await say('@Ana e @Ana', {
      ...person,
      botMentions: [
        { id: 'ana', mode: 'reference' },
        { id: 'rui', mode: 'wake' },
      ],
    }),
  ).toEqual(['rui'])
  expect(await say('@Ana', { ...person, botMentions: [{ id: 'gone', mode: 'wake' }] })).toEqual([])
  await agentConversations().updateOne(
    { sessionId: 'channel' },
    { $set: { agentSessionIds: ['ana'] } },
  )
  expect(await say('@Ana', { ...person, botMentions: [{ id: 'ana', mode: 'reference' }] })).toEqual(
    [],
  )
})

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

import { addressedAgents } from './channel-router'

const TEAM = 'team'
const BOTS = ['ana', 'ana-maria', 'rui']
let memory = portabilityDb()
let woken: string[] = []

const installDb = useDb({ db: () => memory })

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

type Chip = [id: string, name: string, mode?: 'wake' | 'reference']

/** A person's post with Bot chips, each at the next place the text shows its `@Name`. */
function withChips(text: string, chips: Chip[], metadata: MessageMetadata = person) {
  let from = 0
  const botMentions = chips.map(([id, name, mode]) => {
    const start = text.indexOf(`@${name}`, from)

    from = start + name.length + 1

    return { id, displayName: name, start, end: from, mode: mode ?? 'wake' }
  })

  return { ...metadata, botMentions }
}

async function stored(messageId: string) {
  return (await agentMessages().findOne({ sessionId: 'channel', messageId }))?.metadata
}

describe('Bot chips that wake or only cite (MEP-792)', () => {
  test('wakes the Bot a chip wakes, never the one it only cites', async () => {
    const text = '@Ana, review what @Rui said'

    expect(
      await say(
        text,
        withChips(text, [
          ['ana', 'Ana'],
          ['rui', 'Rui', 'reference'],
        ]),
      ),
    ).toEqual(['ana'])
    expect(
      await say(
        text,
        withChips(text, [
          ['ana', 'Ana', 'reference'],
          ['rui', 'Rui'],
        ]),
      ),
    ).toEqual(['rui'])
    expect(
      await say(
        text,
        withChips(text, [
          ['ana', 'Ana'],
          ['rui', 'Rui'],
        ]),
      ),
    ).toEqual(['ana', 'rui'])
  })

  test('a post that only cites wakes nobody, and says so where it is stored', async () => {
    const text = 'As @Rui found, and @Ana agreed.'

    expect(
      await say(
        text,
        withChips(text, [
          ['rui', 'Rui', 'reference'],
          ['ana', 'Ana', 'reference'],
        ]),
      ),
    ).toEqual([])
    expect((await stored(`m${String(posts)}`))?.channelWakeAgentIds).toEqual([])
  })

  test('a citation in a one-Bot channel wakes nobody either', async () => {
    await agentConversations().updateOne(
      { sessionId: 'channel' },
      { $set: { agentSessionIds: ['rui'] } },
    )
    const text = '@Rui already has the numbers.'

    expect(await say(text, withChips(text, [['rui', 'Rui', 'reference']]))).toEqual([])
    expect(await say('thanks', person)).toEqual(['rui'])
  })

  test('a wake anywhere wins over a citation of the same Bot, in either order, once', async () => {
    const text = '@Rui, compare this with what @Rui said yesterday'

    expect(
      await say(
        text,
        withChips(text, [
          ['rui', 'Rui'],
          ['rui', 'Rui', 'reference'],
        ]),
      ),
    ).toEqual(['rui'])
    expect(
      await say(
        text,
        withChips(text, [
          ['rui', 'Rui', 'reference'],
          ['rui', 'Rui'],
        ]),
      ),
    ).toEqual(['rui'])
    expect(
      await say(
        text,
        withChips(text, [
          ['rui', 'Rui', 'reference'],
          ['rui', 'Rui', 'reference'],
        ]),
      ),
    ).toEqual([])
  })

  test('a chip with no mode wakes, as before', async () => {
    const text = '@Rui can you check?'
    const metadata = withChips(text, [['rui', 'Rui']])

    metadata.botMentions = metadata.botMentions.map(({ mode: _mode, ...rest }) => rest as never)

    expect(await say(text, metadata)).toEqual(['rui'])
  })

  test('an @Name typed outside the chips still wakes; a cited name is not found again', async () => {
    const text = '@Ana see what @Rui said'

    expect(await say(text, withChips(text, [['rui', 'Rui', 'reference']]))).toEqual(['ana'])
    const twice = '@Rui, and as @Rui said'
    const second = withChips(twice, [['rui', 'Rui', 'reference']])

    second.botMentions[0] = { ...second.botMentions[0]!, start: 13, end: 17 }
    expect(await say(twice, second)).toEqual(['rui'])
  })

  test('citing the longer name wakes neither it nor the shorter one inside it', async () => {
    const text = 'per @Ana Maria'

    expect(await say(text, withChips(text, [['ana-maria', 'Ana Maria', 'reference']]))).toEqual([])
  })

  test('a reply wakes the replied-to Bot unless the post only cites it', async () => {
    const reply = { ...person, replyTo: { id: 'from-rui', authorName: 'Rui', text: 'Done' } }
    const cites = 'as @Rui said'

    expect(await say(cites, withChips(cites, [['rui', 'Rui', 'reference']], reply))).toEqual([])
    const both = '@Ana check what @Rui said'

    expect(
      await say(
        both,
        withChips(
          both,
          [
            ['ana', 'Ana'],
            ['rui', 'Rui', 'reference'],
          ],
          reply,
        ),
      ),
    ).toEqual(['ana'])
    const other = 'as @Ana said'

    expect(await say(other, withChips(other, [['ana', 'Ana', 'reference']], reply))).toEqual([
      'rui',
    ])
  })

  test('a failed reply lookup preserves explicit and raw wakes without falling back', async () => {
    const channel = (await agentConversations().findOne({ sessionId: 'channel' }))!
    const reply = { ...person, replyTo: { id: 'from-rui', authorName: 'Rui', text: 'Done' } }
    const text = '@Ana Maria, ask @Ana what @Rui said'

    installDb({
      db: () => ({
        ...memory,
        collection: () => ({
          find: memory.collection('agent_conversations').find,
          findOne: () => Promise.reject(new Error('Reply lookup unavailable')),
        }),
      }),
    })
    try {
      expect(
        await addressedAgents(channel, BOTS, {
          text,
          metadata: withChips(
            text,
            [
              ['ana-maria', 'Ana Maria'],
              ['rui', 'Rui', 'reference'],
            ],
            reply,
          ),
        }),
      ).toEqual(['ana', 'ana-maria'])
    } finally {
      installDb()
    }
  })

  test('the decision stored with the post is the one later wakes follow', async () => {
    const text = '@Ana, review what @Rui said'

    await say(
      text,
      withChips(text, [
        ['ana', 'Ana'],
        ['rui', 'Rui', 'reference'],
      ]),
    )
    const metadata = await stored(`m${String(posts)}`)

    expect(metadata?.channelWakeAgentIds).toEqual(['ana'])
    expect(metadata?.botMentions?.map((mention) => mention.mode)).toEqual(['wake', 'reference'])
  })
})

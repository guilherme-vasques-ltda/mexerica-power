import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { createSessionTools } from '@/lib/agent/tools-sessions'
import { closeDb, connectDb } from '@/lib/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

const id = () => new ObjectId().toHexString()
const TEAM = id()
const OWNER = id()
const VIEWER = id()
const SOURCE = id()
const TARGET = id()
const NOW = new Date()
const TEXT =
  'O frete é de R$ 80.\n\n' +
  'Pontos de entrega. '.repeat(250) +
  '\n\nCorrigindo o frete, agora ele está incluído.'
const messages = agentMessages
let permitted = true

useIdentity({
  getTeamMembership: (userId: string, teamId: string) =>
    Promise.resolve(permitted && userId === VIEWER && teamId === TEAM ? { role: 'MEMBER' } : null),
})

const conversation = (sessionId: string, extra: Partial<AgentConversation> = {}) => ({
  sessionId,
  userId: OWNER,
  teamId: TEAM,
  title: 'Histórico do frete',
  firstMessage: '',
  messageCount: 1,
  createdAt: NOW,
  lastActiveAt: NOW,
  generalAccess: 'none' as const,
  participantIds: [VIEWER],
  ...extra,
})

const message = (index: number, text: string, extra: Partial<AgentMessage> = {}) => ({
  sessionId: TARGET,
  userId: OWNER,
  messageId: `m-${index}`,
  index,
  role: 'user' as const,
  createdAt: NOW,
  updatedAt: NOW,
  parts: [{ type: 'text', text }],
  ...extra,
})

const run = (input: Record<string, unknown>, team = TEAM) => {
  const tool = createSessionTools(VIEWER, SOURCE, team).read_conversation!

  return tool.execute!({ session_id: TARGET, ...input }, {} as never) as Promise<{
    error?: string
    transcript?: string
    hits?: {
      message_index: number
      passages: { text: string; omitted_before: boolean; omitted_after: boolean }[]
      passage: { message_id: string; revision: string; query: string }
    }[]
    passages?: { text: string; omitted_before: boolean; omitted_after: boolean }[]
    next_index?: number | null
  }>
}

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'Conversation matches through the Agent transcript tool',
  () => {
    beforeAll(async () => {
      await connectDb()
    })
    afterAll(async () => {
      await agentConversations().deleteMany({ sessionId: { $in: [SOURCE, TARGET] } })
      await messages().deleteMany({ sessionId: TARGET })
      await closeDb()
    })
    beforeEach(async () => {
      permitted = true
      await agentConversations().deleteMany({ sessionId: { $in: [SOURCE, TARGET] } })
      await messages().deleteMany({ sessionId: TARGET })
      await agentConversations().insertMany([
        conversation(SOURCE, { userId: VIEWER, participantIds: [] }),
        conversation(TARGET),
      ])
      await messages().insertOne(message(0, TEXT))
    })

    test('finds a correction past the compact transcript and reopens the same stored version', async () => {
      expect((await run({})).transcript).not.toContain('agora ele está incluído')
      const match = await run({ find: 'frête' })
      const first = match.hits?.[0]

      expect(first?.message_index).toBe(0)
      expect(first?.passages).toEqual([
        {
          text: expect.stringContaining('O frete é de R$ 80.'),
          omitted_before: false,
          omitted_after: true,
        },
        {
          text: expect.stringContaining('Corrigindo o frete, agora ele está incluído.'),
          omitted_before: true,
          omitted_after: false,
        },
      ])
      const opened = await run({ passage: first?.passage })

      expect(opened.passages).toHaveLength(2)
      expect(opened.passages![0]!.text.length).toBeGreaterThan(first!.passages[0]!.text.length)
      expect(opened.passages?.[1]?.text).toContain('agora ele está incluído.')
    })

    test('refuses a saved passage after edits, moderation, removal, revocation or team change', async () => {
      const first = (await run({ find: 'frete' })).hits![0]!.passage

      await messages().updateOne(
        { sessionId: TARGET },
        { $set: { parts: [{ type: 'text', text: 'O frete foi revisado.' }] } },
      )
      expect((await run({ passage: first })).error).toContain('changed')
      const revised = (await run({ find: 'frete' })).hits![0]!.passage

      await messages().updateOne({ sessionId: TARGET }, { $set: { moderationRemovedAt: NOW } })
      expect((await run({ passage: revised })).error).toContain('changed')
      expect((await run({ find: 'frete' })).hits).toEqual([])
      await messages().deleteMany({ sessionId: TARGET })
      expect((await run({ passage: revised })).error).toContain('changed')
      await messages().insertOne(message(0, TEXT))
      const restored = (await run({ find: 'frete' })).hits![0]!.passage

      permitted = false
      expect((await run({ passage: restored })).error).toContain('not readable')
      permitted = true
      expect((await run({ passage: restored }, id())).error).toContain('not readable')
      await agentConversations().updateOne({ sessionId: TARGET }, { $set: { participantIds: [] } })
      expect((await run({ passage: restored })).error).toContain('not readable')
    })

    test('restricted conversations stay out of search and results paginate through stored indexes', async () => {
      await messages().insertMany(
        Array.from({ length: 42 }, (_, index) => message(index + 1, 'Frete.')),
      )
      const first = await run({ find: 'frete', limit: 1 })

      expect(first.hits?.map(({ message_index }) => message_index)).toEqual([0])
      expect(first.next_index).toBe(1)
      const next = await run({ find: 'frete', from_index: first.next_index, limit: 1 })

      expect(next.hits?.map(({ message_index }) => message_index)).toEqual([1])
      const mark = { find: 'frete' }

      for (const change of [
        { metadata: { source: 'agent.berga' } },
        { metadata: { source: 'other' }, skybergaChat: { deviceId: 'computer' } },
        { botTopicOf: SOURCE },
        { archivedAt: NOW },
      ]) {
        await agentConversations().replaceOne({ sessionId: TARGET }, conversation(TARGET, change))
        expect((await run(mark)).error).toContain('not readable')
      }
    })
  },
)

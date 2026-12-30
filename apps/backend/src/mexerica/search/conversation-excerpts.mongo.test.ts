import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { createSessionTools } from '@/lib/agent/tools-sessions'
import { toolModuleFromAiSdkTools } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { closeDb, connectDb } from '@/lib/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { agentRuns, createAgentRun, registerAgentRun } from '@/routes/agent/run-registry'

import { excerptTurnAudience } from './conversation-excerpt-audience'

import type { ConversationAudience } from './conversation-excerpt-audience'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

const id = () => new ObjectId().toHexString()
const TEAM = id()
const OWNER = id()
const VIEWER = id()
const SOURCE = id()
const TARGET = id()
const ROOM = id()
const PRIVATE_ITEM = id()
const NOW = new Date()
const TEXT =
  'O frete é de R$ 80.\n\n' +
  'Pontos de entrega. '.repeat(250) +
  '\n\nCorrigindo o frete, agora ele está incluído.'
const messages = agentMessages
let permitted = true
let audience: () => Promise<ConversationAudience | null> = async () => ({ kind: 'private' })

useIdentity({
  getTeamMembership: (userId: string, teamId: string) =>
    Promise.resolve(permitted && userId === VIEWER && teamId === TEAM ? { role: 'MEMBER' } : null),
  getTeamMembers: async () => [{ id: VIEWER }, { id: OWNER }] as never,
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

const invoke = async (name: string, input: Record<string, unknown>, team = TEAM) => {
  const tools = createSessionTools(VIEWER, SOURCE, team, audience)
  const tool = toolModuleFromAiSdkTools({ [name]: tools[name] }, { publish: async () => {} })
  const handler = tool.handlers({
    teamId: team,
    userId: VIEWER,
    sessionId: SOURCE,
    locale: 'pt-BR',
  })[name]!
  const result = await handler({ label: 'Conferir o frete', session_id: TARGET, ...input })

  expect(result.isError).toBeUndefined()

  return result.structuredContent
}

const list = async (input: Record<string, unknown>) =>
  (await invoke('list_recent_conversations', input)) as {
    conversations: { session_id: string; title: string; checkpoint?: { summary: string } }[]
    next_cursor: string | null
  }

const run = async (input: Record<string, unknown>, team = TEAM) =>
  (await invoke('read_conversation', input, team)) as {
    error?: string
    transcript?: string
    hits?: {
      message_index: number
      created_at: string
      passages: { text: string; omitted_before: boolean; omitted_after: boolean }[]
      passage: { message_id: string; revision: string; query: string }
    }[]
    passages?: { text: string; omitted_before: boolean; omitted_after: boolean }[]
    before?: { message_index: number; passages: { text: string }[] }[]
    after?: { message_index: number; passages: { text: string }[] }[]
    next_index?: number | null
    next_cursor?: string | null
  }

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'Conversation matches through the Agent transcript tool',
  () => {
    beforeAll(async () => {
      await connectDb()
    })
    afterAll(async () => {
      await agentConversations().deleteMany({
        sessionId: { $in: [SOURCE, TARGET, ROOM, PRIVATE_ITEM] },
      })
      await messages().deleteMany({ sessionId: { $in: [SOURCE, TARGET, ROOM] } })
      await closeDb()
    })
    beforeEach(async () => {
      permitted = true
      audience = async () => ({ kind: 'private' })
      await agentConversations().deleteMany({
        sessionId: { $in: [SOURCE, TARGET, ROOM, PRIVATE_ITEM] },
      })
      await messages().deleteMany({ sessionId: { $in: [SOURCE, TARGET, ROOM] } })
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
      let checks = 0

      audience = async () => (++checks === 1 ? { kind: 'private' } : null)
      expect((await run({ passage: restored })).error).toContain('not readable')
      expect(checks).toBe(2)
      audience = async () => ({ kind: 'private' })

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
      const first = await run({ find: 'frete', limit: 1, from_index: 0 })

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

    test('pages by message creation time and opens neighboring conditions without the search term', async () => {
      const date = (time: string) => ({ createdAt: new Date(time) })
      const start = '2026-12-21T03:00:00Z'
      const sameTime = '2026-12-26T15:00:00Z'
      const period = { start: '2026-12-21T00:00:00-03:00', end: '2026-12-28T00:00:00-03:00' }
      const input = { find: 'frete', period, limit: 1 }

      await messages().deleteMany({ sessionId: TARGET })
      await messages().insertMany([
        message(0, 'Frete antigo.', date('2026-12-21T02:59:59Z')),
        message(1, 'Primeiro frete.', date(start)),
        message(2, 'Frete com outra estimativa.', date(sameTime)),
        message(3, 'Frete de acordo com a proposta.', date(sameTime)),
        message(4, 'Reservado e removido.', { moderationRemovedAt: NOW, ...date(sameTime) }),
        message(5, 'Somente no plano anual.', date(sameTime)),
        message(6, 'Frete do período seguinte.', date('2026-12-28T03:00:00Z')),
        message(7, 'Outra fala escondida.', date(sameTime)),
        message(8, 'Frete em recado de assunto.', {
          ...date(sameTime),
          metadata: {
            version: 1,
            source: 'agent.thread',
            sourceSessionId: SOURCE,
            sender: { type: 'agent', id: SOURCE, displayName: 'Assunto' },
            sentAt: sameTime,
            botTopicRelay: { kind: 'result' },
          },
        }),
      ])
      await agentConversations().updateOne(
        { sessionId: TARGET },
        { $set: { lastActiveAt: NOW, moderatedMessageIds: ['m-7'] } },
      )
      const first = await run(input)

      expect(first.hits?.map(({ message_index }) => message_index)).toEqual([3])
      expect(first.hits?.[0]?.created_at).toBe('2026-12-26T15:00:00.000Z')
      expect(first.next_cursor).toBeTruthy()
      const opened = await run({ passage: first.hits?.[0]?.passage })

      expect(opened.before?.map((row) => row.message_index)).toEqual([1, 2])
      expect(opened.after?.map((row) => row.message_index)).toEqual([5, 6])
      expect(opened.after?.[0]?.passages[0]?.text).toBe('Somente no plano anual.')
      expect(JSON.stringify(opened)).not.toContain('escondida')
      expect(JSON.stringify(first)).not.toContain('recado de assunto')
      expect(JSON.stringify(opened)).not.toContain('recado de assunto')
      await messages().insertOne(message(9, 'Frete registrado depois.', date(sameTime)))
      const second = await run({ ...input, cursor: first.next_cursor })
      const third = await run({ ...input, cursor: second.next_cursor })

      expect(second.hits?.map(({ message_index }) => message_index)).toEqual([2])
      expect(third.hits?.map(({ message_index }) => message_index)).toEqual([1])
      expect(third.next_cursor).toBeNull()
      expect(
        (await run({ ...input, period: { start: period.end, end: period.start } })).error,
      ).toContain('valid period')
    })

    test('uses the live group audience for search, opening a passage and compact reads', async () => {
      const passage = (await run({ find: 'frete' })).hits![0]!.passage
      const turnKey = 'group-turn'

      await agentConversations().updateOne(
        { sessionId: SOURCE },
        {
          $set: {
            avatar: 'fixture',
            claudeCodePreviewContext: { activeTurnKey: turnKey, activeTurnOrigin: 'trigger' },
          },
        },
      )
      await agentConversations().insertOne(
        conversation(ROOM, {
          userId: VIEWER,
          kind: 'channel',
          group: true,
          agentSessionIds: [SOURCE],
        }),
      )
      await agentConversations().insertOne(
        conversation(PRIVATE_ITEM, {
          userId: VIEWER,
          title: 'Frete particular',
          firstMessage: 'Bilhete pessoal',
          lastActiveAt: new Date(NOW.getTime() + 10_000),
          checkpoint: {
            status: 'working',
            summary: 'Conferindo informação pessoal.',
            updatedAt: NOW,
          },
        }),
      )
      expect((await list({ search: 'Bilhete pessoal' })).conversations[0]).toMatchObject({
        session_id: PRIVATE_ITEM,
        checkpoint: { summary: 'Conferindo informação pessoal.' },
      })
      await messages().insertOne(
        message(0, 'Frete discutido no grupo.', { sessionId: ROOM, userId: VIEWER }),
      )
      const live = createAgentRun(VIEWER, SOURCE, id(), undefined, { channelIds: [ROOM] })

      registerAgentRun(live)
      audience = () =>
        excerptTurnAudience({
          userId: VIEWER,
          teamId: TEAM,
          sessionId: SOURCE,
          turnKey,
          locale: 'pt-BR',
        })
      try {
        expect((await run({ find: 'frete' })).error).toContain('not readable')
        expect((await run({ passage })).error).toContain('not readable')
        expect((await run({})).error).toContain('not readable')
        expect((await list({ search: 'Bilhete pessoal' })).conversations).toEqual([])
        expect((await list({ search: 'Frete particular' })).conversations).toEqual([])
        expect((await list({})).conversations).toEqual([])
        const group = await run({ find: 'frete', session_id: ROOM })

        expect(group.hits?.[0]?.passages[0]?.text).toBe('Frete discutido no grupo.')
        await agentConversations().updateOne(
          { sessionId: TARGET },
          {
            $set: {
              generalAccess: 'view',
              parentSessionId: PRIVATE_ITEM,
              checkpoint: { status: 'done', summary: 'Calculado com a equipe.', updatedAt: NOW },
            },
          },
        )
        expect((await run({ find: 'frete' })).hits).toHaveLength(1)
        const shared = await list({ search: 'Frete', scope: 'team', limit: 1 })

        expect(shared.conversations).toMatchObject([
          {
            session_id: TARGET,
            checkpoint: { summary: 'Calculado com a equipe.' },
          },
        ])
        expect(shared.next_cursor).toBeNull()
        expect(shared.conversations[0]).not.toHaveProperty('parent_session_id')
        await agentConversations().updateOne(
          { sessionId: ROOM },
          { $push: { participantIds: id() } },
        )
        expect((await run({ find: 'frete' })).error).toContain('not readable')
      } finally {
        agentRuns.delete(live.key)
        await live.releaseOwnership()
      }
    })

    test('keeps compact reads for an isolated topic, delegated task, and a parent’s internal wake', async () => {
      const turnKey = 'direct-turn'
      const flag = config.mexericaSearch.conversationExcerpts
      const happened = (activeTurnOrigin: 'user' | 'trigger') => ({
        activeTurnKey: turnKey,
        activeTurnOrigin,
      })
      const live = createAgentRun(VIEWER, SOURCE, id())

      registerAgentRun(live)
      audience = () =>
        excerptTurnAudience({
          userId: VIEWER,
          teamId: TEAM,
          sessionId: SOURCE,
          turnKey,
          locale: 'pt-BR',
        })
      try {
        config.mexericaSearch.conversationExcerpts = false
        await messages().insertOne(
          message(0, 'Texto da própria conversa.', {
            sessionId: SOURCE,
            userId: VIEWER,
          }),
        )
        for (const fields of [{ botTopicOf: TARGET }, { metadata: { source: 'agent.thread' } }]) {
          await agentConversations().replaceOne(
            { sessionId: SOURCE },
            conversation(SOURCE, {
              userId: VIEWER,
              participantIds: [],
              claudeCodePreviewContext: happened('user'),
              ...fields,
            }),
          )
          expect((await run({ session_id: SOURCE })).transcript).toContain(
            'Texto da própria conversa.',
          )
          expect((await run({})).error).toContain('not readable')
        }
        await agentConversations().replaceOne(
          { sessionId: SOURCE },
          conversation(SOURCE, {
            userId: VIEWER,
            participantIds: [],
            claudeCodePreviewContext: happened('trigger'),
          }),
        )
        await agentConversations().updateOne(
          { sessionId: TARGET },
          {
            $set: { userId: VIEWER, participantIds: [], parentSessionId: SOURCE },
          },
        )
        await messages().updateOne({ sessionId: TARGET }, { $set: { userId: VIEWER } })
        expect((await run({})).error).toContain('not readable')
        await agentConversations().insertOne(
          conversation(PRIVATE_ITEM, { userId: VIEWER, parentSessionId: SOURCE }),
        )
        await agentConversations().updateOne(
          { sessionId: SOURCE },
          {
            $set: {
              'claudeCodePreviewContext.threadReportRead': {
                childSessionId: TARGET,
                streamId: live.streamId,
              },
            },
          },
        )
        expect((await run({})).transcript).toContain('O frete')
        expect((await run({ session_id: PRIVATE_ITEM })).error).toContain('not readable')
        config.mexericaSearch.conversationExcerpts = true
        expect((await run({ find: 'frete' })).error).toContain('not readable')
        await agentConversations().updateOne(
          { sessionId: SOURCE },
          { $set: { 'claudeCodePreviewContext.unsignedText': true } },
        )
        expect((await run({})).error).toContain('not readable')
      } finally {
        config.mexericaSearch.conversationExcerpts = flag
        agentRuns.delete(live.key)
        await live.releaseOwnership()
      }
    })

    test('returns a cursor when a scanned page has no matches', async () => {
      await messages().insertMany(
        Array.from({ length: 40 }, (_, index) => message(index + 1, 'Anotação do projeto.')),
      )
      const first = await run({ find: 'frete' })

      expect(first.hits).toEqual([])
      expect(first.next_cursor).toBeTruthy()
      const second = await run({ find: 'frete', cursor: first.next_cursor })

      expect(second.hits?.[0]?.message_index).toBe(0)
      expect(second.next_cursor).toBeNull()
    })
  },
)

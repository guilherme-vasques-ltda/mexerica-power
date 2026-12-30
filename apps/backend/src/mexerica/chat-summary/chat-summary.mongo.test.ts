import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { syncConversationTranscript } from '@/lib/agent/db'
import { systemSender } from '@/lib/agent/message-metadata'
import { closeDb, connectDb, db } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'
import { createUserSession } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { ENGINE } from '@/mexerica/engine/report'
import {
  answerExcerpt,
  directExcerptQuestionAvailable,
  excerptDeps,
} from '@/mexerica/excerpt-question/service'
import { requireAuth } from '@/middleware/auth'

import { createChatSummaryRoutes } from './routes'
import { chatSummaryDeps, readableSources, summarizeChat } from './service'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { ChatSummaryDeps } from './service'

const hasMongo = Boolean(
  process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri,
)
const [ana, bia] = [new ObjectId(), new ObjectId()]
const [me, other] = [ana.toHexString(), bia.toHexString()]
const teamId = new ObjectId().toHexString()
const signal = new AbortController().signal

describe.skipIf(!hasMongo)('summaries of real conversations in MongoDB', () => {
  const savedDb = config.mongoDb
  const testDb = `nuphos_test_chat_summary_${new ObjectId().toHexString()}`

  beforeAll(async () => {
    await closeDb()
    Object.assign(config, { mongoDb: testDb })
    await connectDb()
    const now = new Date()

    await users().insertMany(
      [ana, bia].map((_id) => ({
        _id,
        email: `${_id.toHexString()}@example.test`,
        name: 'Sample person',
        username: _id.toHexString(),
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })),
    )
  })

  afterAll(async () => {
    if (db().databaseName === testDb) await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  async function conversation(patch: Partial<AgentConversation> = {}, texts = ['Pedido', 'Feito']) {
    const sessionId = crypto.randomUUID()
    const now = new Date()
    const row = {
      sessionId,
      userId: me,
      teamId,
      title: 'Sample',
      agentRuntime: 'claude-code',
      runtimeId: 'runtime',
      generalAccess: 'none',
      createdAt: now,
      updatedAt: now,
      ...patch,
    } as unknown as AgentConversation

    await agentConversations().insertOne(row)
    if (texts.length > 0)
      await agentMessages().insertMany(
        texts.map(
          (text, index) =>
            ({
              sessionId,
              userId: row.userId,
              messageId: `${sessionId}-${String(index)}`,
              index,
              role: index % 2 ? 'assistant' : 'user',
              parts: [{ type: 'text', text }],
              createdAt: now,
              updatedAt: now,
            }) as unknown as AgentMessage,
        ),
      )

    return sessionId
  }

  const member = (_userId: string, team: string) => Promise.resolve(team === teamId)

  function setup(reply: unknown, during: () => Promise<unknown> = async () => {}) {
    const asked: Parameters<ChatSummaryDeps['answer']>[0][] = []
    const runtime = mock((_team: unknown, source: AgentConversation | null) =>
      Promise.resolve({ runtime: source?.agentRuntime, endpoint: {} }),
    )
    const reserve = mock(() => Promise.resolve(true))
    const deps = {
      ...chatSummaryDeps,
      member,
      canReply: (row: { userId: string }, viewer: string) => Promise.resolve(row.userId === viewer),
      runtime,
      mayTry: () => Promise.resolve(true),
      reserve,
      answer: async (question: Parameters<ChatSummaryDeps['answer']>[0]) => {
        asked.push(question)
        await during()

        return JSON.stringify(reply)
      },
    } as unknown as ChatSummaryDeps

    return { deps, asked, runtime, reserve }
  }
  const ask = (deps: ChatSummaryDeps, sessionId: string, userId = me, team = teamId) =>
    summarizeChat({ userId, teamId: team, sessionId }, 'pt-BR', signal, deps)
  const codeOf = async (work: Promise<unknown>) => {
    try {
      await work
    } catch (error) {
      return error instanceof AppError ? error.code : error
    }

    return 'answered'
  }
  const one = { asked: [{ text: 'Fez um pedido.', from: ['m1'] }] }

  test('reads only this conversation, with its own AI and model, and stores nothing', async () => {
    const at = new Date('2026-12-01T10:00:00.000Z')
    const id = await conversation({
      initialSessionConfig: { model: 'chosen' },
    } as Partial<AgentConversation>)
    const topic = await conversation({ botTopicOf: 'bot' }, ['Segredo da outra aba'])

    await agentMessages().updateOne({ messageId: `${id}-0` }, { $set: { updatedAt: at } })
    const { deps, asked } = setup(one)
    const before = await agentMessages().countDocuments()

    expect(await ask(deps, id)).toEqual({
      items: [
        {
          kind: 'asked',
          text: 'Fez um pedido.',
          sources: [{ messageId: `${id}-0`, index: 0, revision: at.toISOString() }],
        },
      ],
      partial: false,
    })
    expect(asked[0]).toMatchObject({
      provider: 'claude-code',
      model: 'chosen',
      scope: { teamId, sessionId: id },
    })
    expect(asked[0]?.text).not.toContain('outra aba')
    await ask(deps, topic)
    expect(asked[1]?.text).toContain('outra aba')
    expect(asked[1]?.text).not.toContain('Pedido')
    expect(await agentMessages().countDocuments()).toBe(before)
  })

  test('what the server itself wrote, such as a call or a Trigger event, is not read', async () => {
    const id = await conversation({}, ['Pedido', 'Fala da reunião'])

    await agentMessages().updateOne(
      { messageId: `${id}-1` },
      { $set: { metadata: { ...systemSender('meeting:bot-1', 'Meeting') } } },
    )
    const { deps, asked } = setup(one)

    await ask(deps, id)
    expect(asked[0]?.text).toContain('Pedido')
    expect(asked[0]?.text).not.toContain('Fala da reunião')
  })

  test('a message taken back while the AI wrote takes its entry with it', async () => {
    const id = await conversation({}, ['Pedido', 'Feito', 'Outro pedido'])
    const { deps } = setup(
      { ...one, happened: [{ text: 'Pediu outra coisa.', from: ['m1', 'm3'] }] },
      () => agentMessages().deleteOne({ messageId: `${id}-2` }),
    )

    expect((await ask(deps, id)).items.map(({ text }) => text)).toEqual(['Fez um pedido.'])
    const alone = setup(one, () => agentMessages().deleteOne({ messageId: `${id}-0` }))

    expect(await codeOf(ask(alone.deps, id))).toBe('chat_summary_failed')
  })

  /** The write that stores a transcript, the only one that gives a message another text. */
  const edit = async (sessionId: string, ...texts: string[]) =>
    await syncConversationTranscript({
      sessionId,
      userId: me,
      teamId,
      title: '',
      firstMessage: '',
      messages: texts.map((text, at) => ({
        id: `${sessionId}-${String(at)}`,
        role: at % 2 ? ('assistant' as const) : ('user' as const),
        parts: [{ type: 'text', text }],
      })),
    } as Parameters<typeof syncConversationTranscript>[0])

  test('an entry goes when a message it came from is edited while the AI writes', async () => {
    const id = await conversation({}, ['Pedido', 'Feito'])
    const { deps } = setup({ ...one, happened: [{ text: 'Disse que fez.', from: ['m2'] }] }, () =>
      edit(id, 'Pedido', 'Ainda não fiz'),
    )

    expect((await ask(deps, id)).items.map(({ text }) => text)).toEqual(['Fez um pedido.'])
  })

  test('a source holds only with the text it had, and never says why it does not', async () => {
    const id = await conversation({}, ['Pedido', 'Feito', 'Obrigado'])
    const { deps } = setup({ asked: [{ text: 'Houve três mensagens.', from: ['m1', 'm2', 'm3'] }] })
    const sources = (await ask(deps, id)).items[0]?.sources ?? []
    const now = () => readableSources({ userId: me, teamId, sessionId: id }, sources, member)

    expect(await now()).toEqual([`${id}-0`, `${id}-1`, `${id}-2`])
    await edit(id, 'Pedido', 'Ainda não fiz', 'Obrigado')
    expect(await now()).toEqual([`${id}-0`, `${id}-2`])
    await agentMessages().deleteOne({ messageId: `${id}-2` })
    expect(await now()).toEqual([`${id}-0`])
    // A reaction gives the message no other text.
    await agentMessages().updateOne({ messageId: `${id}-0` }, { $set: { reactions: [] } })
    expect(await now()).toEqual([`${id}-0`])
  })

  test('the end of a long message left out is said so', async () => {
    const short = await conversation({}, ['a'.repeat(2000)])
    const long = await conversation({}, ['a'.repeat(2001)])

    expect((await ask(setup(one).deps, short)).partial).toBe(false)
    expect((await ask(setup(one).deps, long)).partial).toBe(true)
  })

  test('someone who cannot read it, or stops being able to meanwhile, gets nothing', async () => {
    const id = await conversation()
    const { deps, asked } = setup(one)

    expect(await codeOf(ask(deps, id, other))).toBe('not_found')
    expect(await codeOf(ask(deps, id, me, 'another-team'))).toBe('not_found')
    expect(asked).toHaveLength(0)
    const lost = setup(one, () =>
      agentConversations().updateOne({ sessionId: id }, { $set: { userId: other } }),
    )

    expect(await codeOf(ask(lost.deps, id))).toBe('not_found')
  })

  test('in a group, only a Bot of the person’s own that is a full member of it answers', async () => {
    const mine = await conversation({ avatar: 'a', agentRuntime: ENGINE }, [])
    const theirs = await conversation({ avatar: 'b', userId: other }, [])
    const outside = await conversation({ avatar: 'c' }, [])
    const group = (patch: Partial<AgentConversation>) =>
      conversation({ kind: 'channel', group: true, userId: other, participantIds: [me], ...patch })
    const { deps, asked } = setup(one)

    await ask(deps, await group({ agentSessionIds: [theirs, mine] }))
    expect(asked[0]?.scope?.sessionId).toBe(mine)
    expect(asked[0]?.provider).toBe(ENGINE)
    expect(await codeOf(ask(deps, await group({ agentSessionIds: [theirs] })))).toBe(
      'chat_summary_no_ai',
    )
    const guest = await group({ agentSessionIds: [mine], guestAgentIds: [mine] })

    expect(await codeOf(ask(deps, guest))).toBe('chat_summary_no_ai')
    expect(asked).toHaveLength(1)
    expect(outside).toBeString()
  })

  test('says why there is no summary, and never asks another AI', async () => {
    const { deps, asked, runtime, reserve } = setup(one)

    expect(await codeOf(ask(deps, await conversation({}, [])))).toBe('chat_summary_empty')
    expect(await codeOf(ask(deps, await conversation({ agentRuntime: 'codex' })))).toBe(
      'chat_summary_unsupported',
    )
    const shared = await conversation({ participantIds: [other] })

    expect(await codeOf(ask(deps, shared, other))).toBe('chat_summary_no_ai')
    runtime.mockRejectedValueOnce(new AppError(409, 'runtime_offline', 'offline'))
    expect(await codeOf(ask(deps, shared))).toBe('chat_summary_ai_unavailable')
    reserve.mockResolvedValueOnce(false)
    expect(await codeOf(ask(deps, shared))).toBe('chat_summary_limit')
    expect(asked).toHaveLength(0)
    expect(await codeOf(ask(setup('nonsense').deps, shared))).toBe('chat_summary_failed')
  })

  test('a person asking again and again is stopped before the conversation is read', async () => {
    const id = await conversation()
    const { deps, asked } = setup(one)
    const messages = mock(chatSummaryDeps.messages)
    const real = { ...deps, messages, mayTry: chatSummaryDeps.mayTry }
    const codes = []

    for (let at = 0; at < 13; at += 1) codes.push(await codeOf(ask(real, id)))
    // Two windows at most: the clock may turn a minute in the middle.
    expect(codes).toContain('chat_summary_busy')
    expect(asked.length).toBeLessThanOrEqual(12)
    expect(messages).toHaveBeenCalledTimes(asked.length * 2)
  })

  test('older messages left out are said so', async () => {
    const id = await conversation(
      {},
      Array.from({ length: 160 }, (_, at) => `Texto ${String(at)}`),
    )
    const { deps, asked } = setup(one)
    const summary = await ask(deps, id)

    expect(summary.partial).toBe(true)
    expect(summary.items[0]?.sources[0]).toMatchObject({ messageId: `${id}-10`, index: 10 })
    expect(asked[0]?.text).not.toContain('Texto 9"')
  })

  test('sources are the messages of this conversation the person can read now', async () => {
    const [id, another] = [await conversation(), await conversation()]
    const at = async (messageId: string) => ({
      messageId,
      revision: (await agentMessages().findOne({ messageId }))?.updatedAt.toISOString() ?? '',
    })
    const ids = [await at(`${id}-0`), await at(`${another}-0`), await at('made-up')]

    expect(await readableSources({ userId: me, teamId, sessionId: id }, ids, member)).toEqual([
      `${id}-0`,
    ])
    expect(
      await codeOf(readableSources({ userId: other, teamId, sessionId: id }, ids, member)),
    ).toBe('not_found')
    // The live check also asks for the person's place in the team, which they do not have.
    expect(await codeOf(readableSources({ userId: me, teamId, sessionId: id }, ids))).toBe(
      'not_found',
    )
  })

  test('only a signed-in person asks, with nothing but what is expected', async () => {
    const summarize = mock(() => Promise.resolve({ items: [], partial: false }))
    const sources = mock(() => Promise.resolve(['a']))
    const app = new Hono()

    app.onError(errorHandler)
    app.route('/s', createChatSummaryRoutes(requireAuth, { summarize, sources }))
    const token = await createUserSession(me)
    const post = async (path: string, body: unknown) => {
      const response = await app.request(path, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      return { status: response.status, json: (await response.json()) as unknown }
    }
    const base = { teamId, sessionId: 'chat' }
    const both = ['a', 'b'].map((messageId) => ({ messageId, revision: 'r' }))

    expect((await app.request('/s')).status).toBe(401)
    for (const body of [{}, base, { ...base, locale: 'pt-BR', userId: other }])
      expect((await post('/s', body)).status).toBe(400)
    expect((await post('/s/sources', { ...base, sources: [] })).status).toBe(400)
    expect(summarize).not.toHaveBeenCalled()
    expect(await post('/s', { ...base, locale: 'pt-BR' })).toEqual({
      status: 200,
      json: { version: 1, sessionId: 'chat', items: [], partial: false },
    })
    expect(await post('/s/sources', { ...base, sources: both })).toEqual({
      status: 200,
      json: { version: 1, sessionId: 'chat', messageIds: ['a'] },
    })
    expect(sources).toHaveBeenCalledWith({ userId: me, teamId, sessionId: 'chat' }, both)
  })

  test('the owner can ask about a stored post in the canonical chat until it becomes a group', async () => {
    const _id = new ObjectId()
    const now = new Date()

    await teams().insertOne({
      _id,
      name: 'Excerpt question fixture',
      avatarUrl: '',
      ownerID: ana,
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [{ userId: ana, joinedAt: now, role: 'ADMINISTRATOR' }],
    })
    const team = _id.toHexString()
    const botId = await conversation({ teamId: team, avatar: 'example' }, [])
    const channel = {
      teamId: team,
      kind: 'channel',
      agentSessionIds: [botId],
    } satisfies Partial<AgentConversation>
    const sessionId = await conversation({ ...channel, title: '' }, [
      'Espera de 30 dias.',
      'Removido depois.',
    ])
    // A former group lacking its flag must neither qualify nor make the private chat ambiguous.
    const oldGroupId = await conversation({ ...channel, title: 'Former group' }, [])
    const scope = { userId: me, teamId: team, sessionId }
    const request = {
      messageId: `${sessionId}-0`,
      directBotId: botId,
      excerpt: '30 dias',
      question: 'Quanto tempo?',
      locale: 'pt-BR',
    }
    const runtime: typeof excerptDeps.runtime = (_, bot) => {
      expect(bot?.sessionId).toBe(botId)

      return Promise.resolve({
        runtime: 'claude-code',
        runtimeId: bot?.runtimeId,
        endpoint: { url: 'https://example.invalid', authKey: 'fixture' },
      })
    }
    const deps = { ...excerptDeps, runtime, reserve: () => Promise.resolve(true) }
    const query: typeof excerptDeps.answer = async ({ text, scope: source, ready }) => {
      expect(await ready?.()).toBe(true)
      expect(JSON.parse(text)).toEqual({
        excerpt: '30 dias',
        question: 'Quanto tempo?',
        locale: 'pt-BR',
      })
      expect(source).toEqual({ teamId: team, sessionId: botId })

      return '30 dias.'
    }

    expect(await directExcerptQuestionAvailable(scope, botId)).toBe(true)
    expect(await directExcerptQuestionAvailable({ ...scope, sessionId: oldGroupId }, botId)).toBe(
      false,
    )
    const result = await answerExcerpt(scope, request, signal, { ...deps, answer: query })

    expect(result).toEqual({
      text: '30 dias.',
      revision: expect.any(Number),
    })
    const post = { messageId: request.messageId, revision: result.revision! }

    expect(await directExcerptQuestionAvailable(scope, botId, post)).toBe(true)
    expect(
      await directExcerptQuestionAvailable(scope, botId, { ...post, revision: post.revision - 1 }),
    ).toBe(false)
    expect(
      await directExcerptQuestionAvailable(scope, botId, { ...post, messageId: 'unknown' }),
    ).toBe(false)
    expect(await agentMessages().countDocuments({ sessionId })).toBe(2)
    const removedPost = { ...post, messageId: `${sessionId}-1` }

    expect(await directExcerptQuestionAvailable(scope, botId, removedPost)).toBe(true)
    await agentMessages().updateOne(
      { sessionId, messageId: removedPost.messageId },
      { $set: { moderationRemovedAt: now } },
    )
    expect(await directExcerptQuestionAvailable(scope, botId, removedPost)).toBe(false)
    const duplicate = await conversation({ ...channel, title: '' }, [])

    expect(await directExcerptQuestionAvailable(scope, botId, post)).toBe(false)
    await agentConversations().updateOne({ sessionId: duplicate }, { $set: { archivedAt: now } })
    expect(await directExcerptQuestionAvailable(scope, botId, post)).toBe(true)
    await expect(
      answerExcerpt(scope, request, signal, {
        ...deps,
        answer: async ({ ready }) => {
          expect(await ready?.()).toBe(true)
          await agentConversations().updateOne({ sessionId }, { $set: { group: true } })
          expect(await ready?.()).toBe(false)

          return 'Private answer'
        },
      }),
    ).rejects.toMatchObject({ status: 404 })
    expect(await directExcerptQuestionAvailable(scope, botId)).toBe(false)
    expect(await directExcerptQuestionAvailable(scope, botId, post)).toBe(false)
  })
})

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, mock, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { ENGINE } from '../engine/report'

import { directExcerptBot, matchesDirectExcerptRuntime } from './direct'
import { answerExcerpt } from './service'

import type { directExcerptDeps } from './direct'
import type { excerptDeps } from './service'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'

const scope = { teamId: 'team', userId: 'owner', sessionId: 'main' }
const bot = {
  teamId: scope.teamId,
  userId: scope.userId,
  sessionId: 'agent',
  avatar: 'example',
  agentRuntime: 'claude-code',
  runtimeId: 'computer',
} as AgentConversation
const chat = {
  ...scope,
  kind: 'channel',
  generalAccess: 'none',
  agentSessionIds: [bot.sessionId],
} as AgentConversation
const deps = {
  enabled: () => true,
  canonicalChat: () => Promise.resolve(chat.sessionId),
  bot: () => Promise.resolve(bot),
  externalLinks: () => Promise.resolve(new Set<string>()),
  runtimes: () => Promise.resolve([]),
} satisfies typeof directExcerptDeps

test('the canonical private channel resolves its owner’s placed Agent', async () => {
  const canonicalChat = mock(deps.canonicalChat)
  const readBot = mock(deps.bot)

  expect(
    await directExcerptBot(chat, scope, bot.sessionId, { ...deps, canonicalChat, bot: readBot }),
  ).toBe(bot)
  expect(canonicalChat).toHaveBeenCalledWith(bot.sessionId, scope.userId)
  expect(readBot).toHaveBeenCalledWith(bot.sessionId, scope)
})

test('wrong or absent Bot id, shared chats and the switch are refused before looking up the Agent', async () => {
  const readBot = mock(deps.bot)
  const direct = { ...deps, bot: readBot }

  for (const id of [undefined, 'another-bot'])
    expect(await directExcerptBot(chat, scope, id, direct)).toBeNull()
  const changes: Partial<AgentConversation>[] = [
    { group: true },
    { userId: 'teammate' },
    { teamId: 'another-team' },
    { participantIds: ['guest'] },
    { generalAccess: 'view' },
    { generalAccess: undefined },
    { externalBotDirectLink: 'bridge' },
    { externalBotPrivateRoom: true },
    { agentSessionIds: [bot.sessionId, 'another-bot'] },
  ]

  for (const change of changes)
    expect(await directExcerptBot({ ...chat, ...change }, scope, bot.sessionId, direct)).toBeNull()
  expect(
    await directExcerptBot(chat, scope, bot.sessionId, { ...direct, enabled: () => false }),
  ).toBeNull()
  expect(readBot).not.toHaveBeenCalled()
})

test('ambiguity, guests, archived conversations, external links and other Agents are refused', async () => {
  for (const canonical of [undefined, 'another-chat'])
    expect(
      await directExcerptBot(chat, scope, bot.sessionId, {
        ...deps,
        canonicalChat: () => Promise.resolve(canonical),
      }),
    ).toBeNull()
  for (const change of [
    { archivedAt: new Date() },
    { external: 'slack' as const },
    { guestAgentIds: [bot.sessionId] },
  ])
    expect(await directExcerptBot({ ...chat, ...change }, scope, bot.sessionId, deps)).toBeNull()
  for (const id of [chat.sessionId, bot.sessionId])
    expect(
      await directExcerptBot(chat, scope, bot.sessionId, {
        ...deps,
        externalLinks: () => Promise.resolve(new Set([id])),
      }),
    ).toBeNull()

  const changes: Partial<AgentConversation>[] = [
    { kind: 'channel' },
    { sessionId: 'another-bot' },
    { userId: 'teammate' },
    { teamId: 'another-team' },
    { archivedAt: new Date() },
    { externalBotDirectLink: 'bridge' },
    { external: 'slack' },
    { agentRuntime: 'codex' },
    { runtimeId: undefined },
    { avatar: undefined },
  ]

  for (const change of changes)
    expect(
      await directExcerptBot(chat, scope, bot.sessionId, {
        ...deps,
        bot: () => Promise.resolve({ ...bot, ...change }),
      }),
    ).toBeNull()
})

test('the embedded Agent can answer only with its owner’s connected card profile', async () => {
  const native = { ...bot, agentRuntime: ENGINE } as const
  const profile = (kind: 'card' | 'managed'): LocalRuntimeInstance => ({
    id: bot.runtimeId!,
    provider: ENGINE,
    label: 'Example profile',
    status: 'active',
    kind: 'local',
    createdAt: '2026-01-01T00:00:00Z',
    local: {
      ownerUserId: scope.userId,
      deviceId: 'example',
      deviceLabel: 'Example computer',
      online: true,
      signedIn: true,
      engine: { origin: 'embedded', version: '1.0.0', kind },
    },
  })

  for (const kind of ['card', 'managed'] as const) {
    const found = await directExcerptBot(chat, scope, bot.sessionId, {
      ...deps,
      bot: () => Promise.resolve(native),
      runtimes: () => Promise.resolve([profile(kind)]),
    })

    expect(found).toBe(kind === 'card' ? native : null)
    expect(
      matchesDirectExcerptRuntime(native, {
        runtime: ENGINE,
        runtimeId: native.runtimeId,
        endpoint: { url: 'https://example.invalid', authKey: 'fixture', engineKind: kind },
      }),
    ).toBe(kind === 'card')
  }
})

const request = {
  directBotId: bot.sessionId,
  messageId: 'post',
  excerpt: '30 days',
  question: 'How long?',
  locale: 'en',
}
const signal = new AbortController().signal

function serviceFixture() {
  const state = {
    chat,
    bot: { ...bot, initialSessionConfig: { model: 'my-model' } },
    canReply: true,
  }
  const message = {
    parts: [{ type: 'text', text: 'Wait 30 days. Other context.' }],
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  } as AgentMessage
  const direct: typeof directExcerptDeps = {
    ...deps,
    bot: () => Promise.resolve(structuredClone(state.bot)),
  }
  const runtime = mock((): ReturnType<typeof excerptDeps.runtime> =>
    Promise.resolve({
      endpoint: { url: 'https://example.invalid', authKey: 'fixture' },
      runtime: 'claude-code',
      runtimeId: bot.runtimeId,
    }),
  )
  const reserve = mock(() => Promise.resolve(true))
  const lookup = mock((_chat: AgentConversation, _id: string) =>
    Promise.resolve({ ...message, _id: new ObjectId() }),
  )
  const service: typeof excerptDeps = {
    read: () => Promise.resolve(state.chat),
    message: lookup,
    reserve,
    agent: () => Promise.reject(new Error('Only the exact private Agent may answer')),
    directBot: (row, requestScope, botId) => directExcerptBot(row, requestScope, botId, direct),
    canReply: () => Promise.resolve(state.canReply),
    runtime,
    answer: () => Promise.resolve('Wait 30 days.'),
  }

  return { state, message, service, runtime, reserve, lookup }
}

test('the selected channel post reaches only the configured Agent, in the isolated request', async () => {
  const { service, lookup, runtime, state, message } = serviceFixture()
  const answer = mock(async (question: Parameters<typeof excerptDeps.answer>[0]) => {
    expect(await question.ready?.()).toBe(true)
    expect(JSON.parse(question.text)).toEqual({
      locale: 'en',
      excerpt: '30 days',
      question: 'How long?',
    })

    return 'Wait 30 days.'
  })

  expect(await answerExcerpt(scope, request, signal, { ...service, answer })).toEqual({
    text: 'Wait 30 days.',
    revision: message.updatedAt.getTime(),
  })
  expect(lookup).toHaveBeenCalledWith(chat, request.messageId)
  expect(runtime).toHaveBeenCalledWith(scope.teamId, state.bot, {
    userId: scope.userId,
    purpose: 'transport',
  })
  expect(answer).toHaveBeenCalledWith(
    expect.objectContaining({
      provider: 'claude-code',
      scope: { teamId: scope.teamId, sessionId: bot.sessionId },
      model: 'my-model',
    }),
  )
})

test('no read-only or mismatched channel request consumes the query allowance', async () => {
  const { service, state, reserve, runtime } = serviceFixture()

  for (const id of [undefined, 'another-bot'])
    await expect(
      answerExcerpt(scope, { ...request, directBotId: id }, signal, service),
    ).rejects.toMatchObject({ status: 404 })
  state.canReply = false
  await expect(answerExcerpt(scope, request, signal, service)).rejects.toMatchObject({
    status: 404,
  })
  expect(reserve).not.toHaveBeenCalled()
  expect(runtime).not.toHaveBeenCalled()
})

test('a different resolved runtime cannot receive the request', async () => {
  const { service } = serviceFixture()
  const answer = mock(service.answer)

  await expect(
    answerExcerpt(scope, request, signal, {
      ...service,
      answer,
      runtime: () =>
        Promise.resolve({
          endpoint: { url: 'https://example.invalid', authKey: 'fixture' },
          runtime: 'claude-code',
          runtimeId: 'another-computer',
        }),
    }),
  ).rejects.toMatchObject({ status: 404 })
  expect(answer).not.toHaveBeenCalled()
})

test('a channel refuses a follow-up even with the current post revision', async () => {
  const { service, reserve, message } = serviceFixture()
  const answer = mock(service.answer)
  const previous = {
    question: request.question,
    answer: 'Wait 30 days.',
    revision: message.updatedAt.getTime(),
  }

  await expect(
    answerExcerpt(scope, { ...request, previous }, signal, { ...service, answer }),
  ).rejects.toMatchObject({ status: 404 })
  expect(reserve).not.toHaveBeenCalled()
  expect(answer).not.toHaveBeenCalled()
})

test('changing the channel, Agent, model or post stops the prompt and withholds its result', async () => {
  for (const revoke of [
    ({ state }: ReturnType<typeof serviceFixture>) => {
      state.chat = { ...chat, group: true }
    },
    ({ state }: ReturnType<typeof serviceFixture>) => {
      state.bot.archivedAt = new Date()
    },
    ({ state }: ReturnType<typeof serviceFixture>) => {
      state.bot.runtimeId = 'another-computer'
    },
    ({ state }: ReturnType<typeof serviceFixture>) => {
      state.bot.initialSessionConfig.model = 'another-model'
    },
    ({ message }: ReturnType<typeof serviceFixture>) => {
      message.updatedAt = new Date('2026-01-02T00:00:00Z')
    },
  ]) {
    const fixture = serviceFixture()
    const answer: typeof excerptDeps.answer = async ({ ready }) => {
      expect(await ready?.()).toBe(true)
      revoke(fixture)
      expect(await ready?.()).toBe(false)

      return 'Cannot show this'
    }

    await expect(
      answerExcerpt(scope, request, signal, { ...fixture.service, answer }),
    ).rejects.toMatchObject({ status: 404 })
  }
})

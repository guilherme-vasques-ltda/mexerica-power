import { expect, mock, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

import { nextPromptDetail, nextPromptText } from './policy'
import { createNextPromptRoutes } from './routes'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { AuthVariables } from '@/middleware/auth'

function task(overrides: Partial<AgentConversation> = {}): AgentConversation {
  return {
    userId: 'owner',
    sessionId: 'fixture',
    teamId: 'team',
    agentRuntime: 'claude-code',
    title: 'Task',
    firstMessage: 'Hello',
    messageCount: 2,
    createdAt: new Date(0),
    lastActiveAt: new Date(0),
    generalAccess: 'none',
    participantIds: ['guest'],
    claudeCodePreviewContext: { promptSuggestion: 'Review the answer' },
    ...overrides,
  }
}

function route(
  userId: string,
  conversation: AgentConversation | null,
  { team = true, matched = true } = {},
) {
  const app = new Hono<{ Variables: AuthVariables }>()
  const write = mock(
    async (_sessionId: string, _teamId: string, _userId: string, _enabled: boolean) => matched,
  )

  app.use('*', async (c, next) => {
    c.set('userId', userId)
    await next()
  })
  app.onError((error, c) =>
    error instanceof AppError ? c.json({ code: error.code }, error.status) : c.json({}, 500),
  )
  app.route(
    '/',
    createNextPromptRoutes({
      resolveTeam: async () => (team ? 'team' : undefined),
      read: async () => conversation,
      write,
    }),
  )

  return {
    put: (body: string) =>
      app.request('/conversations/fixture/next-prompt', { method: 'PUT', body }),
    write,
  }
}

test('two people see the same suggestion only while eligible; only the owner may stop generating it', async () => {
  const suggestionId = '2b92c578-1176-47de-b1ed-d9bb098dc2ef'
  const conversation = task({
    claudeCodePreviewContext: {
      promptSuggestion: 'Review the answer',
      promptSuggestionId: suggestionId,
    },
  })
  const owner = nextPromptDetail(conversation, 'owner', true, false)
  const guest = nextPromptDetail(conversation, 'guest', true, false)

  const expected = {
    version: 1,
    generationEnabled: true,
    shared: true,
    suggestionId,
  } as const

  expect(owner.nextPrompt).toEqual({ ...expected, canManageGeneration: true })
  expect(guest.nextPrompt).toEqual({ ...expected, canManageGeneration: false })
  expect(guest.promptSuggestion).toBe(owner.promptSuggestion)
  const readOnly = nextPromptDetail(conversation, 'guest', false, false)

  expect(readOnly.promptSuggestion).toBeNull()
  expect(readOnly.nextPrompt?.suggestionId).toBeNull()
  expect(nextPromptDetail(conversation, 'owner', true, true).promptSuggestion).toBeNull()

  const denied = route('guest', conversation)

  expect((await denied.put('{"generationEnabled":false}')).status).toBe(403)
  expect(denied.write).not.toHaveBeenCalled()
  const allowed = route('owner', conversation)
  const reply = await allowed.put('{"generationEnabled":false}')

  expect(await reply.json()).toEqual({ version: 1, generationEnabled: false })
  expect(allowed.write.mock.calls).toEqual([['fixture', 'team', 'owner', false]])
  conversation.mexericaNextPromptDisabled = true
  expect(nextPromptDetail(conversation, 'owner', true, false).promptSuggestion).toBeNull()
  expect(nextPromptDetail(conversation, 'guest', true, false).promptSuggestion).toBeNull()
})

test('unsupported, inaccessible, mismatched and malformed mutations never silently apply', async () => {
  for (const unsupported of [
    task({ avatar: 'bot' }),
    task({ agentRuntime: 'codex' }),
    task({ kind: 'channel' }),
    task({ agentRuntime: undefined }),
    task({ archivedAt: new Date() }),
  ]) {
    expect(nextPromptDetail(unsupported, 'owner', true, false)).toEqual({ promptSuggestion: null })
    const api = route('owner', unsupported)

    expect((await api.put('{"generationEnabled":false}')).status).toBe(409)
    expect(api.write).not.toHaveBeenCalled()
  }
  const allowed = route('owner', task())

  for (const body of [
    '[]',
    '{',
    '{"generationEnabled":"false"}',
    '{"generationEnabled":false,"teamId":"another"}',
  ])
    expect((await allowed.put(body)).status).toBe(400)
  expect(allowed.write).not.toHaveBeenCalled()
  expect((await route('owner', null).put('{"generationEnabled":false}')).status).toBe(404)
  expect(
    (await route('owner', task(), { team: false }).put('{"generationEnabled":false}')).status,
  ).toBe(403)
  expect(
    (await route('owner', task(), { matched: false }).put('{"generationEnabled":false}')).status,
  ).toBe(409)
})

test('the detail still carries the old promptSuggestion field and applies the UTF-16 bound', () => {
  const oldClient = (detail: { promptSuggestion: string | null }) => detail.promptSuggestion
  const legacy = task({ activitySeq: 3 })
  const owner = nextPromptDetail(legacy, 'owner', true, false)
  const guest = nextPromptDetail(legacy, 'guest', true, false)

  expect(oldClient(owner)).toBe('Review the answer')
  expect(oldClient(guest)).toBe('Review the answer')
  expect(owner.nextPrompt?.suggestionId).toBeNull()
  expect(guest.nextPrompt?.suggestionId).toBeNull()
  expect(nextPromptText('😀'.repeat(1000))).toHaveLength(2000)
  expect(nextPromptText('😀'.repeat(1001))).toBeNull()
  expect(nextPromptText(' \t\n ')).toBeNull()
  expect(nextPromptText('  Check tests\n')).toBe('Check tests')
})

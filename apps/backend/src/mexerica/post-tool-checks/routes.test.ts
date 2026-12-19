import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { POST_TOOL_RULE_IDS } from './catalog'
import { DEFAULT_POST_TOOL_CONFIG, defaultPostToolConfig } from './policy'
import { createPostToolCheckRoutes } from './routes'

import type { PostToolConfig } from './policy'
import type { PostToolCheckDoc, PostToolCheckScope } from './store'

type TestAuth = {
  userId: string
  teamId: string
  sessionId?: string
  agentRun?: unknown
  cliToken?: unknown
  previewConversationOwnerUserId?: string
}

type TestSession = {
  sessionId: string
  teamId: string
  userId: string
  external?: { kind: string }
  archivedAt?: Date
}

function scopeKey(scope: PostToolCheckScope): string {
  return `${scope.teamId}:${scope.userId}:${scope.sessionId}`
}

async function jsonBody<T>(res: Response): Promise<T> {
  return (await res.json()) as T
}

function harness(authOverrides: Partial<TestAuth> = {}) {
  const app = new Hono<{ Variables: TestAuth }>()
  const sessions = new Map<string, TestSession>([
    ['sess-1', { sessionId: 'sess-1', teamId: 'team-1', userId: 'owner' }],
    [
      'sess-archived',
      {
        sessionId: 'sess-archived',
        teamId: 'team-1',
        userId: 'owner',
        archivedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ],
    [
      'sess-external',
      {
        sessionId: 'sess-external',
        teamId: 'team-1',
        userId: 'owner',
        external: { kind: 'grok' },
      },
    ],
  ])
  const configs = new Map<string, PostToolCheckDoc>()
  let writeCount = 0

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    const base: TestAuth = {
      userId: c.req.header('viewer') ?? 'owner',
      teamId: 'team-1',
      sessionId: 'human-session',
      ...authOverrides,
    }

    c.set('userId', base.userId)
    c.set('teamId', base.teamId)
    if (base.sessionId !== undefined) c.set('sessionId', base.sessionId)
    if (base.agentRun !== undefined) c.set('agentRun', base.agentRun)
    if (base.cliToken !== undefined) c.set('cliToken', base.cliToken)
    if (base.previewConversationOwnerUserId !== undefined) {
      c.set('previewConversationOwnerUserId', base.previewConversationOwnerUserId)
    }
    await next()
  })

  app.route(
    '/',
    createPostToolCheckRoutes({
      readConversation: (sessionId, userId, teamId) => {
        if (userId === 'outsider') return Promise.resolve(null)
        const found = sessions.get(sessionId)

        if (found?.teamId !== teamId) return Promise.resolve(null)

        return Promise.resolve({
          sessionId: found.sessionId,
          teamId: found.teamId,
          userId: found.userId,
          external: found.external as never,
          archivedAt: found.archivedAt,
        })
      },
      readConfig: (scope) =>
        Promise.resolve(configs.get(scopeKey(scope))?.config ?? defaultPostToolConfig()),
      writeConfig: (scope, config) => {
        writeCount += 1
        const doc: PostToolCheckDoc = {
          ...scope,
          config,
          updatedAt: new Date('2026-12-19T00:00:00Z'),
        }

        configs.set(scopeKey(scope), doc)

        return Promise.resolve(doc)
      },
      deleteConfig: (scope) => Promise.resolve(configs.delete(scopeKey(scope))),
    }),
  )

  return {
    getWriteCount: () => writeCount,
    catalog: (viewer = 'owner') => app.request('/catalog', { headers: { viewer } }),
    get: (sessionId = 'sess-1', viewer = 'owner') =>
      app.request(`/${sessionId}`, { headers: { viewer } }),
    put: (body: unknown, sessionId = 'sess-1', viewer = 'owner') =>
      app.request(`/${sessionId}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', viewer },
        body: JSON.stringify(body),
      }),
    del: (sessionId = 'sess-1', viewer = 'owner') =>
      app.request(`/${sessionId}`, { method: 'DELETE', headers: { viewer } }),
    evaluate: (body: unknown, sessionId = 'sess-1', viewer = 'owner') =>
      app.request(`/${sessionId}/evaluate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', viewer },
        body: JSON.stringify(body),
      }),
  }
}

test('interactive session fence blocks non-app callers with 403 and sets private no-store', async () => {
  for (const auth of [
    { sessionId: undefined },
    { agentRun: true },
    { cliToken: { id: 'cli-1', kind: 'personal', name: 'cli' } },
    { previewConversationOwnerUserId: 'owner' },
  ]) {
    const api = harness(auth)
    const catRes = await api.catalog()

    expect(catRes.status).toBe(403)
    expect(catRes.headers.get('cache-control')).toBe('private, no-store')
    expect((await api.get()).status).toBe(403)
    expect((await api.put(DEFAULT_POST_TOOL_CONFIG)).status).toBe(403)
    expect((await api.del()).status).toBe(403)
    expect((await api.evaluate({ toolName: 'write_file', ok: true })).status).toBe(403)
  }
})

test('catalog returns all 5 declarative rules and opt-in defaults', async () => {
  const api = harness()
  const res = await api.catalog()

  expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  const body = await jsonBody<{
    version: number
    rules: { id: string }[]
    defaults: PostToolConfig
  }>(res)

  expect(body.version).toBe(1)
  expect(body.rules.map((r) => r.id)).toEqual([...POST_TOOL_RULE_IDS])
  expect(body.defaults).toEqual(DEFAULT_POST_TOOL_CONFIG)
})

test('unreadable, cross-team, archived, or external sessions return 404', async () => {
  const api = harness()

  expect((await api.get('sess-1', 'outsider')).status).toBe(404)
  expect((await api.get('missing-session')).status).toBe(404)
  expect((await api.get('sess-archived')).status).toBe(404)
  expect((await api.get('sess-external')).status).toBe(404)
  expect((await api.put(DEFAULT_POST_TOOL_CONFIG, 'sess-1', 'outsider')).status).toBe(404)
  expect((await api.del('sess-1', 'outsider')).status).toBe(404)
  expect((await api.evaluate({ toolName: 'write_file', ok: true }, 'sess-archived')).status).toBe(
    404,
  )

  const otherTeam = harness({ teamId: 'team-2' })

  expect((await otherTeam.get('sess-1')).status).toBe(404)
})

test('non-owner shared reader gets 404 on PUT and DELETE while owner manages config and dry-run evaluate reads it', async () => {
  const api = harness()

  const initialRes = await api.get()

  expect(initialRes.status).toBe(200)
  expect(await initialRes.json()).toEqual({
    version: 1,
    sessionId: 'sess-1',
    config: DEFAULT_POST_TOOL_CONFIG,
  })

  const dryRunOff = await api.evaluate({
    toolName: 'write_file',
    path: 'data.json',
    content: '{bad',
    ok: true,
  })

  expect(dryRunOff.status).toBe(200)
  expect((await jsonBody<{ hints: unknown[] }>(dryRunOff)).hints).toEqual([])
  expect(api.getWriteCount()).toBe(0)

  const badRuleRes = await api.put({
    enabledRules: ['custom_shell_hook'],
    repeatThreshold: 2,
    maxHintsPerTurn: 3,
  })

  expect(badRuleRes.status).toBe(400)

  const nextConfig: PostToolConfig = {
    enabledRules: ['file_syntax_json', 'placeholder_leak'],
    repeatThreshold: 3,
    maxHintsPerTurn: 2,
  }

  expect((await api.put(nextConfig, 'sess-1', 'collaborator')).status).toBe(404)
  expect((await api.del('sess-1', 'collaborator')).status).toBe(404)
  expect(api.getWriteCount()).toBe(0)

  const putRes = await api.put(nextConfig)

  expect(putRes.status).toBe(200)
  expect((await jsonBody<{ config: PostToolConfig }>(putRes)).config).toEqual(nextConfig)
  expect(api.getWriteCount()).toBe(1)

  const dryRunOn = await api.evaluate(
    {
      toolName: 'write_file',
      path: 'data.json',
      content: '{bad',
      ok: true,
    },
    'sess-1',
    'collaborator',
  )

  expect(dryRunOn.status).toBe(200)
  const evaluated = await jsonBody<{ hints: { ruleId: string }[] }>(dryRunOn)

  expect(evaluated.hints).toHaveLength(1)
  expect(evaluated.hints[0]?.ruleId).toBe('file_syntax_json')
  expect(api.getWriteCount()).toBe(1)

  const delRes = await api.del()

  expect(delRes.status).toBe(200)
  expect(await jsonBody<{ deleted: boolean; config: PostToolConfig }>(delRes)).toMatchObject({
    deleted: true,
    config: DEFAULT_POST_TOOL_CONFIG,
  })
})

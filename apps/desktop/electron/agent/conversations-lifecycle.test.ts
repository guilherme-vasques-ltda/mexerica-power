// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { before, beforeEach, mock, test } from 'node:test'

import type {
  getConversationLifecycle as GetFn,
  setConversationLifecycle as SetFn,
} from './conversation-lifecycle.ts'
import type { listConversations as ListFn } from './conversations-list.ts'

type Call = { method: string; path: string; body: unknown }

const calls: Call[] = []
let setConversationLifecycle: typeof SetFn
let getConversationLifecycle: typeof GetFn
let listConversations: typeof ListFn

before(async () => {
  mock.module('./http.ts', {
    namedExports: {
      AtlasHttpError: class AtlasHttpError extends Error {
        status = 500
        code?: string
        details?: unknown
      },
      callJson: async (method: string, path: string, body: unknown) => {
        calls.push({ method, path, body })

        return {}
      },
      teamQuery: (teamId?: string) => (teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''),
    },
  })
  ;({ setConversationLifecycle, getConversationLifecycle } =
    await import('./conversation-lifecycle.ts'))
  ;({ listConversations } = await import('./conversations-list.ts'))
})

beforeEach(() => {
  calls.length = 0
})

test('setting the lifecycle PUTs the contract body to the conversation lifecycle route', async () => {
  await setConversationLifecycle('chat/1', { state: 'settled' }, 'team-a')
  await setConversationLifecycle('chat-2', {
    state: 'snoozed',
    until: '2026-12-21T12:00:00.000Z',
  })
  await setConversationLifecycle('chat-3', { state: 'active' })

  assert.deepEqual(calls, [
    {
      method: 'PUT',
      path: '/agent/conversations/chat%2F1/lifecycle?teamId=team-a',
      body: { state: 'settled' },
    },
    {
      method: 'PUT',
      path: '/agent/conversations/chat-2/lifecycle',
      body: { state: 'snoozed', until: '2026-12-21T12:00:00.000Z' },
    },
    { method: 'PUT', path: '/agent/conversations/chat-3/lifecycle', body: { state: 'active' } },
  ])
})

test('reading the lifecycle GETs the same route with the team', async () => {
  await getConversationLifecycle('chat-1', 'team-a')
  await getConversationLifecycle('chat-2')

  assert.deepEqual(calls, [
    { method: 'GET', path: '/agent/conversations/chat-1/lifecycle?teamId=team-a', body: undefined },
    { method: 'GET', path: '/agent/conversations/chat-2/lifecycle', body: undefined },
  ])
})

test('the conversation list sends lifecycle only when asked, beside archived and sort', async () => {
  await listConversations('team-a', { archived: 'exclude', sort: 'activity' })
  await listConversations('team-a', {
    archived: 'exclude',
    lifecycle: 'snoozed',
    sort: 'activity',
    cursor: 'next',
  })

  assert.equal(calls.length, 2)
  const plain = new URL(calls[0]!.path, 'https://example.test')
  const filtered = new URL(calls[1]!.path, 'https://example.test')

  assert.equal(calls[0]!.method, 'GET')
  assert.equal(plain.pathname, '/agent/conversations')
  assert.equal(plain.searchParams.get('teamId'), 'team-a')
  assert.equal(plain.searchParams.has('lifecycle'), false)
  assert.equal(filtered.searchParams.get('lifecycle'), 'snoozed')
  assert.equal(filtered.searchParams.get('archived'), 'exclude')
  assert.equal(filtered.searchParams.get('sort'), 'activity')
  assert.equal(filtered.searchParams.get('cursor'), 'next')
})

test('automatic completion only changes an opted-in list or status read', async () => {
  await listConversations('team-a', { lifecycle: 'active' })
  await listConversations('team-a', { lifecycle: 'active', taskCompletion: true })
  await listConversations('team-a', { taskCompletion: true })
  await getConversationLifecycle('task/1', 'team a', true)
  await getConversationLifecycle('task/1', undefined, true)

  assert.deepEqual(
    calls.map(({ path }) => path),
    [
      '/agent/conversations?teamId=team-a&lifecycle=active',
      '/agent/conversations?teamId=team-a&lifecycle=active&taskCompletion=true',
      '/agent/conversations?teamId=team-a',
      '/agent/conversations/task%2F1/lifecycle?teamId=team%20a&taskCompletion=true',
      '/agent/conversations/task%2F1/lifecycle?taskCompletion=true',
    ],
  )
})

test('a list asks where the lifecycle filter puts its rows only when told to', async () => {
  await listConversations('team-a', { listedLifecycle: true })
  await listConversations('team-a', { listedLifecycle: false })

  assert.deepEqual(
    calls.map(({ path }) => path),
    [
      '/agent/conversations?teamId=team-a&listedLifecycle=true',
      '/agent/conversations?teamId=team-a',
    ],
  )
})

test('only opted-in archive reads request storage', async () => {
  await listConversations('team-a', { scope: 'mine', sort: 'archived', archivedStorage: true })
  await listConversations('team-a', { scope: 'mine', sort: 'archived' })
  await listConversations('team-a', { sort: 'activity', archivedStorage: true })

  assert.deepEqual(
    calls.map(({ path }) =>
      new URL(path, 'https://fixture.invalid').searchParams.get('archivedStorage'),
    ),
    ['true', null, null],
  )
})

test('focus is an optional hint on an existing team listing', async () => {
  await listConversations('team-a', { desktopFocused: true })
  await listConversations('team-a', { desktopFocused: false })
  await listConversations('team-a', { desktopFocused: true, focusOnly: true })
  assert.deepEqual(
    calls.map((call) => call.path),
    [
      '/agent/conversations?teamId=team-a&desktopFocused=true',
      '/agent/conversations?teamId=team-a',
      '/agent/conversations?teamId=team-a&desktopFocused=true&focusOnly=true',
    ],
  )
})

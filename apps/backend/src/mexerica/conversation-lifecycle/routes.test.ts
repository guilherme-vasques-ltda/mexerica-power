import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import { agent } from '@/routes/agent/router'

import { fakeCollection, fakeDb } from './test-support'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const caller = 'bbbbbbbbbbbbbbbbbbbbbbbb'

let owner = caller
let kind: string | undefined
let participantIds = [caller]
let readable = true
let conversations: ReturnType<typeof fakeCollection>
let loops: ReturnType<typeof fakeCollection>
let triggers: ReturnType<typeof fakeCollection>
let current = fakeDb()

useIdentity({
  authenticateToken: async () =>
    ({
      user: { id: caller, name: 'Caller', email: 'caller@example.com', avatarURL: '' },
      getTeamMembership: async () => ({ role: 'MEMBER' }),
    }) as never,
  getTeamMembership: async (userId: string, team: string) =>
    team === teamId ? { role: 'MEMBER' } : null,
})

useAgentDb({
  getReadableConversation: async (sessionId, _userId, team) =>
    readable && team === teamId && sessionId === 's1'
      ? ({
          sessionId,
          userId: owner,
          teamId,
          participantIds,
          ...(kind ? { kind } : {}),
          ...conversationFields(),
        } as never)
      : null,
})

useDb({ db: () => current.db() })

function conversationFields() {
  return conversations?.docs[0] ?? {}
}

beforeEach(() => {
  owner = caller
  kind = undefined
  participantIds = [caller]
  readable = true
  conversations = fakeCollection([
    {
      sessionId: 's1',
      rank: 1,
      get userId() {
        return owner
      },
      get participantIds() {
        return participantIds
      },
      get kind() {
        return kind
      },
    },
  ])
  loops = fakeCollection([
    { sessionId: 's1', status: 'active' },
    { sessionId: 's1', status: 'paused' },
    { sessionId: 'other', status: 'active' },
  ])
  triggers = fakeCollection([
    { targetSessionId: 's1', enabled: true, triggerType: 'cron' },
    { targetSessionId: 's1', enabled: false, triggerType: 'webhook' },
    { targetSessionId: 'other', enabled: true, triggerType: 'cron' },
  ])
  current = fakeDb({
    agent_conversations: conversations,
    mexerica_loops: loops,
    agent_triggers: triggers,
  })
})

const app = new Hono().route('/agent', agent)

app.onError((error, c) =>
  c.json({ error: error.message }, (error as { status?: 400 | 404 }).status ?? 500),
)

const headers = { authorization: 'Bearer test-token', 'content-type': 'application/json' }
const get = (sessionId = 's1') =>
  app.request(`/agent/conversations/${sessionId}/lifecycle?teamId=${teamId}`, { headers })
const put = (body: unknown, sessionId = 's1') =>
  app.request(`/agent/conversations/${sessionId}/lifecycle?teamId=${teamId}`, {
    method: 'PUT',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

test('GET returns the viewer lifecycle and the active automations that keep running', async () => {
  const response = await get()

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    lifecycle: { settledAt: null, snoozedUntil: null, wokeReason: null },
    activeAutomations: { loops: 1, triggers: 1 },
  })
})

test('PUT settles, snoozes and reactivates, answering the new lifecycle', async () => {
  const settled = await put({ state: 'settled' })

  expect(settled.status).toBe(200)
  expect(await settled.json()).toEqual({
    lifecycle: { settledAt: expect.any(String), snoozedUntil: null, wokeReason: null },
  })

  const until = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
  const snoozed = await put({ state: 'snoozed', until })

  expect(snoozed.status).toBe(200)
  expect(await snoozed.json()).toEqual({
    lifecycle: { settledAt: null, snoozedUntil: until, wokeReason: null },
  })

  const active = await put({ state: 'active' })

  expect(active.status).toBe(200)
  expect(await active.json()).toEqual({
    lifecycle: { settledAt: null, snoozedUntil: null, wokeReason: null },
  })
})

test('invalid bodies and dates answer 400 and change nothing', async () => {
  for (const body of [
    '{not json',
    {},
    { state: 'archived' },
    { state: 'snoozed' },
    { state: 'snoozed', until: new Date(Date.now() - 1_000).toISOString() },
    { state: 'snoozed', until: new Date(Date.now() + 366 * 24 * 60 * 60 * 1000).toISOString() },
  ]) {
    expect((await put(body)).status).toBe(400)
  }
  expect(conversations.docs[0]?.memberSettledAt).toBeUndefined()
})

test('a viewer who cannot archive a group chat or a shared Task gets the same 404', async () => {
  owner = 'someone-else'
  kind = 'channel'
  expect((await put({ state: 'settled' })).status).toBe(404)

  kind = undefined
  participantIds = []
  expect((await put({ state: 'settled' })).status).toBe(404)
  expect((await get()).status).toBe(404)

  participantIds = [caller]
  expect((await put({ state: 'settled' })).status).toBe(200)
})

test('a missing conversation answers 404', async () => {
  readable = false

  expect((await put({ state: 'settled' })).status).toBe(404)
  expect((await get()).status).toBe(404)
})

test('a private open question yields a generic warning only for its owner', async () => {
  Object.assign(conversations.docs[0]!, {
    inputRequests: [
      {
        id: 'question',
        category: 'preference',
        question: 'Internal question text',
        status: 'open',
        askedAt: '2026-12-28T11:00:00Z',
      },
    ],
  })
  const own = await (await get()).json()

  expect(own).toHaveProperty('workInProgress', true)
  expect(JSON.stringify(own)).not.toContain('Internal question text')

  owner = 'cccccccccccccccccccccccc'
  const shared = await (await get()).json()

  expect(shared).not.toHaveProperty('workInProgress')
  expect(JSON.stringify(shared)).not.toContain('Internal question text')
})

test('a resolved question does not warn', async () => {
  Object.assign(conversations.docs[0]!, {
    inputRequests: [{ id: 'question', category: 'preference', status: 'answered' }],
  })

  expect(await (await get()).json()).not.toHaveProperty('workInProgress')
})

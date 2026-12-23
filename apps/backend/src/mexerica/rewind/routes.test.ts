import '@/routes/agent'

import { afterAll, beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { agent } from '@/routes/agent/router'

import { rewindFields } from './view'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const caller = 'bbbbbbbbbbbbbbbbbbbbbbbb'
let owner = caller

useReservedBoundary(noReservedBots)
useIdentity({
  authenticateToken: async (token) =>
    ({
      ...(token === 'agent' ? { agentRun: true } : {}),
      user: { id: caller, name: 'Caller', email: 'caller@example.com', avatarURL: '' },
      getTeamMembership: async () => ({ role: 'MEMBER' }),
    }) as never,
  getTeamMembership: async () => ({ role: 'MEMBER' }),
})
useAgentDb({
  getReadableConversation: async (sessionId) =>
    ({ sessionId, userId: owner, teamId, participantIds: [caller], messageCount: 2 }) as never,
})
useDb({ db: () => ({ collection: () => ({ findOne: async () => null }) }) as never })

beforeEach(() => {
  owner = caller
  delete process.env.MEXERICA_CONVERSATION_REWIND
})

// Any file that runs after this one reads the same environment.
afterAll(() => {
  delete process.env.MEXERICA_CONVERSATION_REWIND
})

const post = (path: string, body: object, asAgent = false) => {
  const app = new Hono()

  app.route('/agent', agent)
  app.onError((error, c) =>
    c.json({ error: error.message }, (error as { status?: 400 }).status ?? 500),
  )

  return app.request(`/agent/conversations/s1/${path}?teamId=${teamId}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${asAgent ? 'agent' : 'person'}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  })
}

test('a participant who is not the owner is refused', async () => {
  owner = 'cccccccccccccccccccccccc'
  expect((await post('rewind', { messageId: 'm' })).status).toBe(403)
  expect((await post('rewind/undo', { rewindId: 'r' })).status).toBe(403)
})

test('an agent acting for the owner is refused', async () => {
  expect((await post('rewind', { messageId: 'm' }, true)).status).toBe(403)
})

test('a body without the point is refused', async () => {
  expect((await post('rewind', {})).status).toBe(400)
})

test('switched off, the routes are gone and no app is offered it', async () => {
  const conversation = { sessionId: 's1', userId: caller, teamId } as never

  expect(rewindFields(conversation, true, false)).toEqual({ canRewind: true })
  expect(rewindFields(conversation, false, false)).toEqual({})
  const at = new Date(0)
  const cut = (id: string) => ({ id, messageId: 'm', at, hidden: 2 })
  const cutTwice = { sessionId: 's1', teamId, mexericaRewinds: [cut('r1'), cut('r2')] } as never

  expect(rewindFields(cutTwice, true, false)).toEqual({
    canRewind: true,
    rewinds: ['r1', 'r2'].map((id) => ({ ...cut(id), at: at.toISOString() })),
  })
  expect(rewindFields(cutTwice, false, false)).toEqual({})
  process.env.MEXERICA_CONVERSATION_REWIND = 'false'
  expect((await post('rewind', { messageId: 'm' })).status).toBe(404)
  expect(rewindFields(conversation, true, false)).toEqual({})
})

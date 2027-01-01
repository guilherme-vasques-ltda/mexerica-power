import '@/routes/agent'

import { beforeEach, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { pushSignals } from '@/mexerica/push-read/signals'

import { agent } from './router'

import type * as dbActual from '@/lib/db'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const owner = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const memory = portabilityDb()
let member = true

useDb({ db: (() => memory) as unknown as typeof dbActual.db })
useIdentity({
  authenticateToken: async () => ({ user: { id: owner }, sessionId: 'desk' }),
  getTeamMembership: async () => (member ? { role: 'MEMBER' } : null),
})

const focus = spyOn(pushSignals, 'focus').mockResolvedValue(undefined as never)
const app = new Hono().route('/agent', agent)

app.onError((error, c) =>
  c.json({ error: error.message }, (error as { status?: 403 }).status ?? 500),
)
const tell = () =>
  app.request(
    `/agent/conversations?teamId=${teamId}&limit=1&scope=mine&desktopFocused=true&focusOnly=true`,
    { headers: { authorization: 'Bearer test-token' } },
  )

beforeEach(() => {
  member = true
  focus.mockClear()
})

test('a window in use is noted without listing anything', async () => {
  const response = await tell()

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    conversations: [],
    parents: [],
    nextCursor: null,
    hasMore: false,
  })
  expect(focus).toHaveBeenCalledWith(owner, teamId, 'desk')
})

test('someone outside the team is refused, and notes nothing', async () => {
  member = false
  expect((await tell()).status).toBe(403)
  expect(focus).not.toHaveBeenCalled()
})

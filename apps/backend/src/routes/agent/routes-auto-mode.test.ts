import '@/routes/agent'

import { beforeEach, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAutoModeStore } from '@/lib/test/doubles/auto-mode-store'
import { useIdentity } from '@/lib/test/doubles/identity'
import * as voiceOrigin from '@/mexerica/voice/relay/origin'
import * as voiceTurn from '@/mexerica/voice/relay/voice-turn'

import { agent } from './router'

import type { AgentConversation } from '@/lib/agent/db'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const owner = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const member = 'cccccccccccccccccccccccc'

let caller = member
let inTeam = true
let readable = true
const bypassBy = new Map([[owner, true]])
const sets: [string, string, boolean][] = []
let heldOn = false

useIdentity({
  authenticateToken: async () => ({ user: { id: caller } }),
  getTeamMembership: async () => (inTeam ? { role: 'MEMBER' } : null),
})
useAgentDb({
  getConversationBySessionId: async (sessionId) =>
    ({ sessionId, userId: owner, teamId }) as AgentConversation,
  getReadableConversation: async (sessionId, _user, team) =>
    readable && team === teamId
      ? ({ sessionId, userId: owner, teamId } as AgentConversation)
      : null,
  recordAgentEvent: () => {},
})
useAutoModeStore({
  getSessionBypass: async (_sessionId, userId) => bypassBy.get(userId) === true,
  // The switch as stored: on for the owner, and held or not as each test says (suspension.ts).
  sessionSwitchOn: async (_sessionId, userId) => bypassBy.get(userId) === true || heldOn,
  setSessionBypass: (sessionId, userId, bypass) => {
    sets.push([sessionId, userId, bypass])

    return Promise.resolve()
  },
})
const app = new Hono().route('/agent', agent)

app.onError((error, c) =>
  c.json({ error: error.message }, (error as { status?: 400 | 404 }).status ?? 500),
)
beforeEach(() => {
  heldOn = false
  caller = member
  inTeam = true
  readable = true
  sets.length = 0
})
const headers = { authorization: 'Bearer test-token', 'content-type': 'application/json' }
const read = () => app.request('/agent/auto-mode/bypass?sessionId=bot', { headers })
const set = (bypass: boolean) =>
  app.request('/agent/auto-mode/bypass', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ sessionId: 'bot', bypass }),
  })

test("a member who may read a teammate's Bot reads its owner's mode", async () => {
  const response = await read()

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ enabled: true, bypass: true })
})

test('only the owner changes the mode', async () => {
  expect((await set(false)).status).toBe(404)
  expect(sets).toEqual([])
  caller = owner
  expect((await set(false)).status).toBe(200)
  expect(sets).toEqual([['bot', owner, false]])
})

test('anyone who may not read the conversation is told it is not there', async () => {
  readable = false
  expect((await read()).status).toBe(404)
  readable = true
  inTeam = false
  expect((await read()).status).toBe(404)
})

test('the owner reads their own mode', async () => {
  caller = owner
  inTeam = false
  expect(await (await read()).json()).toEqual({ enabled: true, bypass: true })
})

test('a switch that is on and suspended by a request said in a call says so; one that is off says nothing', async () => {
  const held = spyOn(voiceOrigin, 'heldByVoice').mockResolvedValue(true)
  const idle = spyOn(voiceTurn, 'nothingElseHere').mockResolvedValue(true)

  try {
    caller = owner
    // In effect: the answer is as it always was.
    expect(await (await read()).json()).toEqual({ enabled: true, bypass: true })
    // On, and held: not in effect, with the reason. Nothing else runs, so typing resumes it.
    bypassBy.set(owner, false)
    heldOn = true
    expect(await (await read()).json()).toEqual({
      enabled: true,
      bypass: false,
      suspended: { by: 'voice', waiting: false },
    })
    // Work from the call still runs or waits there.
    idle.mockResolvedValue(false)
    expect(await (await read()).json()).toMatchObject({ suspended: { by: 'voice', waiting: true } })
    // Off: there is nothing to resume, held or not.
    heldOn = false
    expect(await (await read()).json()).toEqual({ enabled: true, bypass: false })
    // On, not in effect for another reason (not held): no reason is made up.
    heldOn = true
    held.mockResolvedValue(false)
    expect(await (await read()).json()).toEqual({ enabled: true, bypass: false })
  } finally {
    bypassBy.set(owner, true)
    held.mockRestore()
    idle.mockRestore()
  }
})

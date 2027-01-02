// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAuthMiddleware } from '@/lib/test/doubles/auth-middleware'
import { useConversationComputer } from '@/lib/test/doubles/conversation-computer'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const caller = 'bbbbbbbbbbbbbbbbbbbbbbbb'
let exists = true
let mayReply = true
let runtimeId: string | undefined
const woken: string[] = []
const actors: (string | undefined)[] = []

useAuthMiddleware({
  requireAuth: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => {
    c.set('userId', caller)
    await next()
  },
})
useIdentity({ getTeamMembership: async () => ({ role: 'MEMBER' }) })
useDb({
  db: (() => ({
    collection: () => ({
      findOne: async () => ({ box: { provider: 'stock', agentOnly: true, teamId } }),
    }),
  })) as never,
})
useAgentDb({
  getConversationBySessionId: async (sessionId) =>
    exists ? ({ sessionId, userId: 'owner', teamId, runtimeId } as never) : null,
})
useConversationComputer({ canReplyIn: async () => mayReply })
useConversationTurn({
  startConversationTurn: async (data, _target, text) => {
    woken.push(`${data.targetSessionId}: ${text}`)
    actors.push(data.actorUserId)

    return { status: 'started' as const, run: Promise.resolve(undefined) }
  },
})

await import('./routes-conversation-browser')
const { agent } = await import('./router')

const app = new Hono().route('/agent', agent).onError(errorHandler)
const handBack = (body: unknown) =>
  app.request(`/agent/conversations/s1/browser/hand-back?teamId=${teamId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

beforeEach(() => {
  exists = true
  mayReply = true
  runtimeId = undefined
  woken.length = 0
  actors.length = 0
})

test('a person who may reply wakes the conversation, naming the tab', async () => {
  expect((await handBack({ tab: 7 })).status).toBe(200)
  expect(woken).toHaveLength(1)
  expect(woken[0]).toStartWith('s1: ')
  expect(woken[0]).toContain('tab 7')
  expect(actors).toEqual([caller])
})

test('a person who may only read gets 403 and wakes nothing', async () => {
  mayReply = false
  const response = await handBack({ tab: 7 })

  expect(response.status).toBe(403)
  expect(await response.json()).toMatchObject({ error: { code: 'conversation_read_only' } })
  expect(woken).toEqual([])
})

test('a body without a tab id gets 400 and wakes nothing', async () => {
  for (const body of [{}, { tab: 'one' }, { tab: 7, extra: true }]) {
    expect((await handBack(body)).status).toBe(400)
  }
  expect(woken).toEqual([])
})

test('an unknown conversation gets 404 and wakes nothing', async () => {
  exists = false
  expect((await handBack({ tab: 7 })).status).toBe(404)
  expect(woken).toEqual([])
})

test('Chrome hand-back wakes the conversation with its opaque tab', async () => {
  const tab = '8e7ae6eb-5acb-407f-ab16-8438d178c5de'

  expect((await handBack({ surface: 'chrome', tab })).status).toBe(200)
  expect(woken).toHaveLength(1)
  expect(woken[0]).toContain(tab)
  expect(woken[0]).toContain('chrome_read')
  expect((await handBack({ surface: 'chrome', tab: 7 })).status).toBe(400)
})

test('a modified client cannot return a managed browser session even when it can reply', async () => {
  runtimeId = localRuntimeId({ userId: 'owner', deviceId: 'cloud', provider: 'codex' })

  const response = await handBack({ tab: 7 })

  expect(response.status).toBe(403)
  expect(await response.json()).toMatchObject({ error: { code: 'managed_computer_agent_only' } })
  expect(woken).toEqual([])
})

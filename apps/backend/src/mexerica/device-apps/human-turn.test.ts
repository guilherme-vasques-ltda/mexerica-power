import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { humanTurnRecorder, sentMessageId } from './human-turn'
import { isHumanTurn } from './live-turn'

import type { HumanTurnStore } from './human-turn'
import type { AuthVariables } from '@/middleware/auth'

const chat = { id: 'bot-1', messages: [{ id: 'm1', role: 'user', parts: [] }] }
const typed = { source: 'nuphos', sender: { type: 'user', id: 'user-ana' } }

function memory(): HumanTurnStore & { rows: Map<string, string> } {
  const rows = new Map<string, string>()

  return {
    rows,
    record: (sessionId, userId, messageId) => {
      rows.set(`${sessionId}:${userId}`, messageId)

      return Promise.resolve()
    },
    messageId: (sessionId, userId) => Promise.resolve(rows.get(`${sessionId}:${userId}`) ?? null),
  }
}

type Caller = { session?: boolean; cliToken?: boolean; agentRun?: boolean; preview?: boolean }

async function post(caller: Caller, enabled = true, body: unknown = chat) {
  const store = memory()
  const root = new Hono<{ Variables: AuthVariables }>()
  let seen: unknown = null

  root.use('*', async (c, next) => {
    c.set('userId', 'user-ana')
    if (caller.session !== false) c.set('sessionId', 'web')
    if (caller.cliToken) c.set('cliToken', { id: 't', kind: 'personal' } as never)
    if (caller.agentRun) c.set('agentRun', true)
    if (caller.preview) c.set('previewConversationOwnerUserId', 'user-ana')
    await next()
  })
  root.use(
    '/chat',
    humanTurnRecorder(
      () => enabled,
      () => store,
    ),
  )
  root.post('/chat', async (c) => {
    seen = await c.req.json()

    return c.json({ ok: true })
  })
  const res = await root.request('/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

  return { status: res.status, store, seen }
}

describe('the turn a person starts in the app', () => {
  test('is recorded, and the chat route still reads its body', async () => {
    const { status, store, seen } = await post({})

    expect(status).toBe(200)
    expect(seen).toEqual(chat)
    expect(store.rows.get('bot-1:user-ana')).toBe('m1')
  })

  test('an agent run, a token, a runtime, the flag off or a resume record nothing', async () => {
    for (const caller of [
      { agentRun: true },
      { cliToken: true },
      { preview: true },
      { session: false },
    ])
      expect((await post(caller)).store.rows.size).toBe(0)
    expect((await post({}, false)).store.rows.size).toBe(0)
    expect((await post({}, true, { ...chat, resume: true })).store.rows.size).toBe(0)
  })

  test('only a person message counts', () => {
    expect(sentMessageId(chat)).toEqual({ sessionId: 'bot-1', messageId: 'm1' })
    expect(sentMessageId({ id: 'bot-1', messages: [{ id: 'a', role: 'assistant' }] })).toBeNull()
    expect(sentMessageId(null)).toBeNull()
  })
})

describe('device apps answer only the person’s own newest message', () => {
  test('the one they sent with their session, typed by them', () => {
    expect(isHumanTurn({ messageId: 'm1', metadata: typed }, 'm1', 'user-ana')).toBe(true)
  })

  test('a newer message by anyone else, or none recorded, is not', () => {
    expect(isHumanTurn({ messageId: 'm2', metadata: typed }, 'm1', 'user-ana')).toBe(false)
    expect(isHumanTurn({ messageId: 'm1', metadata: typed }, null, 'user-ana')).toBe(false)
    expect(isHumanTurn(undefined, 'm1', 'user-ana')).toBe(false)
    expect(
      isHumanTurn(
        { messageId: 'm1', metadata: { ...typed, source: 'agent.thread' } },
        'm1',
        'user-ana',
      ),
    ).toBe(false)
  })
})

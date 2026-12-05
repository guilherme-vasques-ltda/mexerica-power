import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'

import { bindHumanTurn, humanTurnRecorder, sentMessageId } from './human-turn'
import { isHumanTurn } from './live-turn'

import type { HumanTurnStore } from './human-turn'
import type { AuthVariables } from '@/middleware/auth'

const chat = { id: 'bot-1', messages: [{ id: 'm1', role: 'user', parts: [] }] }
const typed = { source: 'nuphos', sender: { type: 'user', id: 'user-ana' } }

function memory(): HumanTurnStore & {
  rows: Map<string, string>
  binds: { messageId: string; turnKey: string; jti: string }[]
} {
  const rows = new Map<string, string>()
  const marks = new Map<string, { nonce: string; turnKey?: string }>()
  const binds: { messageId: string; turnKey: string; jti: string }[] = []

  return {
    rows,
    binds,
    record: (sessionId, userId, messageId, nonce) => {
      rows.set(`${sessionId}:${userId}`, messageId)
      marks.set(`${sessionId}:${userId}`, { nonce })

      return Promise.resolve()
    },
    bind: (mark, turnKey, jti) => {
      const key = `${mark.sessionId}:${mark.userId}`
      const held = marks.get(key)

      if (rows.get(key) === mark.messageId && held?.nonce === mark.nonce && !held.turnKey) {
        held.turnKey = turnKey
        binds.push({ messageId: mark.messageId, turnKey, jti })
      }

      return Promise.resolve()
    },
    turn: (sessionId, userId) => {
      const messageId = rows.get(`${sessionId}:${userId}`)

      return Promise.resolve(messageId ? { messageId } : null)
    },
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

describe('the turn that answers the person’s message', () => {
  const tools = (token: string) => [
    { name: 'nuphos-credentials', headers: [{ name: 'Authorization', value: 'Bearer other' }] },
    { name: 'nuphos-tools', headers: [{ name: 'Authorization', value: `Bearer ${token}` }] },
  ]
  const mint = (humanTurn = true, userId = 'user-ana') =>
    mintPreviewMcpToken({
      userId,
      sessionId: 'bot-1',
      teamId: 'team-1',
      apiOrigin: 'http://localhost',
      humanTurn,
    })
  const turn = {
    sessionId: 'bot-1',
    userId: 'user-ana',
    humanTurn: true,
    messages: [{ id: 'm1', role: 'user' }],
  }
  const jtiOf = (token: string) =>
    (JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as { jti: string })
      .jti

  /** The person sends m1 from the app; the chat route then runs whatever turns are given. */
  async function send(
    store: ReturnType<typeof memory>,
    ...binds: ((s: HumanTurnStore) => Promise<void>)[]
  ) {
    const root = new Hono<{ Variables: AuthVariables }>()

    root.use('*', async (c, next) => {
      c.set('userId', 'user-ana')
      c.set('sessionId', 'web')
      await next()
    })
    root.use(
      '/chat',
      humanTurnRecorder(
        () => true,
        () => store,
      ),
    )
    root.post('/chat', async (c) => {
      for (const bind of binds) await bind(store)

      return c.json({ ok: true })
    })
    await root.request('/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(chat),
    })
  }

  test('is tied, from that request, to the message and the token its runtime calls with', async () => {
    const store = memory()
    const token = await mint()

    await send(store, (s) =>
      bindHumanTurn(
        turn,
        'turn-1',
        tools(token),
        () => true,
        () => s,
      ),
    )
    expect(store.binds).toEqual([{ messageId: 'm1', turnKey: 'turn-1', jti: jtiOf(token) }])
  })

  test('is tied only once: a second turn on the same message gets nothing', async () => {
    const store = memory()
    const first = await mint()
    const second = await mint()

    await send(
      store,
      (s) =>
        bindHumanTurn(
          turn,
          'turn-1',
          tools(first),
          () => true,
          () => s,
        ),
      (s) =>
        bindHumanTurn(
          turn,
          'turn-2',
          tools(second),
          () => true,
          () => s,
        ),
    )
    expect(store.binds).toEqual([{ messageId: 'm1', turnKey: 'turn-1', jti: jtiOf(first) }])
  })

  test('a turn outside the app request that sent it, such as a token continuing it, is never tied', async () => {
    const store = memory()

    await send(store)
    await bindHumanTurn(
      turn,
      'turn-1',
      tools(await mint()),
      () => true,
      () => store,
    )
    expect(store.binds).toEqual([])
  })

  test('is not tied for another kind of turn, a missing key, another message, someone else’s token or the flag off', async () => {
    const store = memory()
    const token = await mint()
    const off = () => false
    const on = () => true

    await send(
      store,
      (s) => bindHumanTurn({ ...turn, humanTurn: false }, 'turn-1', tools(token), on, () => s),
      (s) => bindHumanTurn(turn, undefined, tools(token), on, () => s),
      (s) => bindHumanTurn(turn, 'turn-1', tools(''), on, () => s),
      (s) =>
        bindHumanTurn(
          { ...turn, messages: [{ id: 'm9', role: 'user' }] },
          'turn-1',
          tools(token),
          on,
          () => s,
        ),
      (s) =>
        bindHumanTurn(
          { ...turn, messages: [{ id: 'a1', role: 'assistant' }] },
          'turn-1',
          tools(token),
          on,
          () => s,
        ),
      (s) =>
        bindHumanTurn({ ...turn, actorUserId: 'user-bia' }, 'turn-1', tools(token), on, () => s),
      (s) => bindHumanTurn(turn, 'turn-1', tools(token), off, () => s),
    )
    await send(store, async (s) =>
      bindHumanTurn(turn, 'turn-1', tools(await mint(false)), on, () => s),
    )
    await send(store, async (s) =>
      bindHumanTurn(turn, 'turn-1', tools(await mint(true, 'user-bia')), on, () => s),
    )
    expect(store.binds).toEqual([])
  })
})

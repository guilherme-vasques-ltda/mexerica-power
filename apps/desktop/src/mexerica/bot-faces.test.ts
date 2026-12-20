import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

mock.module('../../electron/client-version.ts', {
  namedExports: { CLIENT_VERSION_HEADER: 'x-test-version', CLIENT_VERSION_VALUE: 'test' },
})

const { authSession } = await import('../../electron/auth-session.ts')
const { createBot } = await import('../../electron/agent/channels.ts')
const { setConversationAvatar, setSuggestedBotFace } =
  await import('../../electron/agent/conversation-title.ts')
const { createStarterBot } = await import('../views/onboarding/tour/createStarterBot.ts')
const { botAvatarFile, botAvatarName } = await import('../lib/botAvatars.ts')
const { saveBotIdentity } = await import('../lib/saveBotIdentity.ts')

const item = { key: 'nuphos-guide', sessionId: 'bot', privateChatId: 'first-chat' }

test('the legacy editor sends its displayed fallback even on a name-only save', async () => {
  const sent: string[] = []
  const fallback = botAvatarName(botAvatarFile('s1', 'codaba'))

  await saveBotIdentity(
    'Before',
    'After',
    { avatar: 'codaba', background: 'none' },
    { avatar: fallback, background: 'none' },
    {
      rename: async (title) => {
        sent.push(title)
      },
      setAvatar: async (avatar, background) => {
        sent.push(avatar, background)
      },
    },
  )
  assert.deepEqual(sent, ['After', fallback, 'none'])
})

test('an older server creates a legacy Bot and the tour opens its chat without a face PATCH', async (t) => {
  authSession.set('test-session', 'u')
  let applied = 0
  const requests: string[] = []

  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname

    requests.push(`${init.method} ${path}`)
    if (path === '/agent/bots/capabilities') return new Response(null, { status: 404 })
    assert.equal(path, '/agent/bots')
    const body: unknown = JSON.parse(String(init.body))

    assert.deepEqual(body, { title: 'New Bot', onboarding: true })

    return Response.json({ sessionId: 'bot', title: 'New Bot', avatar: '07-ada' }, { status: 201 })
  })
  const bot = await createBot('team', { title: 'New Bot', onboarding: true, avatar: 'codaba' })

  assert.equal(bot.avatar, '07-ada')
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { removeItem() {} },
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      api: {
        agentPreviewStarterBot: async () => ({ id: 'preview', items: [{ ...item, state: 'new' }] }),
        agentApplyBotImport: async () => {
          applied += 1

          return { items: [{ ...item, state: 'applied' }] }
        },
        agentSetSuggestedBotFace: setSuggestedBotFace,
      },
    },
  })
  try {
    assert.equal(
      await createStarterBot({
        teamId: 'team',
        runtime: { runtimeId: 'runtime', agentRuntime: 'codex' },
        name: 'Guide',
        avatar: 'codaba',
        picks: [],
      }),
      'first-chat',
    )
    assert.equal(applied, 1)
    assert.deepEqual(requests, [
      'GET /agent/bots/capabilities',
      'POST /agent/bots',
      'GET /agent/bots/capabilities',
    ])
  } finally {
    if (original) Object.defineProperty(globalThis, 'window', original)
    else Reflect.deleteProperty(globalThis, 'window')
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})

test('only a supporting server gets the visual-only marker for a new mascot', async (t) => {
  authSession.set('test-session', 'u')
  const draft = { avatar: 'pomarca', onboarding: true }
  const posts: unknown[] = []
  let visualOnlyAvatar: unknown

  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'GET') return Response.json({ roleAvatars: true, visualOnlyAvatar })
    posts.push(JSON.parse(String(init.body)))

    return Response.json({ sessionId: 'bot' }, { status: 201 })
  })
  for (visualOnlyAvatar of [undefined, 'true', true]) await createBot('team', draft)
  await createBot('team', { avatar: 'pomarca' })
  assert.deepEqual(posts, [
    draft,
    draft,
    { ...draft, visualOnlyAvatar: true },
    { avatar: 'pomarca' },
  ])
})

test('only an affirmative capability enables roles; a write refusal is not retried', async (t) => {
  authSession.set('test-session', 'u')
  let feature: unknown = { roleAvatars: 'true' }
  const posts: unknown[] = []

  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'GET') {
      if (feature instanceof Error) throw feature

      return Response.json(feature)
    }
    posts.push(JSON.parse(String(init.body)))

    return Response.json(
      { error: { code: 'invalid_request', message: 'Invalid Bot request' } },
      { status: 400 },
    )
  })
  for (feature of [{ roleAvatars: 'true' }, null, new Error('offline'), { roleAvatars: true }])
    await assert.rejects(createBot('team', { avatar: 'codaba' }), { status: 400 })
  assert.deepEqual(posts, [{}, {}, {}, { avatar: 'codaba' }])
})

test('changing accounts during discovery cancels the pending creation', async (t) => {
  authSession.set('test-session', 'u')
  const calls: string[] = []

  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    calls.push(String(init.method))
    authSession.set('another-test-session', 'v')

    return Response.json({ roleAvatars: true })
  })
  await assert.rejects(createBot('team', { avatar: 'codaba' }), /account changed/i)
  assert.deepEqual(calls, ['GET'])
})

test('an explicit role edit needs support, while a legacy face can still be saved', async (t) => {
  authSession.set('test-session', 'u')
  const writes: string[] = []

  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'GET') return new Response(null, { status: 404 })
    writes.push(String(init.body))

    return Response.json({ avatar: '07-ada' })
  })
  await assert.rejects(setConversationAvatar('bot', 'codaba', 'team'), /bot_roles_unavailable/)
  await setConversationAvatar('bot', '07-ada', 'team')
  assert.deepEqual(writes, [JSON.stringify({ avatar: '07-ada' })])
})

test('after a server rollback, an unsupported tint cannot partially commit a combined edit', async (t) => {
  authSession.set('test-session', 'u')
  const requests: string[] = []
  const face = { avatar: 'codaba', background: 'none' }

  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(`${init.method} ${new URL(url).pathname}`)

    return new Response(null, { status: 404 })
  })
  const actions = {
    rename: async (name: string) => {
      requests.push(`rename ${name}`)
    },
    setAvatar: async (avatar: string, background: string) => {
      await setConversationAvatar('bot', avatar, 'team', background)
    },
  }

  await assert.rejects(
    saveBotIdentity('Before', 'After', face, { ...face, background: 'mint' }, actions),
    /bot_roles_unavailable/,
  )
  assert.deepEqual(requests, ['GET /agent/bots/capabilities'])
  requests.length = 0
  await saveBotIdentity('Before', 'After', face, face, actions)
  assert.deepEqual(requests, ['rename After'])
})

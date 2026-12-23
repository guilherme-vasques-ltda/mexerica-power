import { beforeEach, describe, expect, test } from 'bun:test'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { requireAuth } from '@/middleware/auth'

import { proposeImage } from './orders'
import { createImageRoutes } from './routes'
import { answer, imageWorld, KEY, noAnswer, PROMPT } from './test-doubles'

import type { ImageRouteDeps } from './routes'

const BOT = { teamId: 'team-1', sessionId: 'bot-1', userId: '64b5f1c2e4b0a1d2c3e4f501' }
const OTHER = '64b5f1c2e4b0a1d2c3e4f502'
const tokens: Record<string, object> = {
  app: { user: { id: BOT.userId }, sessionId: 'app' },
  other: { user: { id: OTHER }, sessionId: 'app-2' },
  cli: { user: { id: BOT.userId }, cliToken: { kind: 'personal' } },
  bot: {
    user: { id: BOT.userId },
    cliToken: { kind: 'personal', botSessionId: BOT.sessionId },
  },
  run: { user: { id: BOT.userId }, agentRun: true },
}

useReservedBoundary(noReservedBots)
useIdentity({ authenticateToken: (token) => Promise.resolve((tokens[token] ?? null) as never) })

let world = imageWorld(BOT)
let deps: ImageRouteDeps
let followed: string[] = []
let deleting = false

beforeEach(() => {
  world = imageWorld(BOT)
  followed = []
  deleting = false
  deps = {
    ...world.deps,
    keys: world.keys,
    sealer: world.sealer,
    choices: {
      bots: () => Promise.resolve(world.state.bots),
      allowBot: (_userId, botId, allowed) => {
        world.state.bots = allowed ? [botId] : []

        return Promise.resolve()
      },
    },
    ownedBot: (c, botId) =>
      Promise.resolve(
        botId === BOT.sessionId && c.get('userId') === BOT.userId ? { ...BOT, botId } : null,
      ),
    deletionPending: () => Promise.resolve(deleting),
    removeAll: () => {
      world.state.key = null

      return Promise.resolve()
    },
    follow: (id) => {
      followed.push(id)
    },
  }
})

async function ask(method: string, path: string, body?: unknown, token = 'app') {
  const response = await createImageRoutes(deps, requireAuth)
    .onError(errorHandler)
    .request(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const text = await response.text()

  return {
    status: response.status,
    text,
    body: JSON.parse(text) as Record<string, unknown> & { error?: { code: string } },
  }
}

async function card() {
  const order = await proposeImage(
    world.deps,
    BOT,
    { sessionId: BOT.sessionId, turnKey: crypto.randomUUID() },
    { prompt: PROMPT, size: 'square' },
  )

  if (typeof order === 'string') throw new Error(order)

  return { path: `/orders/${order._id}`, id: order._id, digest: order.digest }
}

describe('the offer', () => {
  test('says the model, the sizes and the limit', async () => {
    expect((await ask('GET', '/capabilities')).body).toEqual({
      images: {
        model: 'FLUX.1 [schnell]',
        sizes: ['square', 'landscape', 'portrait'],
        perDay: 3,
      },
    })
  })

  test('switched off, nothing answers, but a saved key can still be removed', async () => {
    const { path, digest } = await card()

    world.state.settings = { ...world.state.settings, enabled: false }
    expect((await ask('GET', '/capabilities')).body).toEqual({})
    for (const [method, route, body] of [
      ['GET', '/', undefined],
      ['PUT', '/key', { key: KEY }],
      ['GET', path, undefined],
      ['POST', `${path}/confirm`, { digest }],
    ] as const)
      expect((await ask(method, route, body)).status).toBe(404)
    expect((await ask('DELETE', '/key')).status).toBe(200)
    expect(world.state.key).toBeNull()
    expect(world.calls).toEqual([])
  })
})

describe('only the person, signed in to the app', () => {
  test.each(['cli', 'bot', 'run'])('a %s token reaches none of it', async (token) => {
    const { path, digest } = await card()

    for (const [method, route, body] of [
      ['GET', '/', undefined],
      ['PUT', '/key', { key: KEY }],
      ['DELETE', '/key', undefined],
      ['PUT', `/bots/${BOT.sessionId}`, { allowed: true }],
      ['GET', path, undefined],
      ['POST', `${path}/confirm`, { digest }],
      ['POST', `${path}/cancel`, {}],
    ] as const)
      expect((await ask(method, route, body, token)).status).toBe(403)
    expect(world.calls).toEqual([])
  })

  test('another person neither sees, confirms nor cancels a card, nor lets the Bot in', async () => {
    const { path, digest, id } = await card()

    for (const [method, route, body] of [
      ['GET', path, undefined],
      ['POST', `${path}/confirm`, { digest }],
      ['POST', `${path}/cancel`, {}],
      ['PUT', `/bots/${BOT.sessionId}`, { allowed: true }],
    ] as const)
      expect((await ask(method, route, body, 'other')).status).toBe(404)
    expect((await deps.orders.get(id))?.state).toBe('waiting')
    expect(world.calls).toEqual([])
  })
})

describe('the key', () => {
  test('is checked without creating anything, sealed, and only its end shows', async () => {
    world.state.key = null
    world.state.bots = []
    const { status, text, body } = await ask('PUT', '/key', { key: KEY })

    expect(status).toBe(200)
    expect(body).toMatchObject({
      keys: [{ provider: 'fal', last4: '6789', status: 'ok' }],
      bots: [],
    })
    expect(text).not.toContain(KEY)
    expect(text).not.toContain('ciphertext')
    expect(world.calls.map(({ url }) => url)).toEqual([
      'https://rest.fal.ai/storage/auth/token?storage_type=fal-cdn-v3',
    ])
  })

  test('a refused, unreadable or malformed one is not saved', async () => {
    world.state.key = null
    for (const [reply, code] of [
      [answer(401, {}), 'image_key_invalid'],
      [answer(200, { page: 'sign in' }), 'image_unreachable'],
      [noAnswer(true), 'image_unreachable'],
    ] as const) {
      world.state.answers.token = () => reply
      const refused = await ask('PUT', '/key', { key: KEY })

      expect(refused.body.error?.code).toBe(code)
      expect(refused.text).not.toContain(KEY)
    }
    expect((await ask('PUT', '/key', { key: 'short' })).body.error?.code).toBe(
      'image_key_malformed',
    )
    expect(world.state.key).toBeNull()
  })

  test('testing it marks one that stopped working, within a limit per hour', async () => {
    world.state.answers.token = () => answer(401, {})
    expect((await ask('POST', '/key/test')).body).toMatchObject({ keys: [{ status: 'invalid' }] })
    world.state.checks = 0
    expect((await ask('POST', '/key/test')).status).toBe(429)
  })

  test('is not kept for an account being deleted', async () => {
    world.state.key = null
    world.state.answers.token = () => {
      deleting = true

      return answer(200, { token: 'fixture' })
    }
    expect((await ask('PUT', '/key', { key: KEY })).status).toBe(409)
    expect(world.state.key).toBeNull()
  })
})

describe('a card', () => {
  test('shows the exact text, size and most it costs, and is confirmed as shown', async () => {
    const { path, id, digest } = await card()
    const { body } = await ask('GET', path)

    expect(body).toMatchObject({
      id,
      prompt: PROMPT,
      size: 'square',
      width: 1024,
      height: 1024,
      maxCostUsd: 0.006,
      digest,
      state: 'waiting',
      mayHaveCharged: false,
    })
    const confirmed = await ask('POST', `${path}/confirm`, { digest: body.digest })

    expect(confirmed.body).toMatchObject({ state: 'running', mayHaveCharged: true })
    for (const hidden of ['fal.run', 'fal.media', 'requestId', KEY])
      expect(confirmed.text).not.toContain(hidden)
    expect(followed).toEqual([id])
  })

  test('is not confirmed by a yes without its terms, or with others', async () => {
    const { path } = await card()

    expect((await ask('POST', `${path}/confirm`, {})).status).toBe(422)
    const changed = await ask('POST', `${path}/confirm`, { digest: '0'.repeat(64) })

    expect([changed.status, changed.body.error?.code]).toEqual([409, 'image_order_changed'])
    expect(world.calls).toEqual([])
  })

  test('canceled, a late yes changes nothing', async () => {
    const { path, digest } = await card()

    expect((await ask('POST', `${path}/cancel`, {})).body).toMatchObject({ state: 'canceled' })
    expect((await ask('POST', `${path}/confirm`, { digest })).body).toMatchObject({
      state: 'canceled',
    })
    expect(world.calls).toEqual([])
  })
})

import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { createDeviceAppsRoutes } from './routes'
import { memoryCardStore, memoryGrantStore } from './test-doubles'
import { parseDeviceAppResult } from './transport'

import type { DeviceAppsRouteDeps } from './routes'
import type { AuthVariables } from '@/middleware/auth'

const ANA = 'user-ana'
const MAC = { deviceId: 'mac-1', label: 'Mac', platform: 'macos' as const }

type Caller = {
  cliToken?: boolean
  agentRun?: boolean
  session?: boolean
  preview?: boolean
  userId?: string
}

function app(over: Partial<DeviceAppsRouteDeps> = {}, caller: Caller = {}) {
  const store = memoryGrantStore()
  const cards = memoryCardStore()
  const root = new Hono<{ Variables: AuthVariables }>()

  root.onError(errorHandler)
  root.use('*', async (c, next) => {
    c.set('userId', caller.userId ?? ANA)
    if (caller.session !== false && !caller.cliToken && !caller.agentRun) c.set('sessionId', 'web')
    if (caller.cliToken) c.set('cliToken', { id: 't', kind: 'agent' } as never)
    if (caller.agentRun) c.set('agentRun', true)
    if (caller.preview) c.set('previewConversationOwnerUserId', ANA)
    await next()
  })
  root.route(
    '/',
    createDeviceAppsRoutes({
      settings: () => ({ enabled: true }),
      ready: [
        { app: 'calendar', platforms: ['macos', 'ios'], write: true },
        { app: 'contacts', platforms: ['macos'], write: false },
      ],
      store: () => store,
      hosts: (userId) => Promise.resolve(userId === ANA ? [MAC] : []),
      cards: () => cards,
      now: () => new Date(1000),
      ownBot: (botId, userId) =>
        Promise.resolve(botId === 'bot-1' && userId === ANA ? { teamId: 'team-1' } : null),
      ...over,
    }),
  )

  return { root, store, cards }
}

const put = (body: unknown) => ({
  method: 'PUT',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})
const grant = { botId: 'bot-1', deviceId: 'mac-1', app: 'calendar', access: 'readWrite' }

test('personal computers require a signed-in person and the feature flag before membership is read', async () => {
  const path = '/mexerica-device-apps/personal-computers?teamId=abcdef0123456789abcdef01'
  const member = () => {
    throw new Error('Unexpected membership lookup')
  }

  for (const caller of [
    { agentRun: true },
    { cliToken: true },
    { session: false },
    { preview: true },
  ]) {
    expect((await app({ member }, caller).root.request(path)).status).toBe(403)
  }
  expect(
    (await app({ member, settings: () => ({ enabled: false }) }).root.request(path)).status,
  ).toBe(404)
})

describe('the person grants a bot an app on their own device', () => {
  test('grant, list and take away', async () => {
    const { root, store } = app()

    expect((await root.request('/mexerica-device-apps/grants', put(grant))).status).toBe(200)
    expect(store.rows).toMatchObject([
      {
        userId: ANA,
        botId: 'bot-1',
        deviceId: 'mac-1',
        app: 'calendar',
        teamId: 'team-1',
        access: 'readWrite',
      },
    ])
    expect(await (await root.request('/mexerica-device-apps/grants?botId=bot-1')).json()).toEqual({
      grants: [{ botId: 'bot-1', deviceId: 'mac-1', app: 'calendar', access: 'readWrite' }],
    })
    expect(
      (await root.request('/mexerica-device-apps/grants', put({ ...grant, access: 'none' })))
        .status,
    ).toBe(200)
    expect(store.rows).toEqual([])
  })

  test('a bot, an agent token or a missing session can never grant', async () => {
    for (const caller of [{ agentRun: true }, { cliToken: true }, { session: false }]) {
      const { root, store } = app({}, caller)

      expect((await root.request('/mexerica-device-apps/grants', put(grant))).status).toBe(403)
      expect((await root.request('/mexerica-device-apps/grants')).status).toBe(403)
      expect(store.rows).toEqual([])
    }
  })

  test('only one’s own bot and own device, on a platform the app has', async () => {
    const { root, store } = app()

    expect(
      (await root.request('/mexerica-device-apps/grants', put({ ...grant, botId: 'bot-of-bia' })))
        .status,
    ).toBe(404)
    expect(
      (
        await root.request(
          '/mexerica-device-apps/grants',
          put({ ...grant, deviceId: 'mac-of-bia' }),
        )
      ).status,
    ).toBe(404)
    const bia = app({}, { userId: 'user-bia' })

    expect((await bia.root.request('/mexerica-device-apps/grants', put(grant))).status).toBe(404)
    expect(store.rows).toEqual([])
  })

  test('an app not ready, or writing what the server only reads, is refused', async () => {
    const { root, store } = app()

    expect(
      (await root.request('/mexerica-device-apps/grants', put({ ...grant, app: 'notes' }))).status,
    ).toBe(404)
    expect(
      (await root.request('/mexerica-device-apps/grants', put({ ...grant, app: 'contacts' })))
        .status,
    ).toBe(400)
    expect(
      (await root.request('/mexerica-device-apps/grants', put({ ...grant, extra: 1 }))).status,
    ).toBe(400)
    expect(store.rows).toEqual([])
  })

  test('with the flag off the grants answer 404, the same as an old server', async () => {
    const { root } = app({ settings: () => ({ enabled: false }) })

    expect((await root.request('/mexerica-device-apps/grants')).status).toBe(404)
    expect((await root.request('/mexerica-device-apps/grants', put(grant))).status).toBe(404)
    expect(await (await root.request('/mexerica-device-apps/capabilities')).json()).toEqual({})
  })
})

const open = (id: string, userId = ANA) => ({
  _id: id,
  userId,
  teamId: 'team-1',
  botId: 'bot-1',
  deviceId: 'mac-1',
  status: 'open' as const,
  createdAt: new Date(0),
  expiresAt: new Date(60_000),
})
const decide = (decision: string) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ decision }),
})

describe('the person answers a card in the app', () => {
  test('once, and only their own open card', async () => {
    const { root, cards } = app()

    await cards.create(open('c1'))
    await cards.create(open('c2', 'user-bia'))
    expect(
      (await root.request('/mexerica-device-apps/cards/c1/decision', decide('approve'))).status,
    ).toBe(200)
    expect(await cards.status('c1')).toBe('approved')
    expect(
      (await root.request('/mexerica-device-apps/cards/c1/decision', decide('reject'))).status,
    ).toBe(409)
    expect(
      (await root.request('/mexerica-device-apps/cards/c2/decision', decide('approve'))).status,
    ).toBe(409)
    expect(await cards.status('c2')).toBe('open')
  })

  test('an expired card cannot be approved', async () => {
    const { root, cards } = app({ now: () => new Date(120_000) })

    await cards.create(open('c1'))
    expect(
      (await root.request('/mexerica-device-apps/cards/c1/decision', decide('approve'))).status,
    ).toBe(409)
  })

  test('a token, an agent run or a runtime never answers', async () => {
    for (const caller of [{ agentRun: true }, { cliToken: true }, { session: false }]) {
      const { root, cards } = app({}, caller)

      await cards.create(open('c1'))
      expect(
        (await root.request('/mexerica-device-apps/cards/c1/decision', decide('approve'))).status,
      ).toBe(403)
      expect(await cards.status('c1')).toBe('open')
    }
  })
})

describe('a device answer', () => {
  test('is data only for the same call, version 1', () => {
    expect(
      parseDeviceAppResult({ t: 'result', v: 1, id: 'a', ok: true, data: { x: 1 } }, 'a'),
    ).toEqual({ ok: true, data: { x: 1 } })
    expect(parseDeviceAppResult({ t: 'result', v: 1, id: 'b', ok: true, data: {} }, 'a').ok).toBe(
      false,
    )
    expect(parseDeviceAppResult({ t: 'result', v: 2, id: 'a', ok: true }, 'a').ok).toBe(false)
    expect(parseDeviceAppResult('nope', 'a').ok).toBe(false)
  })

  test('an unknown error code reads as failed, and a long message is cut', () => {
    const result = parseDeviceAppResult(
      {
        t: 'result',
        v: 1,
        id: 'a',
        ok: false,
        error: { code: 'pwned', message: 'x'.repeat(1000) },
      },
      'a',
    )

    expect(result).toEqual({ ok: false, error: { code: 'failed', message: 'x'.repeat(300) } })
    expect(
      parseDeviceAppResult(
        { t: 'result', v: 1, id: 'a', ok: false, error: { code: 'not_authorized' } },
        'a',
      ),
    ).toMatchObject({ ok: false, error: { code: 'not_authorized' } })
  })
})

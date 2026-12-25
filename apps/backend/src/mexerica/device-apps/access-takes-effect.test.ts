// The Device apps screen saves several Bots at once, one request each (MEP-1980). This follows what
// it saves to where it counts: whether a Bot's own call reaches the computer.
import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { createDeviceAppsRoutes } from './routes'
import { searchBudget } from './search-budget'
import { memoryCardStore, memoryGrantStore } from './test-doubles'
import { runDeviceApp } from './tools'

import type { DeviceAppToolDeps } from './tools'
import type { AuthVariables } from '@/middleware/auth'

const TEAM = 'team-1'
const OWNERS: Record<string, string> = { agenda: 'ana', compras: 'ana', novo: 'ana', deBia: 'bia' }
const HOSTS: Record<string, string[]> = { ana: ['this-mac', 'office'], bia: ['bia-mac'] }
const ready = [{ app: 'calendar' as const, platforms: ['macos' as const], write: true }]
const hosts = (userId: string) =>
  Promise.resolve(
    (HOSTS[userId] ?? []).map((deviceId) => ({
      deviceId,
      label: deviceId,
      platform: 'macos' as const,
    })),
  )

function world() {
  const store = memoryGrantStore()
  const reached: string[] = []

  /** What the screen sends when `userId` confirms one Bot. */
  async function save(userId: string, botId: string, deviceId: string, access: string) {
    const root = new Hono<{ Variables: AuthVariables }>()

    root.onError(errorHandler)
    root.use('*', async (c, next) => {
      c.set('userId', userId)
      c.set('sessionId', 'web')
      await next()
    })
    root.route(
      '/',
      createDeviceAppsRoutes({
        settings: () => ({ enabled: true }),
        ready,
        store: () => store,
        hosts,
        cards: memoryCardStore,
        now: () => new Date(0),
        ownBot: (bot, owner) => Promise.resolve(OWNERS[bot] === owner ? { teamId: TEAM } : null),
      }),
    )
    const response = await root.request('/mexerica-device-apps/grants', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ botId, deviceId, app: 'calendar', access }),
    })

    return response.status
  }

  /** The Bot tries on its own; true when the computer got the call. */
  async function use(botId: string, deviceId: string, operation = 'list_events') {
    const userId = OWNERS[botId] ?? ''
    const deps: DeviceAppToolDeps = {
      enabled: () => true,
      ready,
      hosts: async (owner) => (await hosts(owner)).filter((host) => host.deviceId === deviceId),
      grants: store,
      liveTurn: () =>
        Promise.resolve({
          userId,
          teamId: TEAM,
          sessionId: botId,
          turnKey: 'turn',
          jti: 'token',
          mintedAt: 1_000,
          messageId: 'm',
        }),
      asked: () => Promise.resolve(''),
      member: () => Promise.resolve(true),
      approve: () => Promise.resolve(false),
      alone: () => Promise.resolve(true),
      keepPrivate: () => Promise.resolve(),
      transport: {
        call: (target) => {
          reached.push(`${botId}@${target.deviceId}`)

          return Promise.resolve({ ok: true, data: { events: [] } })
        },
      },
      searches: searchBudget(),
    }
    const before = reached.length

    await runDeviceApp(
      { userId, teamId: TEAM, sessionId: botId, turnKey: 'turn', turnOrigin: 'user', locale: 'en' },
      { app: 'calendar', operation, arguments: { from: 'a', to: 'b', title: 'T' } },
      deps,
    )

    return reached.length > before
  }

  return { store, save, use }
}

test('Bots saved together reach only the computer chosen, and a later Bot starts with none', async () => {
  const { save, use } = world()

  for (const bot of ['agenda', 'compras'])
    expect(await save('ana', bot, 'office', 'read')).toBe(200)
  for (const bot of ['agenda', 'compras']) {
    expect(await use(bot, 'office')).toBe(true)
    expect(await use(bot, 'this-mac')).toBe(false)
  }
  expect(await use('novo', 'office')).toBe(false)
})

test('taking access away stops the very next call, of that Bot and that computer only', async () => {
  const { save, use } = world()

  for (const bot of ['agenda', 'compras'])
    for (const mac of ['office', 'this-mac']) await save('ana', bot, mac, 'readWrite')
  expect(await save('ana', 'agenda', 'office', 'none')).toBe(200)
  expect(await use('agenda', 'office')).toBe(false)
  expect(await use('agenda', 'this-mac')).toBe(true)
  expect(await use('compras', 'office')).toBe(true)
})

test('lowering to only view keeps reading and stops writing', async () => {
  const { save, use } = world()

  await save('ana', 'agenda', 'office', 'readWrite')
  expect(await use('agenda', 'office', 'create_event')).toBe(true)
  await save('ana', 'agenda', 'office', 'read')
  expect(await use('agenda', 'office', 'create_event')).toBe(false)
  expect(await use('agenda', 'office')).toBe(true)
})

test('one person can neither give nor take access on another’s Bot or computer', async () => {
  const { store, save, use } = world()

  await save('ana', 'agenda', 'office', 'read')
  for (const [bot, mac] of [
    ['agenda', 'office'],
    ['deBia', 'office'],
    ['agenda', 'bia-mac'],
  ] as const) {
    expect(await save('bia', bot, mac, 'readWrite')).toBe(404)
    expect(await save('bia', bot, mac, 'none')).toBe(404)
  }
  expect(store.rows).toHaveLength(1)
  expect(await use('agenda', 'office')).toBe(true)
})

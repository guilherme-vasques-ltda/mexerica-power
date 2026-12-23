import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { mexericaPluginPlatformConfig } from '@/config/mexerica-plugin-platform'
import { AppError, errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import { buildRegistry, officialRegistry } from './registry'

import type * as dbActual from '@/lib/db'

const byText = (a: string, b: string) => a.localeCompare(b)
const MEMBER = '64b5f1c2e4b0a1d2c3e4f5aa'
const TEAM = '64b5f1c2e4b0a1d2c3e4f501'
const OTHER_TEAM = '64b5f1c2e4b0a1d2c3e4f502'

useDb({
  db: (() => ({
    collection: () => ({ findOne: async () => null }),
  })) as unknown as typeof dbActual.db,
})
useIdentity({
  authenticateToken: async (token: string) =>
    token === 'member'
      ? ({
          user: { id: MEMBER, email: 'member@example.com', name: 'Member' },
          sessionId: 'session-1',
        } as never)
      : null,
  getTeamMembership: async (_userId: string, teamId: string) =>
    teamId === TEAM ? ({ role: 'member', team: { _id: teamId } } as never) : null,
})

const { createPlatformRoutes } = await import('./routes')
const { createPluginRoutes } = await import('../routes')

const FLAG = 'MEXERICA_PLUGIN_PLATFORM'
const CATALOG_FLAG = 'MEXERICA_PLUGIN_CATALOG'
const saved = [FLAG, CATALOG_FLAG].map((name) => [name, process.env[name]] as const)

beforeEach(() => {
  delete process.env[FLAG]
  delete process.env[CATALOG_FLAG]
})
afterEach(() => {
  for (const [name, value] of saved)
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
})

describe('catalog flag', () => {
  test('unset, the catalog is on and the platform stays off', async () => {
    expect((await get(`/v1/${TEAM}/catalog`)).status).toBe(200)
    expect(mexericaPluginPlatformConfig()).toMatchObject({ enabled: false, catalog: true })
  })

  test('shows the catalog without turning the platform on', async () => {
    process.env[CATALOG_FLAG] = 'true'
    expect((await get(`/v1/${TEAM}/capabilities`)).status).toBe(200)
    expect((await get(`/v1/${TEAM}/catalog`)).status).toBe(200)
    expect((await get(`/v1/${OTHER_TEAM}/catalog`)).status).not.toBe(200)
    expect(mexericaPluginPlatformConfig().enabled).toBe(false)
  })

  test('the platform flag still shows the catalog', () => {
    process.env[FLAG] = 'true'
    expect(mexericaPluginPlatformConfig()).toMatchObject({ enabled: true, catalog: true })
  })
})

const app = () => {
  const root = new Hono()

  root.onError(errorHandler)
  root.route('/mexerica-plugins', createPluginRoutes())

  return root
}

const get = (path: string, token: string | null = 'member') =>
  app().request(`/mexerica-plugins${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  })

describe('platform catalog routes (flags off)', () => {
  beforeEach(() => {
    process.env[CATALOG_FLAG] = 'false'
  })

  test.each(['capabilities', 'catalog'])('%s answers 404 for a member', async (leaf) => {
    expect((await get(`/v1/${TEAM}/${leaf}`)).status).toBe(404)
  })

  test.each(['false', '0', 'no', ''])('platform flag value %p stays off', async (value) => {
    process.env[FLAG] = value
    expect((await get(`/v1/${TEAM}/capabilities`)).status).toBe(404)
  })

  test('with the flag off the routes do not exist for anyone, whatever the session or team', async () => {
    expect((await get(`/v1/${TEAM}/catalog`, null)).status).toBe(404)
    expect((await get(`/v1/${OTHER_TEAM}/catalog`)).status).toBe(404)
    expect((await get(`/v1/not-an-id/capabilities`)).status).toBe(404)
  })
})

describe('platform catalog routes (flag on)', () => {
  beforeEach(() => {
    process.env[FLAG] = 'true'
  })

  test('capabilities announce the platform version', async () => {
    const res = await get(`/v1/${TEAM}/capabilities`)

    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ platform: { version: 1, apiVersion: 1 } })
  })

  test('the catalog lists the official plugins without entry, permissions or secrets', async () => {
    const res = await get(`/v1/${TEAM}/catalog`)
    const body = (await res.json()) as { version: number; plugins: Record<string, unknown>[] }

    expect(res.status).toBe(200)
    expect(body.version).toBe(1)
    expect(body.plugins.map((p) => String(p.id)).sort(byText)).toEqual(
      officialRegistry()
        .entries.map((e) => e.id)
        .sort(byText),
    )
    for (const plugin of body.plugins) {
      expect(Object.keys(plugin).sort(byText)).toEqual(
        ['description', 'id', 'kind', 'name', 'origin', 'state', 'version'].sort(byText),
      )
    }
    expect(JSON.stringify(body)).not.toMatch(/entry|permissions|token|secret|apiKey/i)
  })

  test('a team the person is not in answers 403', async () => {
    expect((await get(`/v1/${OTHER_TEAM}/catalog`)).status).toBe(403)
    expect((await get(`/v1/${OTHER_TEAM}/capabilities`)).status).toBe(403)
  })

  test('no token answers 401', async () => {
    expect((await get(`/v1/${TEAM}/catalog`, null)).status).toBe(401)
  })

  test('only GET exists', async () => {
    const res = await app().request(`/mexerica-plugins/v1/${TEAM}/catalog`, {
      method: 'POST',
      headers: { authorization: 'Bearer member', 'content-type': 'application/json' },
      body: '{}',
    })

    expect(res.status).not.toBe(200)
  })

  test('the old route is untouched: POST /:teamId still needs a person and JSON', async () => {
    const res = await app().request(`/mexerica-plugins/${TEAM}`, {
      method: 'POST',
      headers: { authorization: 'Bearer member', 'content-type': 'text/plain' },
      body: 'x',
    })

    expect(res.status).toBe(400)
  })
})

type Caller = { userId: string; sessionId?: string; cliToken?: unknown; agentRun?: unknown }

describe('platform routes without the real guards', () => {
  const build = (enabled: boolean, caller: object) => {
    const root = new Hono()

    root.onError(errorHandler)
    root.route(
      '/v1',
      createPlatformRoutes<Caller>(
        {
          person: (auth) => {
            if (!auth.sessionId || auth.cliToken || auth.agentRun) {
              throw new AppError(403, 'session_required', 'x')
            }
          },
          guards: [
            async (c, next) => {
              for (const [k, v] of Object.entries({ userId: 'u', ...caller })) c.set(k, v)
              await next()
            },
          ],
        },
        {
          enabled: () => enabled,
          registry: () => buildRegistry([{ id: 'bad' }, ...officialRegistry().entries.slice(0, 1)]),
        },
      ),
    )

    return root
  }

  test('a CLI token or agent run is refused', async () => {
    const res = await build(true, { sessionId: 's', agentRun: true }).request('/v1/t/catalog')

    expect(res.status).toBe(403)
  })

  test('a broken registry entry never reaches the response', async () => {
    const res = await build(true, { sessionId: 's' }).request('/v1/t/catalog')
    const body = (await res.json()) as { plugins: unknown[] }

    expect(body.plugins).toHaveLength(1)
  })
})

import { readdirSync } from 'node:fs'

import { describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'

import declared from './reserved-access.json'
import routeAccess from './route-access.json'

import type * as dbActual from '@/lib/db'

/**
 * What each route does about the conversations reserved from an agent (MEP-1574). Every signed-in route
 * is in reserved-access.json exactly once, so a new one fails here until someone has decided:
 *
 * - `refuses`: an agent's credential does not get in;
 * - `target`: it acts on one conversation, or something of one, and checks it once resolved;
 * - `list`: it chooses conversations by itself, and leaves the reserved ones out in the query;
 * - `none`: it reads and writes nothing of a conversation.
 *
 * This proves the declaration exists and that an agent's request meets the boundary (`asAgent`) on every
 * route that lets it in. That a surface keeps what it declares is reserved-boundary.mongo.test.ts's job.
 */
const USER = '64b5f1c2e4b0a1d2c3e4f5aa'
const ID = '64b5f1c2e4b0a1d2c3e4f501'
let met = 0
let hide: string[] = []

const nothing: unknown = new Proxy(
  {},
  {
    get: (_target, name) => {
      if (name === 'then') return undefined
      if (name === 'toArray') return async () => []
      if (name === 'next') return async () => null
      if (name === Symbol.asyncIterator) return async function* none() {}

      return () => nothing
    },
  },
)
const empty = new Proxy(
  {},
  {
    get: (_target, name) => {
      if (name === 'then') return undefined
      if (name === 'find' || name === 'aggregate') return () => nothing
      if (name === 'countDocuments') return async () => 0

      return async () => null
    },
  },
)

useDb({ db: (() => ({ collection: () => empty })) as unknown as typeof dbActual.db })
useIdentity({
  authenticateToken: async (token: string) =>
    token === 'run' || token === 'person'
      ? ({
          user: { id: USER, email: 'person@example.com', name: 'Person' },
          ...(token === 'run' ? { agentRun: true, runSessionId: 'own' } : { sessionId: 'sign-in' }),
        } as never)
      : null,
  getTeamMembership: async () => ({ role: 'ADMINISTRATOR' }) as never,
})
useReservedBoundary({
  teamsOf: async () => [],
  reservedViewFor: async () => {
    met++

    return { hide, roots: [] }
  },
  reservedRootOf: async (sessionId: string) => (hide.includes(sessionId) ? 'reserved' : null),
  observerMayReach: async (observer: string | null, target: string) =>
    observer === null || !hide.includes(target),
  sameBoundary: async (a: string, b: string) => hide.includes(a) === hide.includes(b),
})

for (const file of readdirSync(new URL('../lib/test/doubles', import.meta.url))) {
  await import(`@/lib/test/doubles/${file}`)
}

const { app } = await import('@/index-app')
const { skybergaEnabled } = await import('@/mexerica/skyberga/legacy')
const { toolsForContext } = await import('@/routes/mcp/tools')

const served = Object.entries(routeAccess)
  .filter(([, access]) => access !== 'public' && access !== 'bridge')
  .map(([key]) => key)
const off = (key: string) => !skybergaEnabled() && key.includes(' /teams/:teamId/skyberga/')
const { mcp, ...routes } = declared

// Routes that read the body before they look at who calls: a valid one, so the answer is the refusal.
const PERMISSIONS = 'POST /teams/:teamId/mexerica-home/automation-permissions/:triggerId'
const bodies: Record<string, object> = {
  [PERMISSIONS]: { kind: 'open_site', target: 'https://example.com' },
  [`${PERMISSIONS}/rehearse`]: { requestId: '3f0c2a52-6f0e-4c1b-9d59-0a4f5b8f7c11' },
}

function concrete(path: string): string {
  return path
    .replace(/:file\{[^}]*\}\}/, '0a')
    .replace(/:version\{[^}]*\}\}/, '0123456789ab')
    .replace(/:\w+(\{[^}]*\})?\??/g, ID)
    .replace(/\*/g, 'x')
}

async function ask(key: string, bearer: string) {
  const [method, path] = key.split(' ') as [string, string]

  met = 0
  const { status } = await app.request(concrete(path), {
    method,
    headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
    ...(method === 'GET' ? {} : { body: JSON.stringify(bodies[key] ?? {}) }),
  })

  return { status, met }
}

describe('what each route does about a reserved conversation', () => {
  test('every signed-in route is declared once, and nothing else is', () => {
    const all = Object.values(routes).flat()

    expect(served.filter((key) => !all.includes(key))).toEqual([])
    expect(all.filter((key) => !served.includes(key))).toEqual([])
    expect(all.filter((key, index) => all.indexOf(key) !== index)).toEqual([])
  })

  test('a run cannot read a Berga request by id and origin', async () => {
    const response = await app.request(
      `/teams/${ID}/berga/requests/${'a'.repeat(64)}?origin=${ID}`,
      { headers: { authorization: 'Bearer run' } },
    )

    expect(response.status).toBe(403)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await response.json()).toMatchObject({ error: { code: 'berga_sign_in_required' } })
  })

  test('every MCP tool is declared once, and nothing else is', () => {
    const tools = Object.keys(toolsForContext({ userId: USER, agentRun: true } as never))
    const all = Object.values(mcp).flat()

    expect(new Set(all)).toEqual(new Set(tools))
    expect(all).toHaveLength(tools.length)
  })

  test('a route that refuses agents does', async () => {
    const answered: string[] = []

    hide = []
    for (const key of routes.refuses.filter((one) => !off(one))) {
      const { status } = await ask(key, 'run')

      if (![401, 403, 404].includes(status)) answered.push(`${key} → ${String(status)}`)
    }
    expect(answered).toEqual([])
  }, 60_000)

  test('a route that lets an agent in passes it through the boundary first', async () => {
    const around: string[] = []

    hide = []
    for (const key of [...routes.target, ...routes.list, ...routes.none].filter((one) => !off(one)))
      if ((await ask(key, 'run')).met === 0) around.push(key)
    expect(around).toEqual([])
  }, 60_000)

  test('a person never meets it', async () => {
    const stopped: string[] = []

    hide = []
    for (const key of [...routes.target, ...routes.list])
      if ((await ask(key, 'person')).met !== 0) stopped.push(key)
    expect(stopped).toEqual([])
  }, 60_000)

  test('a route whose path names a conversation does not open a reserved one', async () => {
    const opened: string[] = []

    hide = [ID]
    for (const key of routes.target.filter((one) => one.includes(':sessionId'))) {
      const { status } = await ask(key, 'run')

      if (status < 400) opened.push(`${key} → ${String(status)}`)
    }
    expect(opened).toEqual([])
  }, 60_000)
})

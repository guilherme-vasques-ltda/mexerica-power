import { readdirSync } from 'node:fs'

import { describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import type * as dbActual from '@/lib/db'

/**
 * The team's chat apps and database connections are managed by a team admin, in the app: an
 * agent token or an agent run reads and uses them only. These go through the real app and auth
 * middleware, so a write route added later fails here.
 */
const TEAM = '64b5f1c2e4b0a1d2c3e4f501'
const user = { id: '64b5f1c2e4b0a1d2c3e4f5ab', email: 'ada@example.com', name: 'Ada' }

const signedIn: Record<string, Record<string, unknown>> = {
  agent: { cliToken: { id: 'k1', kind: 'agent', name: 'Deploy' } },
  run: { agentRun: true },
  personal: { cliToken: { id: 'k2', kind: 'personal', name: 'Laptop' } },
}

useDb({
  db: (() => ({
    collection: () => ({ findOne: () => Promise.resolve(null) }),
  })) as unknown as typeof dbActual.db,
})
useIdentity({
  authenticateToken: (token: string) =>
    Promise.resolve(token in signedIn ? { user, ...signedIn[token] } : null),
  getTeamMembership: () => Promise.resolve(null),
})

for (const file of readdirSync(new URL('../lib/test/doubles', import.meta.url))) {
  await import(`@/lib/test/doubles/${file}`)
}

const { app } = await import('@/index-app')

const routes = [
  ...new Set(
    app.routes
      .filter((r) => /^\/teams\/:teamId\/(database-connections|\w+-installations)/u.test(r.path))
      .filter((r) => !r.path.includes('/github-installations') && !r.path.includes('*'))
      .filter((r) => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method))
      .map((r) => `${r.method} ${r.path}`),
  ),
]
/** Reads, queries and the change requests that a person reviews. */
const isOpen = (route: string) =>
  route.startsWith('GET ') || /\/(query|monitoring|changes)(\/|$)/u.test(route)
const managing = routes.filter((route) => !isOpen(route))
const open = routes.filter(isOpen)

const call = async (route: string, token: string) => {
  const [method = '', path = ''] = route.split(' ')
  const res = await app.request(path.replace(':teamId', TEAM).replace(/:[A-Za-z]+/gu, 'x1'), {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(method === 'GET' || method === 'DELETE' ? {} : { body: '{}' }),
  })
  const json = (await res.json().catch(() => ({}))) as { error?: { code?: string } }

  return { status: res.status, code: json.error?.code }
}

const refused = { status: 403, code: 'cli_token_forbidden' }

describe('agent tokens and runs leave the team’s chat apps and databases to its admins', () => {
  test('the app serves them', () => {
    for (const kind of ['database-connections', 'slack-', 'lark-', 'discord-'])
      expect(managing.some((route) => route.includes(kind))).toBe(true)
    expect(open.some((route) => route.endsWith('/query/mongodb'))).toBe(true)
  })

  for (const token of ['agent', 'run']) {
    test.each(managing)(`${token}: %s is refused`, async (route) => {
      expect(await call(route, token)).toEqual(refused)
    })

    test.each(open)(`${token}: %s stays open`, async (route) => {
      expect((await call(route, token)).code).not.toBe('cli_token_forbidden')
    })
  }

  test.each(managing)('a personal token still reaches %s', async (route) => {
    expect((await call(route, 'personal')).code).not.toBe('cli_token_forbidden')
  })
})

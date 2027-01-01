// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readdirSync } from 'node:fs'

import { describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { config } from '@/config'

import declared from './route-access.json'

import type * as dbActual from '@/lib/db'

/**
 * Every route the app serves is declared in route-access.json with who may call
 * it: `public`, any signed-in `user`, a dedicated `bridge` bearer, or a team role.
 * A new route fails here until it is declared, and a declared route fails when
 * its gate no longer matches.
 *
 * Team levels are read off the `requireTeamRole` gates the router matches for
 * the route, so they reflect what is enforced before the handler runs; checks
 * a handler makes on its own are not visible here.
 */
type Access = 'public' | 'user' | 'member' | 'editor' | 'admin' | 'bridge'

const OUTSIDER = '64b5f1c2e4b0a1d2c3e4f5aa'
const ID = '64b5f1c2e4b0a1d2c3e4f501'

// The outsider has no two-factor authentication, so sensitive routes (step-up.ts)
// go straight on to the team check.
useDb({
  db: (() => ({
    collection: () => ({ findOne: async () => null }),
  })) as unknown as typeof dbActual.db,
})
useIdentity({
  authenticateToken: async (token: string) =>
    token === 'outsider'
      ? ({ user: { id: OUTSIDER, email: 'outsider@example.com', name: 'Outsider' } } as never)
      : null,
  getTeamMembership: async () => null,
})

// Route modules capture their middleware when they load. Load every test
// double first, so suites that run after this one can still swap them.
for (const file of readdirSync(new URL('../lib/test/doubles', import.meta.url))) {
  await import(`@/lib/test/doubles/${file}`)
}

const { app } = await import('@/index-app')

const { skybergaEnabled } = await import('@/mexerica/skyberga/legacy')
const table = { ...declared } as Record<string, Access>
const cloudSaleRoutes = [
  'POST /cloud-machines/enroll',
  'POST /cloud-machines/binding',
  'POST /cloud-machines/signal',
  'GET /cloud-sale-simulator/checkout/:token',
  'POST /cloud-sale-simulator/checkout/:token/action',
  'GET /teams/:teamId/mexerica-cloud',
  'POST /teams/:teamId/mexerica-cloud/reserve',
  'POST /teams/:teamId/mexerica-cloud/resume',
  'POST /teams/:teamId/mexerica-cloud/notify-me',
  'DELETE /teams/:teamId/mexerica-cloud/notify-me',
  'GET /teams/:teamId/mexerica-cloud-simulator',
  'POST /teams/:teamId/mexerica-cloud-simulator/market',
]

if (!skybergaEnabled()) {
  for (const key of Object.keys(table)) {
    if (key.includes(' /teams/:teamId/skyberga/')) delete table[key]
  }
}
if (config.mexericaCloudSale.mode !== 'simulated')
  for (const key of cloudSaleRoutes)
    if (config.mexericaCloudSale.mode === 'off' || key.includes('-simulator')) delete table[key]
if (config.mexericaCloudSale.mode !== 'test') delete table['POST /cloud-sale/events']

const endpoints = [
  ...new Set(app.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method} ${r.path}`)),
].sort((a, b) => a.localeCompare(b))

/** A path the route matches: ids for params (regex ones get a matching value). */
function concrete(path: string): string {
  return path
    .replace(/:file\{[^}]*\}\}/, '0a')
    .replace(/:version\{[^}]*\}\}/, '0123456789ab')
    .replace(/:\w+(\{[^}]*\})?\??/g, ID)
    .replace(/\*/g, 'x')
}

type Matched = [[[unknown, unknown], unknown][]]

/** The team level the router's role gates enforce for this route. */
function enforcedTeamLevel(method: string, path: string): Access {
  const [handlers] = app.router.match(method, concrete(path)) as unknown as Matched
  let allowed = ['ADMINISTRATOR', 'EDITOR', 'VIEWER']

  for (const [[handler]] of handlers) {
    const roles = (handler as { teamRoles?: readonly string[] }).teamRoles

    if (roles) allowed = allowed.filter((role) => roles.includes(role))
  }
  if (allowed.includes('VIEWER')) return 'member'

  return allowed.includes('EDITOR') ? 'editor' : 'admin'
}

const split = (key: string) => key.split(' ') as [string, string]
const teamRoutes = endpoints.filter((key) => split(key)[1].startsWith('/teams/:teamId'))
const signedIn = endpoints.filter(
  (key) => table[key] && !['public', 'bridge'].includes(table[key]!),
)

test.each([
  '/teams/:teamId/supabase-integrations/start-oauth',
  '/teams/:teamId/vercel-integrations/start-oauth',
  '/agent-sessions/:sessionId/teams/:teamId/supabase-integrations/:integrationId/execute',
  '/agent-sessions/:sessionId/teams/:teamId/vercel-integrations/:integrationId/execute',
  '/teams/:teamId/mcp-servers',
  '/webhooks/composio',
  '/mexerica-calendly-hooks/:hookId',
])('the app rejects oversized bodies on %s', async (path) => {
  const body = JSON.stringify({ data: 'x'.repeat(1024 * 1024) })
  const response = await app.request(concrete(path), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': String(body.length) },
    body,
  })

  expect(response.status).toBe(413)
  await expect(response.json()).resolves.toMatchObject({ error: { code: 'payload_too_large' } })
})

describe('route access table', () => {
  test.skipIf(config.mexericaCloudSale.mode !== 'off')(
    'the cloud sale routes are absent while the switch is off',
    async () => {
      expect(endpoints.filter((key) => cloudSaleRoutes.includes(key))).toEqual([])
      const responses = await Promise.all([
        app.request('/cloud-machines/enroll', { method: 'POST' }),
        app.request('/cloud-machines/binding', { method: 'POST' }),
        app.request('/cloud-machines/signal', { method: 'POST' }),
        app.request('/cloud-sale-simulator/checkout/missing'),
        app.request('/cloud-sale/events', { method: 'POST' }),
      ])

      expect(responses.map(({ status }) => status)).toEqual([404, 404, 404, 404, 404])
    },
  )

  test('declares every route the app serves, and nothing else', () => {
    const undeclared = endpoints.filter((key) => !(key in table))
    const stale = Object.keys(table).filter((key) => !endpoints.includes(key))

    expect(undeclared).toEqual([])
    expect(stale).toEqual([])
  })

  test('team routes are declared at the level their role gates enforce', () => {
    const mismatched = teamRoutes
      .filter((key) => key in table)
      .map((key) => ({ key, declared: table[key], enforced: enforcedTeamLevel(...split(key)) }))
      .filter((row) => row.declared !== row.enforced)

    expect(mismatched).toEqual([])
  })

  test('every non-public route refuses a request without a token', async () => {
    const absentWhenOff = new Set([
      '/mexerica-bot-bridge/owner/:teamId',
      '/mexerica-mail/v1/:teamId/state',
      '/mexerica-mail/v1/:teamId/activate',
      '/mexerica-mail/v1/:teamId/deactivate',
      '/mexerica-mail/v1/:teamId/follow-ups',
      '/mexerica-mail/v1/:teamId/accounts',
      '/mexerica-mail/v1/:teamId/accounts/gmail',
      '/mexerica-mail/v1/:teamId/accounts/:id',
      '/mexerica-mail/v1/:teamId/sign-in',
      '/mexerica-mail/v1/:teamId/sign-in/complete',
      '/mexerica-mail/v1/:teamId/accounts/:id/sign-in',
      '/mexerica-mail/v1/:teamId/accounts/:id/folders',
      '/mexerica-mail/v1/:teamId/accounts/:id/messages',
      '/mexerica-mail/v1/:teamId/accounts/:id/messages/:messageId',
      '/mexerica-mail/v1/:teamId/accounts/:id/messages/:messageId/attachments/:attachmentId',
      '/mexerica-mail/v1/:teamId/accounts/:id/actions',
      '/mexerica-mail/v1/:teamId/drafts',
      '/mexerica-mail/v1/:teamId/drafts/:id',
      '/mexerica-mail/v1/:teamId/drafts/:id/attachments',
      '/mexerica-mail/v1/:teamId/drafts/:id/attachments/:fileId',
      '/mexerica-mail/v1/:teamId/drafts/:id/reopen',
      '/mexerica-mail/v1/:teamId/drafts/:id/send',
    ])
    const answered: string[] = []

    for (const key of signedIn) {
      const [method, path] = split(key)
      const res = await app.request(concrete(path), { method })

      const expected = absentWhenOff.has(path) ? 404 : 401

      if (res.status !== expected) answered.push(`${key} → ${String(res.status)}`)
    }
    expect(answered).toEqual([])
  })

  test('the dedicated bridge bearer route is unavailable when the bridge is off', async () => {
    const endpoints = Object.keys(table).filter((key) => table[key] === 'bridge')

    for (const key of endpoints) {
      const [method, path] = split(key)

      expect((await app.request(path, { method })).status).toBe(404)
    }
  })

  test('every team route refuses a signed-in user from another team', async () => {
    const answered: string[] = []

    for (const key of teamRoutes) {
      const [method, path] = split(key)
      const res = await app.request(concrete(path), {
        method,
        headers: { Authorization: 'Bearer outsider' },
      })

      if (res.status !== 403) answered.push(`${key} → ${String(res.status)}`)
    }
    expect(answered).toEqual([])
  })
})

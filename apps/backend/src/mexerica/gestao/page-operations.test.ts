import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'

import { OWNER_TOKEN, setup, signedRequest } from './app-test-support'
import { slugOf } from './page-operations'
import { personActionOperations } from './person-actions'

import type { GestaoMe } from './contract'

const TARGET = 'a'.repeat(24)
const VIEWER_TOKEN = 'v'.repeat(43)
const original = config.mexericaPages
const sent: { url: string; body: unknown }[] = []
const enabled = { moderationOperator: 'u-owner', peopleEnabled: true, pagesEnabled: true }
const me = (session = OWNER_TOKEN) => signedRequest('/v1/me', { session })
const capabilitiesOf = async (response: Response) =>
  ((await response.json()) as GestaoMe).capabilities

/** The gateway, answering `status` and `body` to every call. */
const gateway = (status: number, body: unknown) => {
  config.mexericaPages = { url: 'https://pages.example.test', key: 'k' }
  sent.length = 0

  return spyOn(globalThis, 'fetch').mockImplementation(((url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(init.body as string) })

    return Promise.resolve(Response.json(body, { status }))
  }) as never)
}
const find = (address: string, session = OWNER_TOKEN) =>
  signedRequest('/v1/pages/find', { method: 'POST', body: JSON.stringify({ address }), session })
let fetched: ReturnType<typeof gateway> | undefined

afterEach(() => {
  fetched?.mockRestore()
  fetched = undefined
  config.mexericaPages = original
})

describe('published pages at the private entry', () => {
  test('an address is read as people paste it, and only from mexerica.page', () => {
    for (const address of [
      'minha-pagina',
      ' https://Minha-Pagina.mexerica.page/?x=1 ',
      'minha-pagina.mexerica.page',
    ])
      expect(slugOf(address)).toBe('minha-pagina')
    for (const address of ['', 'a b', 'https://a.example.test/', 'https://a.b.mexerica.page/', 1])
      expect(slugOf(address)).toBeNull()
  })

  test('the owner finds whose page it is; the record keeps the account, never the address', async () => {
    const { app, entries } = setup(enabled)

    fetched = gateway(200, {
      result: {
        owner: TARGET,
        visibility: 'link',
        updated: 1798243200,
        suspended: 1,
        suspendedByPages: 0,
        suspendedByReports: 1,
        title: 'T',
      },
    })
    const answer = await app.fetch(find('https://minha-pagina.mexerica.page/'))

    expect(await answer.json()).toEqual({
      page: {
        slug: 'minha-pagina',
        accountId: TARGET,
        visibility: 'link',
        updatedAt: '2026-12-26T00:00:00.000Z',
        suspended: true,
        suspendedByPages: false,
        suspendedByReports: true,
      },
    })
    expect(entries[0]).toMatchObject({
      action: 'pages.find',
      outcome: 'allowed',
      target: { kind: 'account', id: TARGET },
    })
    expect(JSON.stringify(entries)).not.toContain('minha-pagina')
  })

  test('an address nobody has is an empty answer; a server without publishing says so', async () => {
    const { app } = setup(enabled)

    fetched = gateway(409, { error: 'unavailable' })
    expect(await (await app.fetch(find('ninguem'))).json()).toEqual({ page: null })
    config.mexericaPages = null
    expect((await app.fetch(find('ninguem'))).status).toBe(404)
    expect(await capabilitiesOf(await app.fetch(me()))).not.toContain('pages.read')
  })

  test('the configured owner gets both areas, but ordinary owners and either missing grant do not', async () => {
    fetched = gateway(200, { result: {} })
    const allowed = setup(enabled).app
    const offered = await capabilitiesOf(await allowed.fetch(me()))

    expect(offered).toContain('pages.read')
    expect(offered).toContain('moderation.read')
    expect(offered).toContain('people.act')
    expect(offered).not.toContain('publication_review.read')
    for (const flags of [
      { ...enabled, pagesEnabled: false, publicationReview: true },
      { ...enabled, peopleEnabled: false },
      { ...enabled, moderationOperator: undefined },
    ]) {
      const { app } = setup(flags)

      expect(await capabilitiesOf(await app.fetch(me()))).not.toContain('pages.read')
      expect((await app.fetch(find('uma-pagina'))).status).toBe(404)
    }
    expect(sent).toEqual([])
  })

  test('a viewer reads nothing about pages', async () => {
    const { app } = setup({
      ...enabled,
      sessions: { [VIEWER_TOKEN]: { id: 's2', userId: 'u-viewer', passkeyAt: new Date() } },
      grants: { 'u-viewer': { id: 'op-viewer', userId: 'u-viewer', role: 'viewer' } },
    })

    fetched = gateway(200, { result: {} })
    expect((await app.fetch(find('ninguem', VIEWER_TOKEN))).status).toBe(403)
    expect(
      (await app.fetch(signedRequest('/v1/pages/report', { session: VIEWER_TOKEN }))).status,
    ).toBe(403)
    expect(sent).toEqual([])
  })

  test('the month comes in numbers, without the accounts', async () => {
    const { app } = setup(enabled)

    fetched = gateway(200, {
      result: {
        month: '2026-12',
        totals: { created: 2, owner: TARGET },
        largest: [{ owner: TARGET }],
      },
    })
    const answer = await app.fetch(signedRequest('/v1/pages/report', { session: OWNER_TOKEN }))

    expect(await answer.json()).toEqual({ month: '2026-12', totals: { created: 2 } })
  })
})

test('each successful confirmation maps to one scoped write; no legacy write is used', async () => {
  const capabilities = ['pages.read', 'moderation.decide']

  for (const [action, source, suspended] of [
    ['suspend-pages', 'pages', true],
    ['restore-pages', 'pages', false],
    ['restore-reported-pages', 'reports', false],
  ] as const) {
    fetched?.mockRestore()
    fetched = gateway(200, { result: { owner: TARGET } })
    const operation = personActionOperations({
      take: () => Promise.resolve({ action, targetId: TARGET }),
      guard: () => Promise.resolve(null),
    })['POST /v1/people/actions/confirm']!
    const result = await operation.run({
      decision: { operator: { userId: 'u-owner' }, session: { id: 's1' }, capabilities },
      body: {},
      now: new Date(),
      origin: '',
      record: () => Promise.resolve(true),
    } as never)

    expect(result.changed).toBe(true)
    expect(sent).toEqual([
      {
        url: 'https://pages.example.test/v1/setSuspension',
        body: { owner: TARGET, source, suspended },
      },
    ])
  }
})

test('pages actions need their own grant at confirmation, a passkey, and the audit record first', async () => {
  const recorded: string[] = []
  const confirm = (
    action: 'suspend-pages' | 'restore-reported-pages' | null,
    capabilities: string[],
  ) =>
    personActionOperations({
      take: () => Promise.resolve(action ? { action, targetId: TARGET } : null),
      guard: () => Promise.resolve(null),
    })['POST /v1/people/actions/confirm']!.run({
      decision: { operator: { userId: 'u-owner' }, session: { id: 's1' }, capabilities },
      body: {},
      now: new Date(),
      origin: '',
      record: (entry: { action: string }) => {
        recorded.push(`${entry.action} after ${sent.length} calls`)

        // Stops here: what follows reads the database.
        return Promise.resolve(false)
      },
    } as never)

  fetched = gateway(200, { result: {} })
  expect((await confirm(null, ['pages.read'])).status).toBe(409)
  expect((await confirm('suspend-pages', [])).status).toBe(409)
  expect((await confirm('restore-reported-pages', ['pages.read'])).status).toBe(409)
  expect(recorded).toEqual([])
  expect((await confirm('suspend-pages', ['pages.read'])).status).toBe(503)
  expect(
    (await confirm('restore-reported-pages', ['pages.read', 'moderation.decide'])).status,
  ).toBe(503)
  expect(recorded).toEqual([
    'people.suspend-pages after 0 calls',
    'people.restore-reported-pages after 0 calls',
  ])
  expect(sent).toEqual([])
})

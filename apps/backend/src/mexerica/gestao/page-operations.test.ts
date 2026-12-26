import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'

import { OWNER_TOKEN, setup, signedRequest } from './app-test-support'
import { slugOf } from './page-operations'
import { personActionOperations } from './person-actions'

const TARGET = 'a'.repeat(24)
const VIEWER_TOKEN = 'v'.repeat(43)
const original = config.mexericaPages
const sent: { url: string; body: unknown }[] = []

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
    const { app, entries } = setup()

    fetched = gateway(200, {
      result: { owner: TARGET, visibility: 'link', updated: 1798243200, suspended: 0, title: 'T' },
    })
    const answer = await app.fetch(find('https://minha-pagina.mexerica.page/'))

    expect(await answer.json()).toEqual({
      page: {
        slug: 'minha-pagina',
        accountId: TARGET,
        visibility: 'link',
        updatedAt: '2026-12-26T00:00:00.000Z',
        suspended: false,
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
    const { app } = setup()

    fetched = gateway(409, { error: 'unavailable' })
    expect(await (await app.fetch(find('ninguem'))).json()).toEqual({ page: null })
    config.mexericaPages = null
    expect((await app.fetch(find('ninguem'))).status).toBe(409)
  })

  test('a viewer reads nothing about pages', async () => {
    const { app } = setup({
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
    const { app } = setup()

    fetched = gateway(200, {
      result: { month: '2026-12', totals: { created: 2 }, largest: [{ owner: TARGET }] },
    })
    const answer = await app.fetch(signedRequest('/v1/pages/report', { session: OWNER_TOKEN }))

    expect(await answer.json()).toEqual({ month: '2026-12', totals: { created: 2 } })
  })
})

test('a page is only suspended after the passkey, and on record first', async () => {
  const recorded: string[] = []
  const confirm = (confirmed: boolean) =>
    personActionOperations({
      take: () => Promise.resolve(confirmed ? { action: 'suspend-pages', targetId: TARGET } : null),
      guard: () => Promise.resolve(null),
    })['POST /v1/people/actions/confirm']!.run({
      decision: { operator: { userId: 'u-owner' }, session: { id: 's1' } },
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
  expect((await confirm(false)).status).toBe(409)
  expect(recorded).toEqual([])
  expect((await confirm(true)).status).toBe(503)
  expect(recorded).toEqual(['people.suspend-pages after 0 calls'])
  expect(sent).toEqual([])
})

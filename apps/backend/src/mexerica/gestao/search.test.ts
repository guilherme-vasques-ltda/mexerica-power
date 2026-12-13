import { describe, expect, test } from 'bun:test'

import { NOW, OWNER_TOKEN, setup, signedRequest } from './app-test-support'
import { termHmacFor } from './operations'

import type { GestaoAccountRow } from './accounts'
import type { GestaoOverview } from './overview'

const ROW: GestaoAccountRow = {
  id: '64b5f1c2e4b0a1d2c3e4f5ab',
  email: 'a•••@e•••.com',
  name: 'A. S.',
  createdAt: NOW.toISOString(),
  signInMethods: ['google'],
  teamCount: 1,
  lastUseAt: null,
  deletion: null,
}
const OVERVIEW = { generatedAt: NOW.toISOString(), timezone: 'UTC' } as GestaoOverview
const listed: unknown[] = []
const data = {
  overview: () => Promise.resolve(OVERVIEW),
  list: (options: unknown) => {
    listed.push(options)

    return Promise.resolve({ accounts: [ROW], total: 1, nextCursor: null })
  },
  find: (by: { email: string } | { id: string }) =>
    Promise.resolve('email' in by && by.email === 'ana.silva@example.com' ? ROW : null),
}
const post = (path: string, body: unknown, session = OWNER_TOKEN) =>
  signedRequest(path, { method: 'POST', body: JSON.stringify(body), session })

describe('totals and accounts', () => {
  test('the overview and the list answer an operator, each recorded', async () => {
    const { app, entries } = setup({ data })

    expect(
      await (await app.fetch(signedRequest('/v1/overview', { session: OWNER_TOKEN }))).json(),
    ).toEqual(OVERVIEW)
    const page = await app.fetch(
      post('/v1/accounts/list', { limit: 10, createdFrom: '2099-01-01' }),
    )

    expect(await page.json()).toEqual({ accounts: [ROW], total: 1, nextCursor: null })
    expect(listed.at(-1)).toMatchObject({
      limit: 10,
      filter: { createdFrom: new Date('2099-01-01') },
    })
    expect(entries.map((entry) => [entry.action, entry.outcome])).toEqual([
      ['overview.read', 'allowed'],
      ['accounts.list', 'allowed'],
    ])
  })

  test('a bad limit, cursor or date answers 400 and is recorded, never 500', async () => {
    const { app, entries } = setup({ data })

    for (const body of [
      { limit: 0 },
      { limit: 101 },
      { limit: 1.5 },
      { limit: '10' },
      { cursor: 'not-a-cursor' },
      { cursor: 12 },
      { createdFrom: 'yesterday' },
      { createdTo: '2099-13-45' },
    ]) {
      const response = await app.fetch(post('/v1/accounts/list', body))

      expect(response.status).toBe(400)
    }
    expect(
      entries.every((entry) => entry.outcome === 'refused' && entry.reason === 'bad-request'),
    ).toBe(true)
  })

  test('a search keeps only an HMAC of the term, and the account found as the target', async () => {
    const { app, entries } = setup({ data })
    const hit = await app.fetch(post('/v1/accounts/find', { email: 'ana.silva@example.com' }))
    const miss = await app.fetch(post('/v1/accounts/find', { email: 'nobody@example.com' }))

    expect(await hit.json()).toEqual({ account: ROW })
    expect(await miss.json()).toEqual({ account: null })
    expect(entries[0]).toMatchObject({
      action: 'accounts.find',
      target: { kind: 'account', id: ROW.id },
    })
    expect(entries[1]?.target).toBeUndefined()
    expect(entries[0]?.termHmac).toMatch(/^[0-9a-f]{64}$/)
    expect(entries[0]?.termHmac).not.toBe(entries[1]?.termHmac)
    expect(JSON.stringify(entries)).not.toContain('example.com')
    expect(JSON.stringify(entries)).not.toContain('ana.silva')
  })

  test('the same term gives the same HMAC; another key gives another', () => {
    const one = termHmacFor(Buffer.alloc(32, 1))
    const two = termHmacFor(Buffer.alloc(32, 2))

    expect(one('Ana@Example.com ')).toBe(one('ana@example.com'))
    expect(one('ana@example.com')).not.toBe(two('ana@example.com'))
  })

  test('an empty or oversized term is refused', async () => {
    const { app } = setup({ data })

    for (const body of [{}, { email: '' }, { email: '   ' }, { email: 'x'.repeat(255) }, { id: 7 }])
      expect((await app.fetch(post('/v1/accounts/find', body))).status).toBe(400)
  })

  test('searches have their own limit per operator, apart from reads', async () => {
    const { app, entries } = setup({ data, searchesPer10Minutes: 2 })
    const statuses = []

    for (let i = 0; i < 3; i++)
      statuses.push((await app.fetch(post('/v1/accounts/find', { email: 'a@example.com' }))).status)
    expect(statuses).toEqual([200, 200, 429])
    expect((await app.fetch(signedRequest('/v1/overview', { session: OWNER_TOKEN }))).status).toBe(
      200,
    )
    expect(entries.find((entry) => entry.reason === 'rate-limited')).toBeDefined()
  })

  test('without the capability, the search is refused on every request', async () => {
    const { app } = setup({
      data,
      grants: { 'u-owner': { id: 'op-x', userId: 'u-owner', role: 'unknown' as never } },
    })

    expect((await app.fetch(post('/v1/accounts/find', { email: 'a@example.com' }))).status).toBe(
      403,
    )
    expect((await app.fetch(signedRequest('/v1/overview', { session: OWNER_TOKEN }))).status).toBe(
      403,
    )
  })

  test('nothing found leaves when the search cannot be recorded', async () => {
    const { app } = setup({ data, recordFails: true })
    const response = await app.fetch(post('/v1/accounts/find', { email: 'ana.silva@example.com' }))

    expect(response.status).toBe(503)
    expect(JSON.stringify(await response.json())).not.toContain(ROW.id)
  })
})

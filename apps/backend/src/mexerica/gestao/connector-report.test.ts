import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { NOW, OWNER_TOKEN, setup, signedRequest } from './app-test-support'
import { accountCodeFor } from './connector-report'

const KEY = randomBytes(32)
const PERSON = '64b5f1c2e4b0a1d2c3e4f5ab'
const post = (body: unknown, session: string | undefined = OWNER_TOKEN) =>
  signedRequest('/v1/connectors/read', { method: 'POST', body: JSON.stringify(body), session })

function entry(options: Parameters<typeof setup>[0] = {}) {
  const asked: unknown[] = []
  const data = {
    connectors: (days: number, now: Date, code: ((id: string) => string) | null) => {
      asked.push([days, now, code?.(PERSON) ?? null])

      return Promise.resolve({ days })
    },
  }

  return { asked, ...setup({ ...options, data: data as never }) }
}

describe('who reads the connector report', () => {
  test('the owner, for a listed period, recorded without a target', async () => {
    const { app, asked, entries } = entry()

    expect(await (await app.fetch(post({ days: 7 }))).json()).toEqual({ days: 7 })
    expect((await app.fetch(post({}))).status).toBe(200)
    expect(asked).toEqual([
      [7, NOW, null],
      [30, NOW, null],
    ])
    expect(entries[0]).toMatchObject({ action: 'connectors.read', outcome: 'allowed' })
    expect(entries[0]).not.toHaveProperty('target')
  })

  test('a viewer, no session and a period off the list are refused', async () => {
    const viewer = entry({
      grants: { 'u-owner': { id: 'op-v', userId: 'u-owner', role: 'viewer' } },
    })

    expect((await viewer.app.fetch(post({ days: 7 }))).status).toBe(403)
    const { app, asked } = entry()

    expect((await app.fetch(post({ days: 7 }, 'x'.repeat(43)))).status).toBe(401)
    for (const days of [1, 365, '30', null, { $gt: 0 }])
      expect((await app.fetch(post({ days }))).status).toBe(days === null ? 200 : 400)
    expect([...viewer.asked, ...asked]).toHaveLength(1)
  })

  test('codes need the key kept apart, never the channel key', async () => {
    const { app, asked } = entry({
      settings: {
        origin: 'https://panel.example.test',
        channelKeys: [(await import('./app-test-support')).KEY],
        termKey: KEY,
      } as never,
    })

    await app.fetch(post({ days: 7 }))
    expect(asked).toEqual([[7, NOW, accountCodeFor(KEY)(PERSON)]])
  })
})

describe('an account code', () => {
  test('is stable under one key, different under another, and does not show the id', () => {
    const code = accountCodeFor(KEY)

    expect(code(PERSON)).toBe(accountCodeFor(KEY)(PERSON.toUpperCase()))
    expect(code(PERSON)).toMatch(/^c-[0-9a-f]{16}$/)
    expect(code(PERSON)).not.toBe(accountCodeFor(randomBytes(32))(PERSON))
    expect(code(PERSON)).not.toContain(PERSON.slice(0, 8))
  })
})

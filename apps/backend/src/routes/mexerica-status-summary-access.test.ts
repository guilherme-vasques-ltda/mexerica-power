// /mexerica-home/status-summary through the real app and team auth: a member reads it, a
// person outside the team is refused.
import { describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

const TEAM = '64b5f1c2e4b0a1d2c3e4f5a6'
const ANA = '62e6289482f5f9d9408f1a79'
let member = true

const empty = {
  find: () => ({ limit: () => ({ toArray: () => Promise.resolve([]) }) }),
  countDocuments: () => Promise.resolve(0),
  aggregate: () => ({
    toArray: () => Promise.resolve([]),
    map: () => ({ toArray: () => Promise.resolve([]) }),
  }),
}

useDb({ db: () => ({ collection: () => empty }) })
useIdentity({
  authenticateToken: () =>
    Promise.resolve({ user: { id: ANA, email: 'ana@example.com', name: 'Ana' } } as never),
  getTeamMembership: () =>
    Promise.resolve(member ? ({ role: 'VIEWER', team: { id: TEAM } } as never) : null),
  getTeamMembers: () => Promise.resolve([] as never),
})

const { app } = await import('@/index-app')
const get = () =>
  app.request(`/teams/${TEAM}/mexerica-home/status-summary`, {
    headers: { Authorization: 'Bearer session' },
  })

describe('/mexerica-home/status-summary', () => {
  test('a member gets the summary shape', async () => {
    member = true
    const res = await get()

    expect(res.status).toBe(200)

    const body = (await res.json()) as { windowDays: number; asOf: string; facts: object }

    expect(body.windowDays).toBe(7)
    expect(Number.isNaN(Date.parse(body.asOf))).toBe(false)
    expect(typeof body.facts).toBe('object')
  })

  test('a person outside the team is refused', async () => {
    member = false

    expect([403, 404]).toContain((await get()).status)
  })
})

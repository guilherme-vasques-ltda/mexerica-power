// /mexerica-home/status-summary through the real app and team auth: a member signed in to
// the app reads it; a person outside the team, an agent run and a CLI token are refused.
import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'

const TEAM = '64b5f1c2e4b0a1d2c3e4f5a6'
const ANA = '62e6289482f5f9d9408f1a79'
let member = true

const empty = {
  findOne: () =>
    Promise.resolve({
      _id: new ObjectId(),
      userId: ANA,
      kind: 'personal',
      createdAt: new Date(),
      lastUsedAt: new Date(),
    }),
  updateOne: () => Promise.resolve({ modifiedCount: 1 }),
  find: () => ({ limit: () => ({ toArray: () => Promise.resolve([]) }) }),
  countDocuments: () => Promise.resolve(0),
  aggregate: () => ({
    toArray: () => Promise.resolve([]),
    map: () => ({ toArray: () => Promise.resolve([]) }),
  }),
}

useDb({ db: () => ({ collection: () => empty }) })
useReservedBoundary(noReservedBots)
useIdentity({
  authenticateToken: (token: string) =>
    Promise.resolve({
      user: { id: ANA, email: 'ana@example.com', name: 'Ana' },
      sessionId: 'session-demo',
      ...(token === 'run' ? { agentRun: true } : {}),
    } as never),
  getNuphosUserForCredential: () =>
    Promise.resolve({ id: ANA, email: 'ana@example.com', name: 'Ana' } as never),
  getTeamMembership: () =>
    Promise.resolve(member ? ({ role: 'VIEWER', team: { id: TEAM } } as never) : null),
  getTeamMembers: () => Promise.resolve([] as never),
})

const { app } = await import('@/index-app')
const { CLI_TOKEN_PREFIX: CLI_PREFIX } = await import('@/lib/identity/cli-tokens')
const get = (token = 'session') =>
  app.request(`/teams/${TEAM}/mexerica-home/status-summary`, {
    headers: { Authorization: `Bearer ${token}` },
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
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
  })

  test('an agent run token is refused', async () => {
    member = true

    expect([403, 404]).toContain((await get('run')).status)
  })

  test('a CLI token is refused', async () => {
    member = true

    expect([403, 404]).toContain((await get(`${CLI_PREFIX}demo`)).status)
  })

  test('a person outside the team is refused', async () => {
    member = false

    expect([403, 404]).toContain((await get()).status)
  })
})

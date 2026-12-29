import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'

import { researchToolModuleWith } from '../module'
import { BOT, makerTurn, researchDeps } from '../test-doubles'

import { HOUR, sourceUrl, view } from './model'
import { readManagedSource, refreshSource, sourceAnswer } from './refresh'
import { mongoManagedSources, researchSources } from './store'

import type { ManagedSourceDeps } from './refresh'

const url = 'https://example.test/terms'
const policy = { blockedDomains: [], allowedDomains: [] }

test('uses only public HTTPS without a query or credentials', () => {
  expect(sourceUrl(url, policy)?.href).toBe(url)
  for (const link of [
    'http://example.test/terms',
    'https://127.0.0.1/terms',
    'https://example.test/terms?token=private',
    'https://user:pass@example.test/terms',
    'https://example.test/terms#private',
  ])
    expect(sourceUrl(link, policy)).toBeNull()
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('monitored sources in Mongo', () => {
  const world = researchDeps()
  const teamId = `test-${randomUUID()}`
  const owner = { botId: BOT.sessionId, teamId, userId: BOT.userId }
  let allowed = true
  let tick = Date.parse('2027-02-05T10:00:00Z')
  let status = 200
  let calls = 0
  let largeBody = false
  let text = 'Returns are accepted for 15 days.'
  let duringRead: (() => void) | undefined
  const deps: ManagedSourceDeps = {
    store: mongoManagedSources,
    authorize: async (scope) =>
      allowed &&
      scope.teamId === owner.teamId &&
      scope.botId === owner.botId &&
      scope.userId === owner.userId,
    policy: () => policy,
    now: () => new Date(tick),
    fetch: async () => {
      calls += 1
      duringRead?.()

      if (largeBody)
        return {
          ok: false,
          code: 'websearch_response_too_large',
          reason: 'Response exceeded the configured size',
          status,
          sentNetworkRequest: true,
        }

      return {
        ok: true,
        status,
        contentType: 'text/plain',
        finalUrl: url,
        body: text,
        truncated: false,
      }
    },
  }

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
  })

  afterAll(async () => {
    await researchSources().deleteMany({ teamId })
    await closeDb()
  })

  test('checks a public source, survives a temporary outage and invalidates the copy on refusal', async () => {
    expect(await deps.store.set(owner, null, { url, refreshHours: 2, validHours: 2 })).toBe(true)
    expect(await deps.store.set(owner, null, { url, refreshHours: 2, validHours: 2 })).toBe(false)
    const source = (await readManagedSource(deps, owner))!

    await Promise.all([
      refreshSource(deps, owner, source, true),
      refreshSource(deps, owner, source, true),
    ])
    expect(calls).toBe(1)
    const initial = (await readManagedSource(deps, owner))!

    expect(view(initial)).toMatchObject({ readAt: new Date(tick), attemptedAt: new Date(tick) })
    expect(sourceAnswer(initial, new Date(tick + 2 * HOUR), true)).toBeNull()
    const ctx = makerTurn({ teamId })
    const mod = await researchToolModuleWith(ctx, {
      ...world.deps,
      sources: deps,
      bot: async () => ({ ...BOT, teamId }),
    })
    const read = mod.handlers(ctx).research_read_page!

    expect((await read({})).structuredContent).toMatchObject({
      text,
      sources: [{ readAt: new Date(tick).toISOString() }],
    })
    expect(world.calls).toHaveLength(0)
    status = 503
    tick += 2 * HOUR
    const old = (await refreshSource(deps, owner, initial, false))!

    expect(view(old)).toMatchObject({
      attemptFailed: true,
      attemptedAt: new Date(tick),
      readAt: new Date(tick - 2 * HOUR),
    })
    expect((await read({ url, requireCurrent: true })).isError).toBe(true)
    expect((await read({ url })).structuredContent).toMatchObject({
      text,
      sources: [{ refreshFailed: true }],
    })
    expect(calls).toBe(2)
    status = 200
    text = 'Returns are accepted for 10 days.'
    tick += 2 * HOUR
    expect((await read({ url, requireCurrent: true })).structuredContent).toMatchObject({
      text,
      sources: [{ readAt: new Date(tick).toISOString() }],
    })
    expect(world.calls).toHaveLength(0)
    // The status still revokes a copy when the response body could not be read.
    status = 403
    largeBody = true
    tick += 2 * HOUR
    expect((await read({ url })).isError).toBe(true)
    expect((await deps.store.get(owner))?.copy).toBeUndefined()

    largeBody = false
    status = 200
    tick += 2 * HOUR
    duringRead = () => {
      allowed = false
    }
    expect((await read({ url })).isError).toBe(true)
    expect((await deps.store.get(owner))?.copy).toBeUndefined()
    expect(await readManagedSource(deps, owner)).toBeNull()
    expect(await readManagedSource(deps, { ...owner, userId: 'other' })).toBeNull()
    expect(world.calls).toHaveLength(0)
  })
})

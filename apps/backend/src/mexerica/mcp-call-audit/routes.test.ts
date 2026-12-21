import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import type { McpCallDoc } from './record'

const TEAM = '64b5f1c2e4b0a1d2c3e4f501'
const USER = '64b5f1c2e4b0a1d2c3e4f502'

useIdentity({
  authenticateToken: async (token: string) =>
    token === 'valid-token'
      ? ({ user: { id: USER, email: 'ana@example.com', name: 'Ana' } } as never)
      : null,
  authenticateSession: async (token: string) =>
    token === 'valid-token'
      ? ({ user: { id: USER, email: 'ana@example.com', name: 'Ana' }, sessionId: 's1' } as never)
      : null,
  getTeamMembership: async (_u: string, teamId: string) =>
    teamId === TEAM ? ({ teamId, role: 'member' } as never) : null,
})
const { createMcpCallAuditRoutes, MCP_CALL_MAX_LIMIT } = await import('./routes')
const { requireAuth } = await import('@/middleware/auth')
const { resolveVerifiedTeamId } = await import('@/routes/agent/team-scope')

function doc(n: number, over: Partial<McpCallDoc> = {}): McpCallDoc {
  return {
    _id: ObjectId.createFromTime(1_700_000_000 + n),
    teamId: TEAM,
    serverKind: 'external',
    serverId: 'srv1',
    toolName: 'list_invoices',
    sessionId: 'visible',
    startedAt: new Date(1_700_000_000_000 + n * 1000),
    status: 'ok',
    expiresAt: new Date(),
    ...over,
  }
}

function build(rows: McpCallDoc[], visibleIds = ['visible'], enabled = true, admin = true) {
  const filters: Record<string, unknown>[] = []
  const app = new Hono()

  app.route(
    '/m',
    createMcpCallAuditRoutes({
      enabled: () => enabled,
      readsServerNames: async () => admin,
      authenticate: requireAuth,
      verifyTeamId: resolveVerifiedTeamId,
      findCalls: async (filter, batch) => {
        filters.push(filter)
        const cut = (filter._id as { $lt?: ObjectId } | undefined)?.$lt
        const failuresOnly = Boolean(filter.status)

        return rows
          .filter((r) => !cut || r._id.toHexString() < cut.toHexString())
          .filter((r) => !filter.serverId || r.serverId === filter.serverId)
          .filter((r) => !failuresOnly || r.status !== 'ok')
          .sort((a, b) => b._id.toHexString().localeCompare(a._id.toHexString()))
          .slice(0, batch)
      },
      groupSessions: async () => {
        const by = new Map<
          string,
          { _id: string; total: number; failed: number; durationSum: number; durationCount: number }
        >()

        for (const r of rows) {
          const g = by.get(r.sessionId) ?? {
            _id: r.sessionId,
            total: 0,
            failed: 0,
            durationSum: 0,
            durationCount: 0,
          }

          g.total++
          if (r.status !== 'ok') g.failed++
          if (r.durationMs) {
            g.durationSum += r.durationMs
            g.durationCount++
          }
          by.set(r.sessionId, g)
        }

        return [...by.values()]
      },
      serverLabels: async (_team, ids) =>
        new Map(ids.includes('srv1') ? [['srv1', 'Billing']] : []),
      visibleSessions: async (ids) => new Set(ids.filter((id) => visibleIds.includes(id))),
    }),
  )
  app.onError(errorHandler)

  return { app, filters }
}
const get = (app: Hono, path: string, token = 'valid-token') =>
  app.request(`/m${path}`, { headers: { Authorization: `Bearer ${token}` } })

describe('GET /calls', () => {
  test('needs sign-in and team membership', async () => {
    const { app } = build([])

    expect((await get(app, `/calls?teamId=${TEAM}`, 'bad')).status).toBe(401)
    expect((await get(app, '/calls?teamId=64b5f1c2e4b0a1d2c3e4f999')).status).toBe(403)
  })

  test('hides calls of sessions the reader cannot see, including a hidden Bot', async () => {
    const rows = [
      doc(1),
      doc(2, { sessionId: 'someone-elses-bot', toolName: 'secret_tool' }),
      doc(3),
    ]
    const { app } = build(rows)
    const body = (await (await get(app, `/calls?teamId=${TEAM}`)).json()) as {
      calls: { sessionId: string }[]
    }

    expect(body.calls).toHaveLength(2)
    expect(body.calls.every((c) => c.sessionId === 'visible')).toBe(true)
    expect(JSON.stringify(body)).not.toContain('secret_tool')
  })

  test('pages without leaking hidden rows: full pages, no gaps, no hidden count', async () => {
    const rows = Array.from({ length: 12 }, (_, i) =>
      doc(i + 1, i % 2 ? { sessionId: 'hidden' } : {}),
    )
    const { app } = build(rows)
    const seen: string[] = []
    let cursor = ''

    for (let i = 0; i < 5; i++) {
      const res = (await (await get(app, `/calls?teamId=${TEAM}&limit=2${cursor}`)).json()) as {
        calls: { id: string }[]
        nextCursor: string | null
        total?: number
      }

      expect(res).not.toHaveProperty('total')
      seen.push(...res.calls.map((c) => c.id))
      if (!res.nextCursor) break
      cursor = `&afterId=${res.nextCursor}`
    }
    expect(seen).toHaveLength(6)
    expect(new Set(seen).size).toBe(6)
  })

  test('limit is capped and validated', async () => {
    const { app } = build(Array.from({ length: 150 }, (_, i) => doc(i + 1)))
    const body = (await (await get(app, `/calls?teamId=${TEAM}&limit=9999`)).json()) as {
      calls: unknown[]
    }

    expect(body.calls).toHaveLength(MCP_CALL_MAX_LIMIT)
    expect((await get(app, `/calls?teamId=${TEAM}&limit=abc`)).status).toBe(400)
    expect((await get(app, `/calls?teamId=${TEAM}&afterId=zzz`)).status).toBe(400)
    expect((await get(app, `/calls?teamId=${TEAM}&since=nope`)).status).toBe(400)
  })

  test('filters by server, failures and since', async () => {
    const { app, filters } = build([
      doc(1),
      doc(2, { serverId: 'srv2', status: 'failed', errorClass: 'timeout' }),
    ])
    const byServer = (await (await get(app, `/calls?teamId=${TEAM}&serverId=srv2`)).json()) as {
      calls: unknown[]
    }
    const failures = (await (
      await get(app, `/calls?teamId=${TEAM}&failuresOnly=true&since=2026-01-01T00:00:00Z`)
    ).json()) as {
      calls: { status: string }[]
    }

    expect(byServer.calls).toHaveLength(1)
    expect(failures.calls.map((c) => c.status)).toEqual(['failed'])
    expect(filters.at(-1)).toHaveProperty('startedAt')
    expect(filters.every((f) => f.teamId === TEAM)).toBe(true)
    expect((await get(app, `/calls?teamId=${TEAM}&serverId=a/b`)).status).toBe(400)
  })

  test('returns no stored field outside the allowlist', async () => {
    const dirty = { ...doc(1), arguments: { k: 'SECRET' }, errorText: 'SECRET' } as McpCallDoc
    const { app } = build([dirty])
    const text = await (await get(app, `/calls?teamId=${TEAM}`)).text()

    expect(text).not.toContain('SECRET')
    expect(text).not.toContain('teamId')
  })
})

describe('cursor and availability', () => {
  type Page = { calls: { id: string }[]; nextCursor: string | null }

  test('invisible calls beyond the scan limit never reach the cursor or the page', async () => {
    const hidden = Array.from({ length: 2400 }, (_, i) =>
      doc(i + 100, { sessionId: 'hidden', toolName: 'private_tool' }),
    )
    const shown = [doc(1), doc(2)]
    const { app } = build([...shown, ...hidden])
    const hiddenIds = new Set(hidden.map((r) => r._id.toHexString()))
    const first = (await (await get(app, `/calls?teamId=${TEAM}&limit=2`)).json()) as Page
    const text = JSON.stringify(first)

    expect(first.calls).toHaveLength(0)
    expect(first.nextCursor).toBeNull()
    expect(text).not.toContain('private_tool')
    for (const id of hiddenIds) expect(text).not.toContain(id)
  })

  test('a cursor after visible rows points at a visible one', async () => {
    const hidden = Array.from({ length: 2400 }, (_, i) => doc(i + 100, { sessionId: 'hidden' }))
    const { app } = build([doc(1), doc(2), doc(3), ...hidden], ['visible'])
    const page = (await (
      await get(app, `/calls?teamId=${TEAM}&limit=1&afterId=${hidden[0]!._id.toHexString()}`)
    ).json()) as Page

    for (const row of page.calls)
      expect(hidden.some((h) => h._id.toHexString() === row.id)).toBe(false)
    if (page.nextCursor) expect(page.calls.map((c) => c.id)).toContain(page.nextCursor)
  })

  test('resolves the label on read and shows none for a removed server', async () => {
    const { app } = build([doc(1), doc(2, { serverId: 'gone' })])
    const body = (await (await get(app, `/calls?teamId=${TEAM}`)).json()) as {
      calls: { serverId: string; serverLabel: string | null }[]
    }

    expect(body.calls.find((c) => c.serverId === 'srv1')?.serverLabel).toBe('Billing')
    expect(body.calls.find((c) => c.serverId === 'gone')?.serverLabel).toBeNull()
  })

  test('only an administrator reads server names; anyone else sees none', async () => {
    const { app } = build(
      [doc(1), doc(2, { serverKind: 'native', serverId: 'native-tools' })],
      ['visible'],
      true,
      false,
    )
    const text = await (await get(app, `/calls?teamId=${TEAM}`)).text()
    const body = JSON.parse(text) as { calls: { serverKind: string; serverLabel: string | null }[] }

    expect(text).not.toContain('Billing')
    expect(body.calls.find((c) => c.serverKind === 'external')?.serverLabel).toBeNull()
    expect(body.calls.find((c) => c.serverKind === 'native')?.serverLabel).toBe('Mexerica tools')
  })

  test('with the audit off, both routes answer as absent', async () => {
    const { app } = build([doc(1)], ['visible'], false)

    expect((await get(app, `/calls?teamId=${TEAM}`)).status).toBe(404)
    expect((await get(app, `/summary?teamId=${TEAM}`)).status).toBe(404)
  })
})

describe('GET /summary', () => {
  test('counts only visible sessions and averages only measured durations', async () => {
    const { app } = build([
      doc(1, { durationMs: 100 }),
      doc(2, { status: 'failed', errorClass: 'timeout' }),
      doc(3, { sessionId: 'hidden', status: 'failed', durationMs: 5000 }),
    ])
    const body = await (await get(app, `/summary?teamId=${TEAM}`)).json()

    expect(body).toEqual({ total: 2, failed: 1, avgDurationMs: 100 })
  })

  test('a 0 ms duration does not pull the average down', async () => {
    const { app } = build([doc(1, { durationMs: 100 }), doc(2, { durationMs: 0 })])
    const body = (await (await get(app, `/summary?teamId=${TEAM}`)).json()) as {
      avgDurationMs: number
    }

    expect(body.avgDurationMs).toBe(100)
  })

  test('average is null with nothing measured', async () => {
    const { app } = build([doc(1)])

    expect(
      ((await (await get(app, `/summary?teamId=${TEAM}`)).json()) as { avgDurationMs: unknown })
        .avgDurationMs,
    ).toBeNull()
  })
})

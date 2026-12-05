import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { deviceAppHosts } from './devices'
import { CLAIM_WINDOW_MS, iphoneTransport, LEASE_MS } from './iphone-transport'
import { createDeviceAppsRoutes } from './routes'
import {
  memoryCardStore,
  memoryGrantStore,
  memoryInstallationStore,
  memoryPendingStore,
} from './test-doubles'
import { platformTransport } from './transport'

import type { DeviceAppCall } from './transport'
import type { AuthVariables } from '@/middleware/auth'

const ANA = 'user-ana'
const BIA = 'user-bia'
const OPS = {
  calendar: ['status', 'list_events', 'create_event', 'not_an_op'],
  notes: ['search_notes'],
  location: ['current_location'],
}

type Caller = { userId?: string; cliToken?: boolean; agentRun?: boolean; session?: boolean }
type Server = Hono<{ Variables: AuthVariables }>

function world(enabled = true) {
  let clock = 1_000_000
  const installations = memoryInstallationStore()
  const pending = memoryPendingStore()
  const grants = memoryGrantStore()
  const now = () => new Date(clock)
  const advance = (ms: number) => {
    clock += ms
  }
  const server = (caller: Caller = {}): Server => {
    const root = new Hono<{ Variables: AuthVariables }>()

    root.onError(errorHandler)
    root.use('*', async (c, next) => {
      c.set('userId', caller.userId ?? ANA)
      if (caller.session !== false && !caller.cliToken && !caller.agentRun)
        c.set('sessionId', 'app')
      if (caller.cliToken) c.set('cliToken', { id: 't', kind: 'agent' } as never)
      if (caller.agentRun) c.set('agentRun', true)
      await next()
    })
    root.route(
      '/',
      createDeviceAppsRoutes({
        settings: () => ({ enabled }),
        ready: [],
        store: () => grants,
        hosts: () => Promise.resolve([]),
        cards: memoryCardStore,
        ownBot: () => Promise.resolve(null),
        now,
        installations: () => installations,
        pending: () => pending,
        sleep: (ms) => {
          advance(ms)

          return Promise.resolve()
        },
        pollMs: 1000,
      }),
    )

    return root
  }

  return { installations, pending, grants, now, advance, server }
}

const json = (method: string, body: unknown) => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

async function register(root: Server, extra: Record<string, unknown> = {}) {
  const res = await root.request(
    '/mexerica-device-apps/installations',
    json('POST', { label: 'iPhone', platform: 'ios', operations: OPS, ...extra }),
  )

  return {
    status: res.status,
    body: (await res.json().catch(() => null)) as Record<string, unknown>,
  }
}

let seq = 0
const call = (op = 'list_events', app: DeviceAppCall['app'] = 'calendar'): DeviceAppCall => {
  seq += 1

  return {
    id: `call-${String(seq)}`,
    session: 'bot-1',
    turn: 'turn-1',
    app,
    op,
    args: { from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z' },
  }
}

const next = (root: Server, id: string, wait = 0) =>
  root.request(`/mexerica-device-apps/installations/${id}/next?wait=${String(wait)}`)

const answer = (root: Server, id: string, callId: string) =>
  root.request(
    `/mexerica-device-apps/installations/${id}/results/${callId}`,
    json('POST', { t: 'result', v: 1, id: callId, ok: true, data: { events: [] } }),
  )

const remove = (root: Server, id: string) =>
  root.request(`/mexerica-device-apps/installations/${id}`, { method: 'DELETE' })

/** The tool's side, whose every wait gives the phone a turn. */
function tool(w: ReturnType<typeof world>, phone: (tick: number) => Promise<void>) {
  let tick = 0

  return iphoneTransport({
    installations: w.installations,
    pending: w.pending,
    now: w.now,
    pollMs: 500,
    sleep: async (ms) => {
      w.advance(ms)
      tick += 1
      await phone(tick)
    },
  })
}

const target = (deviceId: string) => ({ userId: ANA, deviceId, platform: 'ios' as const })

describe('the person registers their iPhone from the app', () => {
  test('a session registers; only the operations an iPhone has stay, Notes never', async () => {
    const w = world()
    const { status, body } = await register(w.server())

    expect(status).toBe(200)
    expect(body.platform).toBe('ios')
    expect(body.operations).toEqual([
      'calendar.status',
      'calendar.list_events',
      'calendar.create_event',
      'location.current_location',
    ])
    expect(String(body.installationId)).toMatch(/^ios_[0-9a-f]{32}$/)
  })

  test('the same install keeps its id; someone else’s id is never taken over', async () => {
    const w = world()
    const first = await register(w.server())
    const again = await register(w.server(), { installationId: first.body.installationId })
    const other = await register(w.server({ userId: BIA }), {
      installationId: first.body.installationId,
    })

    expect(again.body.installationId).toBe(first.body.installationId)
    expect(other.body.installationId).not.toBe(first.body.installationId)
    expect(w.installations.rows.filter((r) => r.userId === ANA)).toHaveLength(1)
  })

  test('a CLI token, a bot or a runtime never registers, lists, waits or answers', async () => {
    const w = world()
    const id = String((await register(w.server())).body.installationId)

    for (const caller of [{ cliToken: true }, { agentRun: true }, { session: false }]) {
      const root = w.server(caller)

      expect((await register(root)).status).toBe(403)
      expect((await next(root, id)).status).toBe(403)
      expect((await answer(root, id, 'x')).status).toBe(403)
      expect((await remove(root, id)).status).toBe(403)
      expect((await root.request('/mexerica-device-apps/installations')).status).toBe(403)
    }
    expect(w.installations.rows).toHaveLength(1)
  })

  test('with the flag off every iPhone route answers 404, the same as an old server', async () => {
    const root = world(false).server()

    expect((await register(root)).status).toBe(404)
    expect((await root.request('/mexerica-device-apps/installations')).status).toBe(404)
    expect((await next(root, 'ios_x')).status).toBe(404)
    expect((await answer(root, 'ios_x', 'c')).status).toBe(404)
    expect((await remove(root, 'ios_x')).status).toBe(404)
  })

  test('the iPhone is listed among the person’s hosts, never someone else’s', async () => {
    const w = world()
    const id = String((await register(w.server())).body.installationId)
    const hosts = (userId: string) =>
      deviceAppHosts(
        userId,
        () => Promise.resolve([]),
        (u) => w.installations.list(u),
      )

    expect(await hosts(ANA)).toEqual([{ deviceId: id, label: 'iPhone', platform: 'ios' }])
    expect(await hosts(BIA)).toEqual([])
    const listed = async (userId: string) =>
      (
        (await (
          await w.server({ userId }).request('/mexerica-device-apps/installations')
        ).json()) as { installations: unknown[] }
      ).installations

    expect(await listed(ANA)).toHaveLength(1)
    expect(await listed(BIA)).toHaveLength(0)
  })
})

describe('a call reaches the iPhone through a pending call', () => {
  test('the open app takes it once and its single answer reaches the tool', async () => {
    const w = world()
    const root = w.server()
    const id = String((await register(root)).body.installationId)
    let duplicate = 0
    const transport = tool(w, async (tick) => {
      if (tick !== 1) return
      const { call: taken } = (await (await next(root, id)).json()) as {
        call: DeviceAppCall & { t: string; v: number }
      }

      expect(taken).toMatchObject({ t: 'call', v: 1, app: 'calendar', op: 'list_events' })
      expect((await next(root, id)).status).toBe(204)
      expect((await answer(root, id, taken.id)).status).toBe(200)
      duplicate = (await answer(root, id, taken.id)).status
    })

    expect(await transport.call(target(id), call())).toEqual({ ok: true, data: { events: [] } })
    expect(duplicate).toBe(409)
    expect(w.pending.docs).toEqual([])
  })

  test('two iPhones of the same person each take only their own call', async () => {
    const w = world()
    const root = w.server()
    const a = String((await register(root)).body.installationId)
    const b = String((await register(root)).body.installationId)
    const forA = call()
    const forB = call()
    const seen: Record<string, string[]> = { [a]: [], [b]: [] }
    const phones = async () => {
      for (const id of [b, a]) {
        const res = await next(root, id)

        if (res.status !== 200) continue
        const { call: taken } = (await res.json()) as { call: DeviceAppCall }

        seen[id]?.push(taken.id)
        await answer(root, id, taken.id)
      }
    }
    const [ra, rb] = await Promise.all([
      tool(w, phones).call(target(a), forA),
      tool(w, phones).call(target(b), forB),
    ])

    expect(ra.ok && rb.ok).toBe(true)
    expect(seen).toEqual({ [a]: [forA.id], [b]: [forB.id] })
  })

  test('nobody takes it in time: busy, telling to open Mexerica, and nothing is left', async () => {
    const w = world()
    const id = String((await register(w.server())).body.installationId)
    const result = await tool(w, () => Promise.resolve()).call(target(id), call())

    expect(result).toMatchObject({ ok: false, error: { code: 'busy' } })
    expect(result.ok ? '' : result.error.message).toContain('open on the iPhone')
    expect(w.pending.docs).toEqual([])
    expect((await next(w.server(), id)).status).toBe(204)
  })

  test('an answer after the lease is refused and the tool says the outcome is unknown', async () => {
    const w = world()
    const root = w.server()
    const id = String((await register(root)).body.installationId)
    let taken = ''
    let late = 0
    const result = await tool(w, async (tick) => {
      if (tick === 1)
        taken = ((await (await next(root, id)).json()) as { call: DeviceAppCall }).call.id
      if (tick === 2) {
        w.advance(LEASE_MS)
        late = (await answer(root, id, taken)).status
      }
    }).call(target(id), call('create_event'))

    expect(late).toBe(409)
    expect(result).toMatchObject({ ok: false, error: { code: 'failed' } })
    expect(result.ok ? '' : result.error.message).toContain('unknown')
    expect(w.pending.docs).toEqual([])
  })

  test('removing the iPhone meanwhile ends the call, its grants and its waits', async () => {
    const w = world()
    const root = w.server()
    const id = String((await register(root)).body.installationId)

    await w.grants.set(
      { userId: ANA, teamId: 't', botId: 'bot-1', deviceId: id, app: 'calendar' },
      'read',
    )
    let removed = 0
    const result = await tool(w, async (tick) => {
      if (tick === 1) removed = (await remove(root, id)).status
    }).call(target(id), call())

    expect(removed).toBe(200)
    expect(result).toMatchObject({ ok: false, error: { code: 'failed' } })
    expect(w.grants.rows).toEqual([])
    expect((await next(root, id)).status).toBe(404)
    expect(
      await iphoneTransport({ installations: w.installations, pending: w.pending }).call(
        target(id),
        call(),
      ),
    ).toMatchObject({ ok: false, error: { code: 'failed' } })
  })

  test('another person can neither take, answer nor remove the call’s iPhone', async () => {
    const w = world()
    const id = String((await register(w.server())).body.installationId)
    const bia = w.server({ userId: BIA })
    const statuses: number[] = []
    const result = await tool(w, async (tick) => {
      if (tick !== 1) return
      const callId = w.pending.docs[0]?._id ?? ''

      statuses.push((await next(bia, id)).status)
      statuses.push((await answer(bia, id, callId)).status)
      statuses.push((await remove(bia, id)).status)
    }).call(target(id), call())

    expect(statuses).toEqual([404, 404, 404])
    expect(result).toMatchObject({ ok: false, error: { code: 'busy' } })
    expect(w.installations.rows).toHaveLength(1)
  })

  test('an operation the iPhone did not announce, or Notes, never waits for it', async () => {
    const w = world()
    const id = String((await register(w.server())).body.installationId)
    const transport = tool(w, () => Promise.resolve())

    for (const asked of [call('search_contacts', 'contacts'), call('search_notes', 'notes')])
      expect(await transport.call(target(id), asked)).toMatchObject({
        ok: false,
        error: { code: 'unsupported' },
      })
    expect(w.pending.docs).toEqual([])
  })

  test('the Mac stays unsupported on the server: its tunnel comes in another change', async () => {
    const transport = platformTransport({
      ios: { call: () => Promise.resolve({ ok: true, data: 1 }) },
    })

    expect(
      await transport.call({ userId: ANA, deviceId: 'mac-1', platform: 'macos' }, call()),
    ).toMatchObject({ ok: false, error: { code: 'unsupported' } })
    expect(await transport.call(target('ios_1'), call())).toEqual({ ok: true, data: 1 })
  })

  test('the claim window and the lease are short', () => {
    expect(CLAIM_WINDOW_MS).toBeLessThanOrEqual(60_000)
    expect(LEASE_MS).toBeLessThanOrEqual(30_000)
  })
})

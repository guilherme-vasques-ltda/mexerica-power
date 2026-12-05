import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { deviceAppHosts } from './devices'
import { CREDENTIAL_HEADER } from './installation-routes'
import { hashInstallationCredential, MAX_INSTALLATIONS } from './installations'
import { ALIVE_MS, CLAIM_WINDOW_MS, iphoneTransport, LEASE_MS } from './iphone-transport'
import { createDeviceAppsRoutes } from './routes'
import {
  memoryBodyStore,
  memoryCardStore,
  memoryGrantStore,
  memoryInstallationStore,
  memoryPendingStore,
} from './test-doubles'
import { platformTransport } from './transport'

import type { DeviceAppCall, DeviceAppResult } from './transport'
import type { AuthVariables } from '@/middleware/auth'

const ANA = 'user-ana'
const BIA = 'user-bia'
const TEAM = 'team-1'
const BOT = 'bot-1'
const OPS = {
  calendar: ['status', 'list_events', 'create_event', 'not_an_op'],
  notes: ['search_notes'],
  location: ['current_location'],
}
const PRIVATE = 'Dentist with Dr. Lima'

type Caller = { userId?: string; cliToken?: boolean; agentRun?: boolean; session?: boolean }
type Server = Hono<{ Variables: AuthVariables }>

function world(enabled = true, redis = true) {
  let clock = 1_000_000
  const installations = memoryInstallationStore()
  const pending = memoryPendingStore()
  const grants = memoryGrantStore()
  const now = () => new Date(clock)
  const bodies = memoryBodyStore(now, redis)
  const left = new Set<string>()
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
        bodies: () => bodies,
        member: (userId) => Promise.resolve(!left.has(userId)),
        sleep: (ms) => {
          advance(ms)

          return Promise.resolve()
        },
        pollMs: 1000,
      }),
    )

    return root
  }
  const allow = (deviceId: string, access: 'read' | 'readWrite' | null = 'readWrite') =>
    grants.set({ userId: ANA, teamId: TEAM, botId: BOT, deviceId, app: 'calendar' }, access)

  return { installations, pending, grants, bodies, left, now, advance, server, allow }
}

type World = ReturnType<typeof world>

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

type Phone = { id: string; credential: string }

/** Registers an iPhone and lets the bot use its Calendar. */
async function enroll(w: World, root: Server = w.server()): Promise<Phone> {
  const { body } = await register(root)
  const phone = { id: String(body.installationId), credential: String(body.credential) }

  await w.allow(phone.id)

  return phone
}

let seq = 0
const call = (op = 'list_events', app: DeviceAppCall['app'] = 'calendar'): DeviceAppCall => {
  seq += 1

  return {
    id: `call-${String(seq)}`,
    session: BOT,
    turn: 'turn-1',
    app,
    op,
    args: { from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z', query: PRIVATE },
  }
}

const withCredential = (credential: string | undefined): Record<string, string> =>
  credential === undefined ? {} : { [CREDENTIAL_HEADER]: credential }

const next = (root: Server, phone: Partial<Phone> & { id: string }, wait = 0) =>
  root.request(`/mexerica-device-apps/installations/${phone.id}/next?wait=${String(wait)}`, {
    headers: withCredential(phone.credential),
  })

const take = async (root: Server, phone: Phone) =>
  ((await (await next(root, phone)).json()) as { call: DeviceAppCall & { t: string; v: number } })
    .call

const answer = (root: Server, phone: Partial<Phone> & { id: string }, callId: string) =>
  root.request(`/mexerica-device-apps/installations/${phone.id}/results/${callId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...withCredential(phone.credential) },
    body: JSON.stringify({
      t: 'result',
      v: 1,
      id: callId,
      ok: true,
      data: { events: [{ title: PRIVATE }] },
    }),
  })

const remove = (root: Server, id: string) =>
  root.request(`/mexerica-device-apps/installations/${id}`, { method: 'DELETE' })

/** The tool's side, whose every wait gives the phone a turn. */
function tool(w: World, phone: (tick: number) => Promise<void>) {
  let tick = 0

  return iphoneTransport({
    installations: w.installations,
    pending: w.pending,
    bodies: w.bodies,
    now: w.now,
    pollMs: 500,
    sleep: async (ms) => {
      w.advance(ms)
      tick += 1
      await phone(tick)
    },
  })
}

const target = (deviceId: string) => ({
  userId: ANA,
  teamId: TEAM,
  deviceId,
  platform: 'ios' as const,
})

const ok: DeviceAppResult = { ok: true, data: { events: [{ title: PRIVATE }] } }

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

  test('the same install with its secret keeps its id; someone else’s id is never taken over', async () => {
    const w = world()
    const first = await register(w.server())
    const again = await register(w.server(), {
      installationId: first.body.installationId,
      credential: first.body.credential,
    })
    const other = await register(w.server({ userId: BIA }), {
      installationId: first.body.installationId,
      credential: first.body.credential,
    })

    expect(again.body.installationId).toBe(first.body.installationId)
    expect(again.body.credential).toBeUndefined()
    expect(other.body.installationId).not.toBe(first.body.installationId)
    expect(w.installations.rows.filter((r) => r.userId === ANA)).toHaveLength(1)
  })

  test('a CLI token, a bot or a runtime never registers, lists, waits or answers', async () => {
    const w = world()
    const phone = await enroll(w)

    for (const caller of [{ cliToken: true }, { agentRun: true }, { session: false }]) {
      const root = w.server(caller)

      expect((await register(root)).status).toBe(403)
      expect((await next(root, phone)).status).toBe(403)
      expect((await answer(root, phone, 'x')).status).toBe(403)
      expect((await remove(root, phone.id)).status).toBe(403)
      expect((await root.request('/mexerica-device-apps/installations')).status).toBe(403)
    }
    expect(w.installations.rows).toHaveLength(1)
  })

  test('with the flag off every iPhone route answers 404, the same as an old server', async () => {
    const root = world(false).server()
    const phone = { id: 'ios_x', credential: 'idc_x' }

    expect((await register(root)).status).toBe(404)
    expect((await root.request('/mexerica-device-apps/installations')).status).toBe(404)
    expect((await next(root, phone)).status).toBe(404)
    expect((await answer(root, phone, 'c')).status).toBe(404)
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

describe('each install proves itself with its own secret', () => {
  test('the secret is given once, kept only as a hash and never listed', async () => {
    const w = world()
    const { body } = await register(w.server())
    const credential = String(body.credential)
    const listed = await (await w.server().request('/mexerica-device-apps/installations')).text()
    const [row] = w.installations.rows

    expect(credential).toMatch(/^idc_[\w-]{43}$/)
    expect(row?.credentialHash).toBe(hashInstallationCredential(credential))
    expect(JSON.stringify(w.installations.rows)).not.toContain(credential)
    expect(listed).not.toContain(credential)
    expect(listed).not.toContain('credential')
  })

  test('waiting and answering without the secret, or with another one, are refused', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    const other = await enroll(w, root)
    let statuses: number[] = []
    const result = await tool(w, async (tick) => {
      if (tick !== 1) return
      const callId = w.pending.docs[0]?._id ?? ''

      statuses = [
        (await next(root, { id: phone.id })).status,
        (await next(root, { id: phone.id, credential: other.credential })).status,
        (await next(root, { id: phone.id, credential: 'idc_guess' })).status,
        (await answer(root, { id: phone.id }, callId)).status,
        (await answer(root, { id: phone.id, credential: other.credential }, callId)).status,
      ]
    }).call(target(phone.id), call())

    expect(statuses).toEqual([403, 403, 403, 403, 403])
    expect(result).toMatchObject({ ok: false, error: { code: 'busy' } })
  })

  test('registering again with an id but a wrong secret makes a new install', async () => {
    const w = world()
    const first = await register(w.server())
    const again = await register(w.server(), {
      installationId: first.body.installationId,
      credential: 'idc_wrong',
    })

    expect(again.body.installationId).not.toBe(first.body.installationId)
    expect(String(again.body.credential)).toMatch(/^idc_/)
    expect(w.installations.rows).toHaveLength(2)
  })
})

describe('a call reaches the iPhone through a pending call', () => {
  test('the open app takes it once and its single answer reaches the tool', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let duplicate = 0
    const transport = tool(w, async (tick) => {
      if (tick !== 1) return
      const taken = await take(root, phone)

      expect(taken).toMatchObject({ t: 'call', v: 1, app: 'calendar', op: 'list_events' })
      expect(taken.args.query).toBe(PRIVATE)
      expect((await next(root, phone)).status).toBe(204)
      expect((await answer(root, phone, taken.id)).status).toBe(200)
      duplicate = (await answer(root, phone, taken.id)).status
    })

    expect(await transport.call(target(phone.id), call())).toEqual(ok)
    expect(duplicate).toBe(409)
    expect(w.pending.docs).toEqual([])
    expect(w.bodies.keys()).toEqual([])
  })

  test('two iPhones of the same person each take only their own call', async () => {
    const w = world()
    const root = w.server()
    const a = await enroll(w, root)
    const b = await enroll(w, root)
    const forA = call()
    const forB = call()
    const seen: Record<string, string[]> = { [a.id]: [], [b.id]: [] }
    const phones = async () => {
      for (const phone of [b, a]) {
        const res = await next(root, phone)

        if (res.status !== 200) continue
        const { call: taken } = (await res.json()) as { call: DeviceAppCall }

        seen[phone.id]?.push(taken.id)
        await answer(root, phone, taken.id)
      }
    }
    const [ra, rb] = await Promise.all([
      tool(w, phones).call(target(a.id), forA),
      tool(w, phones).call(target(b.id), forB),
    ])

    expect(ra.ok && rb.ok).toBe(true)
    expect(seen).toEqual({ [a.id]: [forA.id], [b.id]: [forB.id] })
  })

  test('nobody takes it in time: busy, telling to open Mexerica, and nothing is left', async () => {
    const w = world()
    const phone = await enroll(w)
    const result = await tool(w, () => Promise.resolve()).call(target(phone.id), call())

    expect(result).toMatchObject({ ok: false, error: { code: 'busy' } })
    expect(result.ok ? '' : result.error.message).toContain('open on the iPhone')
    expect(w.pending.docs).toEqual([])
    expect(w.bodies.keys()).toEqual([])
    expect((await next(w.server(), phone)).status).toBe(204)
  })

  test('an answer after the lease is refused and the tool says the outcome is unknown', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let taken = ''
    let late = 0
    const result = await tool(w, async (tick) => {
      if (tick === 1) taken = (await take(root, phone)).id
      if (tick === 2) {
        w.advance(LEASE_MS)
        late = (await answer(root, phone, taken)).status
      }
    }).call(target(phone.id), call('create_event'))

    expect(late).toBe(409)
    expect(result).toMatchObject({ ok: false, error: { code: 'failed' } })
    expect(result.ok ? '' : result.error.message).toContain('unknown')
    expect(w.pending.docs).toEqual([])
  })

  test('removing the iPhone meanwhile ends the call, its grants and its waits', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let removed = 0
    const result = await tool(w, async (tick) => {
      if (tick === 1) removed = (await remove(root, phone.id)).status
    }).call(target(phone.id), call())

    expect(removed).toBe(200)
    expect(result).toMatchObject({ ok: false, error: { code: 'failed' } })
    expect(w.grants.rows).toEqual([])
    expect((await next(root, phone)).status).toBe(404)
    expect(
      await iphoneTransport({
        installations: w.installations,
        pending: w.pending,
        bodies: w.bodies,
      }).call(target(phone.id), call()),
    ).toMatchObject({ ok: false, error: { code: 'failed' } })
  })

  test('another person can neither take, answer nor remove the call’s iPhone', async () => {
    const w = world()
    const phone = await enroll(w)
    const bia = w.server({ userId: BIA })
    const statuses: number[] = []
    const result = await tool(w, async (tick) => {
      if (tick !== 1) return
      const callId = w.pending.docs[0]?._id ?? ''

      statuses.push(
        (await next(bia, phone)).status,
        (await answer(bia, phone, callId)).status,
        (await remove(bia, phone.id)).status,
      )
    }).call(target(phone.id), call())

    expect(statuses).toEqual([404, 404, 404])
    expect(result).toMatchObject({ ok: false, error: { code: 'busy' } })
    expect(w.installations.rows).toHaveLength(1)
  })

  test('an operation the iPhone did not announce, or Notes, never waits for it', async () => {
    const w = world()
    const phone = await enroll(w)
    const transport = tool(w, () => Promise.resolve())

    for (const asked of [call('search_contacts', 'contacts'), call('search_notes', 'notes')])
      expect(await transport.call(target(phone.id), asked)).toMatchObject({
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
      await transport.call(
        { userId: ANA, teamId: TEAM, deviceId: 'mac-1', platform: 'macos' },
        call(),
      ),
    ).toMatchObject({ ok: false, error: { code: 'unsupported' } })
    expect(await transport.call(target('ios_1'), call())).toEqual({ ok: true, data: 1 })
  })

  test('the claim window and the lease are short', () => {
    expect(CLAIM_WINDOW_MS).toBeLessThanOrEqual(60_000)
    expect(LEASE_MS).toBeLessThanOrEqual(30_000)
  })
})

describe('the person’s content never reaches the database', () => {
  const STATE_FIELDS = new Set([
    '_id',
    'userId',
    'teamId',
    'botId',
    'installationId',
    'app',
    'op',
    'status',
    'createdAt',
    'expiresAt',
    'leaseUntil',
    'aliveUntil',
    'purgeAt',
  ])

  test('the record holds only references and state, before, during and after the answer', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    const snapshots: string[] = []
    const fields = new Set<string>()
    const look = () => {
      for (const doc of w.pending.docs) for (const key of Object.keys(doc)) fields.add(key)
      snapshots.push(JSON.stringify(w.pending.docs))
    }
    const result = await tool(w, async (tick) => {
      if (tick !== 1) return
      look()
      const taken = await take(root, phone)

      look()
      await answer(root, phone, taken.id)
      look()
    }).call(target(phone.id), call())

    expect(result).toEqual(ok)
    expect(snapshots.join('')).not.toContain(PRIVATE)
    expect(snapshots.join('')).not.toContain('2026-12-01T00:00:00Z')
    expect([...fields].every((f) => STATE_FIELDS.has(f))).toBe(true)
    expect(w.bodies.keys()).toEqual([])
  })

  test('the bodies expire on their own: a call nobody took leaves nothing in Redis', async () => {
    const w = world()
    const phone = await enroll(w)
    let during: string[] = []

    await tool(w, (tick) => {
      if (tick === 1) during = w.bodies.keys()

      return Promise.resolve()
    }).call(target(phone.id), call())

    expect(during).toHaveLength(1)
    expect(w.bodies.keys()).toEqual([])
  })

  test('without Redis the iPhone is unsupported and nothing is written', async () => {
    const w = world(true, false)
    const phone = await enroll(w)
    const result = await tool(w, () => Promise.resolve()).call(target(phone.id), call())

    expect(result).toMatchObject({ ok: false, error: { code: 'unsupported' } })
    expect(w.pending.docs).toEqual([])
  })
})

describe('the grant, the team and the turn are checked again on taking and on answering', () => {
  test('a grant taken away before the iPhone asks: the call is closed, never handed out', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let status = 0
    const result = await tool(w, async (tick) => {
      if (tick !== 1) return
      await w.allow(phone.id, null)
      status = (await next(root, phone)).status
    }).call(target(phone.id), call())

    expect(status).toBe(204)
    expect(result).toMatchObject({ ok: false, error: { code: 'failed' } })
    expect(w.pending.docs).toEqual([])
    expect(w.bodies.keys()).toEqual([])
  })

  test('leaving the team before the iPhone asks: the call is closed, never handed out', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let status = 0
    const result = await tool(w, async (tick) => {
      if (tick !== 1) return
      w.left.add(ANA)
      status = (await next(root, phone)).status
    }).call(target(phone.id), call())

    expect(status).toBe(204)
    expect(result).toMatchObject({ ok: false, error: { code: 'failed' } })
  })

  test('a call whose tool stopped checking is never handed out', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let status = 0
    const result = await tool(w, async (tick) => {
      if (tick !== 1) return
      w.advance(ALIVE_MS)
      status = (await next(root, phone)).status
    }).call(target(phone.id), call())

    expect(status).toBe(204)
    expect(result.ok).toBe(false)
  })

  test('a grant taken away after the iPhone took it: its answer is refused', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let status = 0
    const result = await tool(w, async (tick) => {
      if (tick !== 1) return
      const taken = await take(root, phone)

      await w.allow(phone.id, null)
      status = (await answer(root, phone, taken.id)).status
    }).call(target(phone.id), call())

    expect(status).toBe(409)
    expect(result).toMatchObject({ ok: false, error: { code: 'failed' } })
    expect(w.bodies.keys()).toEqual([])
  })

  test('leaving the team after the iPhone took it: its answer is refused', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let status = 0

    await tool(w, async (tick) => {
      if (tick !== 1) return
      const taken = await take(root, phone)

      w.left.add(ANA)
      status = (await answer(root, phone, taken.id)).status
    }).call(target(phone.id), call())

    expect(status).toBe(409)
  })

  test('the turn ends while the iPhone works: its later answer never reaches the bot', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let live = true
    let taken = ''
    const result = await tool(w, async (tick) => {
      if (tick !== 1) return
      taken = (await take(root, phone)).id
      live = false
    }).call(target(phone.id), call(), () => Promise.resolve(live))

    expect(result).toMatchObject({ ok: false, error: { code: 'failed' } })
    expect(result.ok ? '' : result.error.message).toContain('not used')
    expect((await answer(root, phone, taken)).status).toBe(409)
    expect(w.pending.docs).toEqual([])
    expect(w.bodies.keys()).toEqual([])
  })

  test('the turn ends right after the iPhone answered: the answer is thrown away', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let live = true
    let status = 0
    const result = await tool(w, async (tick) => {
      if (tick !== 1) return
      const taken = await take(root, phone)

      status = (await answer(root, phone, taken.id)).status
      live = false
    }).call(target(phone.id), call(), () => Promise.resolve(live))

    expect(status).toBe(200)
    expect(result).toMatchObject({ ok: false, error: { code: 'failed' } })
    expect(JSON.stringify(result)).not.toContain(PRIVATE)
    expect(w.bodies.keys()).toEqual([])
  })
})

describe('the limit of iPhones holds under any race', () => {
  test(`${String(MAX_INSTALLATIONS + 5)} registrations at once keep exactly ${String(MAX_INSTALLATIONS)}`, async () => {
    const w = world()
    const root = w.server()
    const statuses = await Promise.all(
      Array.from({ length: MAX_INSTALLATIONS + 5 }, async () => (await register(root)).status),
    )
    const slots = w.installations.rows.map((row) => row.slot)

    expect(statuses.filter((s) => s === 200)).toHaveLength(MAX_INSTALLATIONS)
    expect(statuses.filter((s) => s === 409)).toHaveLength(5)
    expect(w.installations.rows).toHaveLength(MAX_INSTALLATIONS)
    expect(new Set(slots).size).toBe(MAX_INSTALLATIONS)
  })

  test('removing one frees its place for the next', async () => {
    const w = world()
    const root = w.server()
    const ids: string[] = []

    for (let i = 0; i < MAX_INSTALLATIONS; i += 1)
      ids.push(String((await register(root)).body.installationId))
    expect((await register(root)).status).toBe(409)
    await remove(root, ids[3] ?? '')
    expect((await register(root)).status).toBe(200)
  })
})

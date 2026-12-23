import { describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { errorHandler } from '@/lib/errors'

import { busBodyRelay, FETCH_MS } from './bodies'
import { deviceAppHosts } from './devices'
import { CREDENTIAL_HEADER } from './installation-routes'
import {
  CREDENTIAL_RENEW_MS,
  CREDENTIAL_TTL_MS,
  hashInstallationCredential,
  MAX_INSTALLATIONS,
} from './installations'
import {
  ALIVE_MS,
  CLAIM_WINDOW_MS,
  iphoneTransport,
  LEASE_MS,
  PURGE_AFTER_MS,
} from './iphone-transport'
import { createDeviceAppsRoutes } from './routes'
import { sealedOnIphone } from './seal-double'
import {
  memoryCardStore,
  memoryGrantStore,
  memoryInstallationStore,
  memoryPendingStore,
  recordingBus,
} from './test-doubles'
import { platformTransport } from './transport'

import type { LiveTurn } from './live-turn'
import type { PendingStatus } from './pending'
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
  writes: ['keyed'],
}
const PRIVATE = 'Dentist with Dr. Lima'

type Caller = { userId?: string; cliToken?: boolean; agentRun?: boolean; session?: boolean }
type Server = Hono<{ Variables: AuthVariables }>

type BusHooks = Parameters<typeof recordingBus>[1] & object

function world(enabled = true, redis = true) {
  let clock = 1_000_000
  const installations = memoryInstallationStore([], () => new Date(clock))
  const pending = memoryPendingStore()
  const grants = memoryGrantStore()
  const now = () => new Date(clock)
  // Two replicas: the tool's keeps the bodies, the one the iPhone reaches asks it over pub/sub.
  const hooks: BusHooks = {}
  const bus = recordingBus(createLocalTunnelBus(), hooks)
  const bodies = busBodyRelay(bus, { available: () => redis })
  const phoneSide = busBodyRelay(bus, { available: () => redis })
  const left = new Set<string>()
  const ended = new Set<string>()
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
        bodies: () => phoneSide,
        member: (userId) => Promise.resolve(!left.has(userId)),
        turnLive: (turn) => Promise.resolve(!ended.has(turn.turnKey)),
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

  return {
    installations,
    pending,
    grants,
    bodies,
    bus,
    hooks,
    held: bodies.holding,
    left,
    ended,
    now,
    advance,
    server,
    allow,
  }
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

const answer = (
  root: Server,
  phone: Partial<Phone> & { id: string },
  callId: string,
  data: unknown = { events: [{ title: PRIVATE }] },
) =>
  root.request(`/mexerica-device-apps/installations/${phone.id}/results/${callId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...withCredential(phone.credential) },
    body: JSON.stringify({ t: 'result', v: 1, id: callId, ok: true, data }),
  })

const remove = (root: Server, id: string) =>
  root.request(`/mexerica-device-apps/installations/${id}`, { method: 'DELETE' })

/** The tool's side, whose every wait gives the phone a turn; `idle` waits for the phone to finish. */
function tool(w: World, phone: (tick: number) => Promise<void>) {
  let tick = 0
  const turns: Promise<void>[] = []

  return {
    ...iphoneTransport({
      installations: w.installations,
      pending: w.pending,
      bodies: w.bodies,
      now: w.now,
      pollMs: 500,
      sleep: (ms) => {
        w.advance(ms)
        tick += 1
        const turn = phone(tick)

        turns.push(turn)

        return turn
      },
    }),
    idle: () => Promise.all(turns),
  }
}

const TURN: LiveTurn = {
  userId: ANA,
  teamId: TEAM,
  sessionId: BOT,
  turnKey: 'turn-1',
  jti: 'token-1',
  mintedAt: 1_000,
  messageId: 'm1',
}

const target = (deviceId: string) => ({
  userId: ANA,
  teamId: TEAM,
  deviceId,
  platform: 'ios' as const,
  turn: TURN,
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

  test('an app that keeps write keys says so among its operations, and the marker is no operation', async () => {
    const w = world()
    const root = w.server()
    const keyed = await register(root)
    const old = await register(root, { operations: { calendar: ['list_events', 'create_event'] } })
    const kept = async (id: unknown) => (await w.installations.get(ANA, String(id)))?.writeKeys

    expect([await kept(keyed.body.installationId), await kept(old.body.installationId)]).toEqual([
      true,
      false,
    ])
    expect(keyed.body.operations).not.toContain('writes.keyed')
    expect(keyed.body).not.toHaveProperty('writeKeys')
    const updated = await register(root, {
      installationId: old.body.installationId,
      credential: old.body.credential,
    })

    expect(updated.body.installationId).toBe(old.body.installationId)
    expect(await kept(old.body.installationId)).toBe(true)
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

const code = async (res: Response) =>
  ((await res.json()) as { error?: { code?: string } }).error?.code

describe("an install's secret has a deadline and the open app renews it", () => {
  test('a new secret works for CREDENTIAL_TTL_MS and then gets 401, waiting and answering', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    const [row] = w.installations.rows

    expect(row?.credentialExpiresAt?.getTime()).toBe(w.now().getTime() + CREDENTIAL_TTL_MS)
    expect((await next(root, phone)).status).toBe(204)
    w.advance(CREDENTIAL_TTL_MS)
    const waited = await next(root, phone)
    const answered = await answer(root, phone, 'call-x')

    expect([waited.status, answered.status]).toEqual([401, 401])
    expect(await code(waited)).toBe('device_credential_expired')
    expect(await code(answered)).toBe('device_credential_expired')
  })

  test('registering with the expired secret is refused; a new install starts without grants', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    const oldHash = w.installations.rows[0]?.credentialHash

    w.advance(CREDENTIAL_TTL_MS)
    const late = await root.request(
      '/mexerica-device-apps/installations',
      json('POST', {
        label: 'iPhone',
        platform: 'ios',
        operations: OPS,
        installationId: phone.id,
        credential: phone.credential,
      }),
    )

    expect(late.status).toBe(401)
    expect(await code(late)).toBe('device_credential_expired')
    expect(JSON.stringify(w.installations.rows)).not.toContain(oldHash)
    expect(w.installations.rows).toEqual([])
    expect(w.grants.rows).toEqual([])
    expect((await next(root, phone)).status).toBe(404)

    const fresh = await register(root)
    const again = {
      id: String(fresh.body.installationId),
      credential: String(fresh.body.credential),
    }

    expect(fresh.status).toBe(200)
    expect(again.id).not.toBe(phone.id)
    expect(again.credential).toMatch(/^idc_[\w-]{43}$/)
    expect(w.installations.rows).toHaveLength(1)
    expect(w.grants.rows).toEqual([])
    expect((await next(root, again)).status).toBe(204)
    expect(
      (await register(root, { installationId: phone.id, credential: phone.credential })).body
        .installationId,
    ).not.toBe(phone.id)
  })

  test('a renewal between reading the expired secret and removing it leaves everything in place', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    const read = w.installations.register.bind(w.installations)
    let renewed: string | undefined

    w.advance(CREDENTIAL_TTL_MS - 1)
    // This request reads the install, another one renews it and writes before the deadline, and
    // only then does the deadline pass: the removal rests on this request's old read.
    w.installations.register = async (...args) => {
      const found = await read(...args)
      const stale = found && { ...found, install: { ...found.install } }
      const row = w.installations.rows[0]

      if (row)
        renewed = (await w.installations.rotate(row.userId, row._id, row.credentialHash, w.now()))
          ?.credential
      w.advance(1)

      return stale
    }
    const late = await root.request(
      '/mexerica-device-apps/installations',
      json('POST', {
        label: 'iPhone',
        platform: 'ios',
        operations: OPS,
        installationId: phone.id,
        credential: phone.credential,
      }),
    )
    const [row] = w.installations.rows

    expect(late.status).toBe(403)
    expect(await code(late)).toBe('device_credential_invalid')
    expect(w.installations.rows).toHaveLength(1)
    expect(row?._id).toBe(phone.id)
    expect(row?.credentialHash).toBe(hashInstallationCredential(String(renewed)))
    expect(w.grants.rows).toHaveLength(1)
    expect((await next(root, { id: phone.id, credential: String(renewed) })).status).toBe(204)
  })

  test('the deadline passing between reading the secret and renewing it: nothing is renewed', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    const rotate = w.installations.rotate.bind(w.installations)
    const deadline = w.installations.rows[0]?.credentialExpiresAt?.getTime() ?? 0

    w.advance(CREDENTIAL_TTL_MS - 1)
    w.installations.rotate = (...args) => {
      w.advance(1)

      return rotate(...args)
    }
    const late = await root.request(
      '/mexerica-device-apps/installations',
      json('POST', {
        label: 'iPhone',
        platform: 'ios',
        operations: OPS,
        installationId: phone.id,
        credential: phone.credential,
      }),
    )
    const body = await late.text()

    expect(w.now().getTime()).toBe(deadline)
    expect(late.status).toBe(401)
    expect(body).toContain('device_credential_expired')
    expect(body).not.toContain('idc_')
    expect(w.installations.rows).toEqual([])
    expect(w.grants.rows).toEqual([])
  })

  test('near the deadline the open app gets a new secret; before that it keeps its own', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    const again = { installationId: phone.id, credential: phone.credential }

    w.advance(CREDENTIAL_TTL_MS - CREDENTIAL_RENEW_MS - 1)
    expect((await register(root, again)).body.credential).toBeUndefined()
    w.advance(2)
    const renewed = await register(root, again)

    expect(renewed.body.installationId).toBe(phone.id)
    expect(String(renewed.body.credential)).toMatch(/^idc_/)
    expect((await next(root, phone)).status).toBe(403)
    expect(
      (await next(root, { id: phone.id, credential: String(renewed.body.credential) })).status,
    ).toBe(204)
  })

  test('an install made before deadlines keeps working and gets one on its next call', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    const row = w.installations.rows[0]
    const forget = () => row && Reflect.deleteProperty(row, 'credentialExpiresAt')
    const deadline = () => w.installations.rows[0]?.credentialExpiresAt?.getTime()

    forget()
    w.advance(CREDENTIAL_TTL_MS * 3)
    expect((await next(root, phone)).status).toBe(204)
    expect(deadline()).toBe(w.now().getTime() + CREDENTIAL_TTL_MS)
    expect(row?.credentialHash).toBe(hashInstallationCredential(phone.credential))

    forget()
    const kept = await register(root, { installationId: phone.id, credential: phone.credential })

    expect(kept.body.installationId).toBe(phone.id)
    expect(kept.body.credential).toBeUndefined()
    expect(deadline()).toBe(w.now().getTime() + CREDENTIAL_TTL_MS)
  })
})

describe('a call reaches the iPhone through a pending call', () => {
  test('the open app takes it once and its single answer reaches the tool', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let taken = ''
    const transport = tool(w, async (tick) => {
      if (tick !== 1) return
      const sent = await take(root, phone)

      taken = sent.id
      expect(sent).toMatchObject({ t: 'call', v: 1, app: 'calendar', op: 'list_events' })
      expect(sent.args.query).toBe(PRIVATE)
      expect((await next(root, phone)).status).toBe(204)
      expect((await answer(root, phone, sent.id)).status).toBe(200)
    })

    expect(await transport.call(target(phone.id), call())).toEqual(ok)
    expect((await answer(root, phone, taken)).status).toBe(409)
    expect(w.pending.docs).toEqual([])
    expect(w.held()).toBe(0)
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
    expect(w.held()).toBe(0)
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
    expect(result).toMatchObject({ ok: false, error: { code: 'unconfirmed' } })
    expect(result.ok ? '' : result.error.message).toContain('Do not repeat it')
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

  test('an app from before write keys is never sent a change: unsupported, asking for an update', async () => {
    const w = world()
    const root = w.server()
    const { body } = await register(root, {
      operations: {
        calendar: ['list_events', 'create_event', 'delete_event'],
        reminders: ['create_reminder'],
      },
    })
    const phone = { id: String(body.installationId), credential: String(body.credential) }

    await w.allow(phone.id)
    const transport = tool(w, () => Promise.resolve())

    for (const asked of [
      call('create_event'),
      call('delete_event'),
      call('create_reminder', 'reminders'),
    ]) {
      const result = await transport.call(target(phone.id), asked)

      expect(result).toMatchObject({ ok: false, error: { code: 'unsupported' } })
      expect(result.ok ? '' : result.error.message).toContain('needs an update')
    }
    expect(w.pending.docs).toEqual([])
    expect(w.held()).toBe(0)
    expect(await transport.call(target(phone.id), call('list_events'))).toMatchObject({
      ok: false,
      error: { code: 'busy' },
    })
  })

  test('the Mac stays unsupported on the server: its tunnel comes in another change', async () => {
    const transport = platformTransport({
      ios: { call: () => Promise.resolve({ ok: true, data: 1 }) },
    })

    expect(
      await transport.call(
        { userId: ANA, teamId: TEAM, deviceId: 'mac-1', platform: 'macos', turn: TURN },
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
    'turn',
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
    expect(w.held()).toBe(0)
  })

  test('the body stays in the sending replica’s memory only while the call is open', async () => {
    const w = world()
    const phone = await enroll(w)
    let during = 0

    await tool(w, (tick) => {
      if (tick === 1) during = w.held()

      return Promise.resolve()
    }).call(target(phone.id), call())

    expect(during).toBe(1)
    expect(w.held()).toBe(0)
    expect(w.bus.published).toEqual([])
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
    expect(w.held()).toBe(0)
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
    expect(w.held()).toBe(0)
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
    expect(w.held()).toBe(0)
  })

  test('the turn ends right after the iPhone answered: the answer is thrown away', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let live = true
    let status = 0
    const transport = tool(w, async (tick) => {
      if (tick !== 1) return
      const taken = await take(root, phone)

      live = false
      status = (await answer(root, phone, taken.id)).status
    })
    const result = await transport.call(target(phone.id), call(), () => Promise.resolve(live))

    await transport.idle()

    expect(status).toBe(200)
    expect(result).toMatchObject({ ok: false, error: { code: 'failed' } })
    expect(JSON.stringify(result)).not.toContain(PRIVATE)
    expect(w.held()).toBe(0)
  })

  test('the turn ends before the iPhone takes a change: a plain failure, nothing ran', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let live = true
    const result = await tool(w, (tick) => {
      if (tick === 1) live = false

      return Promise.resolve()
    }).call(target(phone.id), call('create_event'), () => Promise.resolve(live))

    expect(result).toMatchObject({ ok: false, error: { code: 'failed' } })
    expect(w.pending.docs).toEqual([])
  })

  test('the turn ends while the iPhone works on a change: unconfirmed, never a plain failure', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let live = true
    const result = await tool(w, async (tick) => {
      if (tick !== 1) return
      await take(root, phone)
      live = false
    }).call(target(phone.id), call('create_event'), () => Promise.resolve(live))

    expect(result).toMatchObject({ ok: false, error: { code: 'unconfirmed' } })
    expect(result.ok ? '' : result.error.message).toContain('Do not repeat it')
    expect(w.pending.docs).toEqual([])
  })

  test('the turn ends right after the iPhone saved a change: unconfirmed, its answer unused', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let live = true
    let status = 0
    const transport = tool(w, async (tick) => {
      if (tick !== 1) return
      const taken = await take(root, phone)

      live = false
      status = (await answer(root, phone, taken.id)).status
    })
    const result = await transport.call(target(phone.id), call('create_event'), () =>
      Promise.resolve(live),
    )

    await transport.idle()

    expect(status).toBe(200)
    expect(result).toMatchObject({ ok: false, error: { code: 'unconfirmed' } })
    expect(JSON.stringify(result)).not.toContain(PRIVATE)
    expect(w.held()).toBe(0)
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

/** A call left by a tool whose replica is gone: nobody keeps its body or waits for its answer. */
async function orphan(w: World, phone: Phone, status: PendingStatus) {
  const at = w.now().getTime()

  await w.pending.create({
    _id: 'orphan-1',
    userId: ANA,
    teamId: TEAM,
    botId: BOT,
    installationId: phone.id,
    app: 'calendar',
    op: 'list_events',
    turn: TURN,
    status,
    createdAt: new Date(at),
    expiresAt: new Date(at + CLAIM_WINDOW_MS),
    aliveUntil: new Date(at + ALIVE_MS),
    ...(status === 'claimed' ? { leaseUntil: new Date(at + LEASE_MS) } : {}),
    purgeAt: new Date(at + PURGE_AFTER_MS),
  })
}

const BODY_SOURCE = new URL('./bodies.ts', import.meta.url)

describe('the arguments and the answer travel only over pub/sub, never stored', () => {
  test('they go between the two replicas as published messages, and nothing is written', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    const result = await tool(w, async (tick) => {
      if (tick !== 1) return
      await answer(root, phone, (await take(root, phone)).id)
    }).call(target(phone.id), call())
    const kinds = w.bus.published.map(({ channel, message }) => [
      channel.split(':').slice(0, 3).join(':'),
      (JSON.parse(message) as { t?: string }).t ?? 'body',
    ])

    expect(result).toEqual(ok)
    expect(kinds).toEqual([
      ['mexerica:device-app:call', 'want'],
      ['mexerica:device-app:body', 'body'],
      ['mexerica:device-app:call', 'result'],
    ])
    expect(JSON.stringify(w.pending.docs)).not.toContain(PRIVATE)
    expect(w.held()).toBe(0)
  })

  test('the relay has no way to store a body: no Redis client, no SET or GET', async () => {
    const source = await Bun.file(BODY_SOURCE).text()

    expect(source).not.toMatch(/withRedis|getRedis|\.set\(|\.get\(|getdel|setex|hset/iu)
    expect(source).toContain('tunnelBus()')
  })

  test('the replica that sent the call is gone: the take fails and closes the call', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)

    await orphan(w, phone, 'pending')

    expect((await next(root, phone)).status).toBe(204)
    expect(w.pending.docs).toEqual([])
  })

  test('an answer for a replica that is gone is refused and closes the call', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)

    await orphan(w, phone, 'claimed')

    expect((await answer(root, phone, 'orphan-1')).status).toBe(409)
    expect(w.pending.docs).toEqual([])
  })

  test('a body is handed out once; nobody listening answers null', async () => {
    const bus = createLocalTunnelBus()
    const origin = busBodyRelay(bus, { available: () => true, fetchMs: 20 })
    const other = busBodyRelay(bus, { available: () => true, fetchMs: 20 })
    const sent = call()
    const held = await origin.hold(sent)

    expect(await other.fetch(sent.id)).toEqual(sent)
    expect(await other.fetch(sent.id)).toBeNull()
    held.release()
    expect(await other.fetch(sent.id)).toBeNull()
    expect(await other.deliver(sent.id, ok)).toBe(false)
    expect(FETCH_MS).toBeLessThanOrEqual(5_000)
  })
})

describe('the turn the call was sent from is checked in the database on taking and answering', () => {
  test('the call keeps the turn’s identity: session, turn, token and message', async () => {
    const w = world()
    const phone = await enroll(w)
    let kept: unknown

    await tool(w, (tick) => {
      if (tick === 1) kept = w.pending.docs[0]?.turn

      return Promise.resolve()
    }).call(target(phone.id), call())

    expect(kept).toEqual({
      sessionId: BOT,
      turnKey: 'turn-1',
      jti: 'token-1',
      mintedAt: 1_000,
      messageId: 'm1',
    })
  })

  test('a turn no longer active or tied when the iPhone asks: never handed out', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let status = 0
    const result = await tool(w, async (tick) => {
      if (tick !== 1) return
      w.ended.add('turn-1')
      status = (await next(root, phone)).status
    }).call(target(phone.id), call())

    expect(status).toBe(204)
    expect(result).toMatchObject({ ok: false, error: { code: 'failed' } })
    expect(w.pending.docs).toEqual([])
    expect(w.bus.published.some((m) => m.message.includes(PRIVATE))).toBe(false)
  })

  test('a turn that ended after the take: the answer is refused and never reaches the tool', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let status = 0
    const transport = tool(w, async (tick) => {
      if (tick !== 1) return
      const taken = await take(root, phone)

      w.ended.add('turn-1')
      status = (await answer(root, phone, taken.id)).status
    })
    const result = await transport.call(target(phone.id), call())

    await transport.idle()
    expect(status).toBe(409)
    expect(result).toMatchObject({ ok: false, error: { code: 'failed' } })
    expect(w.bus.published.filter((m) => m.message.includes('"result"'))).toEqual([])
    expect(w.pending.docs).toEqual([])
  })
})

describe('two answers at once', () => {
  test('only one reserves the answer and hands it back; the other is refused', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let statuses: number[] = []
    const transport = tool(w, async (tick) => {
      if (tick !== 1) return
      const taken = await take(root, phone)

      statuses = (
        await Promise.all([answer(root, phone, taken.id), answer(root, phone, taken.id)])
      ).map((res) => res.status)
    })
    const result = await transport.call(target(phone.id), call())

    await transport.idle()
    expect(statuses.toSorted((a, b) => a - b)).toEqual([200, 409])
    expect(result).toEqual(ok)
    expect(w.bus.published.filter((m) => m.message.includes('"result"'))).toHaveLength(1)
    expect(w.pending.docs).toEqual([])
  })
})

/** Another registration gives the install a new secret; the one the test holds stops. */
const rotate = async (w: World) => {
  const row = w.installations.rows[0]

  if (row) await w.installations.rotate(row.userId, row._id, row.credentialHash, w.now())
}

/** The install's secret reaches its deadline now, leaving leases and turns untouched. */
const expire = (w: World) => {
  const row = w.installations.rows[0]

  if (row) row.credentialExpiresAt = w.now()
}

describe('the secret that made the request is checked again before handing out or accepting', () => {
  for (const lost of ['rotation', 'deadline'] as const)
    test(`a ${lost} while the answer is on its way: refused, never reaching the tool`, async () => {
      const w = world()
      const root = w.server()
      const phone = await enroll(w, root)
      const reserve = w.pending.reserve.bind(w.pending)
      let status = 0

      w.pending.reserve = async (...args) => {
        if (lost === 'rotation') await rotate(w)
        else expire(w)

        return reserve(...args)
      }
      const result = await tool(w, async (tick) => {
        if (tick !== 1) return
        status = (await answer(root, phone, (await take(root, phone)).id)).status
      }).call(target(phone.id), call())

      expect(status).toBe(409)
      expect(result).toMatchObject({ ok: false })
      expect(JSON.stringify(result)).not.toContain(PRIVATE)
      expect(w.pending.docs).toEqual([])
      expect(w.held()).toBe(0)
    })
})

describe('the call is offered only once its body can be asked for', () => {
  test('nothing can be taken before the body is held', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    const before: { docs: number; status: number }[] = []
    const { hooks } = w

    hooks.beforeSubscribe = async (channel) => {
      if (channel.startsWith('mexerica:device-app:call:'))
        before.push({ docs: w.pending.docs.length, status: (await next(root, phone)).status })
    }
    const result = await tool(w, async (tick) => {
      if (tick === 1) await answer(root, phone, (await take(root, phone)).id)
    }).call(target(phone.id), call())

    expect(before).toEqual([{ docs: 0, status: 204 }])
    expect(result).toEqual(ok)
  })

  test('a body still on its way does not close a valid call', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)

    w.hooks.beforePublish = async (channel) => {
      if (channel.startsWith('mexerica:device-app:body:'))
        await new Promise((resolve) => setTimeout(resolve, 50))
    }
    const result = await tool(w, async (tick) => {
      if (tick === 1) await answer(root, phone, (await take(root, phone)).id)
    }).call(target(phone.id), call())

    expect(result).toEqual(ok)
  })

  for (const lost of ['grant', 'device', 'team', 'turn', 'rotation', 'deadline'] as const)
    test(`the ${lost} ends while the body is on its way: never handed out, the call is closed`, async () => {
      const w = world()
      const root = w.server()
      const phone = await enroll(w, root)
      const taken: { status: number; text: string }[] = []
      const { hooks } = w

      hooks.beforePublish = async (channel) => {
        if (!channel.startsWith('mexerica:device-app:body:')) return
        if (lost === 'grant') await w.allow(phone.id, null)
        if (lost === 'device') await remove(root, phone.id)
        if (lost === 'team') w.left.add(ANA)
        if (lost === 'turn') w.ended.add('turn-1')
        if (lost === 'rotation') await rotate(w)
        if (lost === 'deadline') expire(w)
      }
      const result = await tool(w, async (tick) => {
        if (tick !== 1) return
        const res = await next(root, phone)

        taken.push({ status: res.status, text: await res.text() })
      }).call(target(phone.id), call())

      expect(taken).toEqual([{ status: 204, text: '' }])
      expect(result).toMatchObject({ ok: false, error: { code: 'failed' } })
      expect(w.pending.docs).toEqual([])
      expect(w.held()).toBe(0)
    })
})

const where = () => call('current_location', 'location')

/** Every line the server logged while `run` ran. */
async function logged(run: () => Promise<unknown>): Promise<string> {
  const spies = (['log', 'info', 'warn', 'error'] as const).map((level) =>
    spyOn(console, level).mockImplementation(() => {}),
  )

  try {
    await run()

    return spies.flatMap((spy) => spy.mock.calls.map((line) => JSON.stringify(line))).join('\n')
  } finally {
    for (const spy of spies) spy.mockRestore()
  }
}

describe('the location goes back sealed to the one call that asked', () => {
  const HERE = {
    latitude: -12.3456789,
    longitude: 98.7654321,
    accuracyMeters: 1000,
    at: '2026-12-06T10:00:00-03:00',
  }
  const SPOT = ['12.3456789', '98.7654321']
  const SEALING = { operations: { ...OPS, sealed: ['location'] } }

  async function sealingPhone(
    w: World,
    root: Server,
    extra: Record<string, unknown> = SEALING,
  ): Promise<Phone> {
    const { body } = await register(root, extra)
    const phone = { id: String(body.installationId), credential: String(body.credential) }
    const app = 'location' as const

    await w.grants.set({ userId: ANA, teamId: TEAM, botId: BOT, deviceId: phone.id, app }, 'read')

    return phone
  }

  test('an app that seals says so at registration; the marker is no operation', async () => {
    const w = world()
    const root = w.server()
    const sealing = await register(root, SEALING)
    const old = await register(root)
    const hosts = await deviceAppHosts(
      ANA,
      () => Promise.resolve([]),
      (u) => w.installations.list(u),
    )
    const seals = (id: unknown) => hosts.find((host) => host.deviceId === String(id))?.sealsLocation

    expect(sealing.body.operations).toContain('location.current_location')
    expect(sealing.body.operations).not.toContain('sealed.location')
    expect(sealing.body).not.toHaveProperty('sealsLocation')
    expect([seals(sealing.body.installationId), seals(old.body.installationId)]).toEqual([
      true,
      undefined,
    ])
  })

  test('an app from before the seal is never asked: unsupported, nothing held, sent or written', async () => {
    const w = world()
    const root = w.server()
    const phone = await sealingPhone(w, root, {})
    const result = await tool(w, () => Promise.resolve()).call(target(phone.id), where())

    expect(result).toMatchObject({ ok: false, error: { code: 'unsupported' } })
    expect(JSON.stringify(result)).toContain('needs an update')
    expect(w.pending.docs).toEqual([])
    expect(w.bus.published).toEqual([])
    expect(w.held()).toBe(0)
  })

  test('the call carries a key of its own; the coordinate reaches only the tool’s result', async () => {
    const w = world()
    const root = w.server()
    const phone = await sealingPhone(w, root)
    const keys: string[] = []
    const seen: string[] = []
    let result: DeviceAppResult | undefined
    const lines = await logged(async () => {
      for (const _ of [1, 2]) {
        result = await tool(w, async (tick) => {
          if (tick !== 1) return
          const taken = await take(root, phone)

          keys.push(String(taken.seal))
          seen.push(JSON.stringify(w.pending.docs))
          await answer(root, phone, taken.id, sealedOnIphone(String(taken.seal), taken.id, HERE))
          seen.push(JSON.stringify(w.pending.docs))
        }).call(target(phone.id), where())
      }
    })
    const everywhere = [
      ...seen,
      JSON.stringify(w.pending.docs),
      JSON.stringify(w.bus.published),
      lines,
    ]

    expect(result).toEqual({ ok: true, data: HERE })
    expect(keys).toHaveLength(2)
    expect(keys[0]).toMatch(/^[A-Za-z0-9+/]{43}=$/)
    expect(keys[0]).not.toBe(keys[1])
    for (const spot of SPOT) expect(everywhere.join('\n')).not.toContain(spot)
    expect(w.held()).toBe(0)
  })

  test('an answer in the clear or sealed for another call is never used, nor repeated', async () => {
    const w = world()
    const root = w.server()
    const phone = await sealingPhone(w, root)
    const results: DeviceAppResult[] = []

    for (const data of [
      (_key: string) => HERE,
      (key: string) => sealedOnIphone(key, 'call-other', HERE),
    ])
      results.push(
        await tool(w, async (tick) => {
          if (tick !== 1) return
          const taken = await take(root, phone)

          await answer(root, phone, taken.id, data(String(taken.seal)))
        }).call(target(phone.id), where()),
      )

    for (const result of results) {
      expect(result).toMatchObject({ ok: false, error: { code: 'failed' } })
      for (const spot of SPOT) expect(JSON.stringify(result)).not.toContain(spot)
    }
  })

  test('an answer that is not only a sealed box is refused before anything is published', async () => {
    const w = world()
    const root = w.server()
    const phone = await sealingPhone(w, root)
    const post = (id: string, rest: Record<string, unknown>) =>
      root.request(`/mexerica-device-apps/installations/${phone.id}/results/${id}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...withCredential(phone.credential) },
        body: JSON.stringify({ t: 'result', v: 1, id, ...rest }),
      })
    const statuses: number[] = []
    const seen: string[] = []

    for (const data of [
      (_key: string, _id: string) => HERE,
      (key: string, id: string) => ({ ...sealedOnIphone(key, id, HERE), place: HERE }),
      (key: string, id: string) => ({ sealed: { ...sealedOnIphone(key, id, HERE).sealed, HERE } }),
      (key: string, id: string) => ({
        sealed: { ...sealedOnIphone(key, id, HERE).sealed, box: '' },
      }),
    ]) {
      const result = await tool(w, async (tick) => {
        if (tick !== 1) return
        const taken = await take(root, phone)

        statuses.push(
          (await post(taken.id, { ok: true, data: data(String(taken.seal), taken.id) })).status,
        )
        seen.push(JSON.stringify(w.pending.docs))
      }).call(target(phone.id), where())

      expect(result).toMatchObject({ ok: false })
      seen.push(JSON.stringify(result))
    }
    const kinds = w.bus.published.map(({ message }) => (JSON.parse(message) as { t?: string }).t)

    expect(statuses).toEqual([400, 400, 400, 400])
    expect(kinds).not.toContain('result')
    for (const spot of SPOT)
      expect([...seen, JSON.stringify(w.bus.published)].join('\n')).not.toContain(spot)

    const failed = await tool(w, async (tick) => {
      if (tick !== 1) return
      const taken = await take(root, phone)

      await post(taken.id, { ok: false, error: { code: 'failed', message: JSON.stringify(HERE) } })
    }).call(target(phone.id), where())

    expect(failed).toMatchObject({ ok: false, error: { code: 'failed' } })
    for (const spot of SPOT)
      expect(JSON.stringify([failed, w.bus.published, w.pending.docs])).not.toContain(spot)
    expect(w.held()).toBe(0)
  })

  test('the health summary goes the same way: only from an app that seals it, and only to the tool', async () => {
    const w = world()
    const root = w.server()
    const HEALTH = { ...OPS, health: ['status', 'daily_summary', 'raw_samples'] }
    const old = await register(root, { operations: { ...HEALTH, sealed: ['location'] } })
    const fresh = await register(root, {
      operations: { ...HEALTH, sealed: ['location', 'health'] },
    })
    const listed = (body: Record<string, unknown>) =>
      (body.operations as string[]).filter((op) => op.startsWith('health.'))

    expect(listed(old.body)).toEqual([])
    expect(listed(fresh.body)).toEqual(['health.status', 'health.daily_summary'])

    const ask = () => call('daily_summary', 'health')
    const phoneOf = async (body: Record<string, unknown>): Promise<Phone> => {
      const phone = { id: String(body.installationId), credential: String(body.credential) }

      await w.grants.set(
        { userId: ANA, teamId: TEAM, botId: BOT, deviceId: phone.id, app: 'health' },
        'read',
      )

      return phone
    }
    const refused = await tool(w, () => Promise.resolve()).call(
      target((await phoneOf(old.body)).id),
      ask(),
    )

    expect(refused).toMatchObject({ ok: false, error: { code: 'unsupported' } })
    expect(JSON.stringify(refused)).toContain('needs an update')

    const phone = await phoneOf(fresh.body)
    const WEEK = { days: [{ date: '2026-12-21', steps: 98431 }] }
    const seen: string[] = []
    let result: DeviceAppResult | undefined
    const lines = await logged(async () => {
      result = await tool(w, async (tick) => {
        if (tick !== 1) return
        const taken = await take(root, phone)

        await answer(root, phone, taken.id, sealedOnIphone(String(taken.seal), taken.id, WEEK))
        seen.push(JSON.stringify(w.pending.docs))
      }).call(target(phone.id), ask())
    })

    expect(result).toEqual({ ok: true, data: WEEK })
    expect([...seen, JSON.stringify(w.bus.published), lines].join('\n')).not.toContain('98431')

    const statuses: number[] = []
    const clear = await tool(w, async (tick) => {
      if (tick !== 1) return
      const taken = await take(root, phone)
      const res = await root.request(
        `/mexerica-device-apps/installations/${phone.id}/results/${taken.id}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...withCredential(phone.credential) },
          body: JSON.stringify({ t: 'result', v: 1, id: taken.id, ok: true, data: WEEK }),
        },
      )

      statuses.push(res.status)
    }).call(target(phone.id), ask())

    expect(statuses).toEqual([400])
    expect(clear).toMatchObject({ ok: false })
    expect(JSON.stringify([clear, w.bus.published])).not.toContain('98431')

    const revoked = await tool(w, async (tick) => {
      if (tick !== 1) return
      const taken = await take(root, phone)

      await w.grants.set(
        { userId: ANA, teamId: TEAM, botId: BOT, deviceId: phone.id, app: 'health' },
        null,
      )
      await answer(root, phone, taken.id, sealedOnIphone(String(taken.seal), taken.id, WEEK))
    }).call(target(phone.id), ask())

    expect(revoked).toMatchObject({ ok: false })
    expect(JSON.stringify(revoked)).not.toContain('98431')
  })

  test('another app’s call carries no key and its answer comes back as sent', async () => {
    const w = world()
    const root = w.server()
    const phone = await enroll(w, root)
    let key: unknown = 'unset'
    const result = await tool(w, async (tick) => {
      if (tick !== 1) return
      const taken = await take(root, phone)

      key = taken.seal
      await answer(root, phone, taken.id)
    }).call(target(phone.id), call())

    expect(result).toEqual(ok)
    expect(key).toBeUndefined()
  })
})

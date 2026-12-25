import { afterEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { attachRuntimeTunnel } from '@/lib/agent/devices/local-runtime/holder'
import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { errorHandler } from '@/lib/errors'

import { deviceStatusOf } from './device-status'
import { askMacStatus } from './mac-transport'
import { READY_DEVICE_APPS } from './policy'
import { createDeviceAppsRoutes } from './routes'
import { refusal } from './transport'

import type { DeviceAppsRouteDeps } from './routes'
import type { BackendFrame } from '@/lib/agent/devices/local-runtime/protocol'
import type { AuthVariables } from '@/middleware/auth'

const TEAM = 'abcdef0123456789abcdef01'
const target = { userId: 'ana', teamId: TEAM, deviceId: 'office' }
const yes = () => Promise.resolve(true)
const wait = () => new Promise((resolve) => setTimeout(resolve, 5))
const open: { closed: () => void }[] = []

afterEach(() => {
  while (open.length > 0) open.pop()?.closed()
})

/** A connected Mac that answers every call with `answer`, and the calls it got. */
async function mac(answer: Record<string, unknown> | null) {
  const bus = createLocalTunnelBus()
  const presence = createMemoryPresenceStore()
  const calls: Record<string, unknown>[] = []
  const holder: { reply?: (frame: unknown) => void } = {}
  const tunnel = await attachRuntimeTunnel(
    'ana',
    'office',
    {
      send: (raw: BackendFrame) => {
        const frame = raw as { t: string; s?: string; d?: string }

        if (frame.t === 'open') setTimeout(() => holder.reply?.({ t: 'opened', s: frame.s }), 1)
        if (frame.t !== 'data' || !frame.d) return
        const call = JSON.parse(frame.d) as Record<string, unknown>

        calls.push(call)
        if (answer)
          setTimeout(
            () =>
              holder.reply?.({
                t: 'data',
                s: frame.s,
                d: JSON.stringify({ t: 'result', v: 1, id: call.id, ...answer }),
              }),
            1,
          )
      },
      close: () => null,
    },
    { bus, presence, isMember: yes, heartbeatMs: 60_000 },
  )

  open.push(tunnel)
  holder.reply = (frame) => {
    tunnel.receive(JSON.stringify(frame))
  }
  holder.reply({ t: 'status', status: { agents: {} } })
  holder.reply({ t: 'pong' })
  await wait()

  return { calls, deps: { bus, presence, timeoutMs: 100 } }
}

describe('asking a Mac what macOS allows', () => {
  test('sends only the status operation, and keeps only known apps and states', async () => {
    const { calls, deps } = await mac({
      ok: true,
      data: {
        apps: {
          calendar: 'authorized',
          reminders: 'denied',
          contacts: 'not_determined',
          notes: 'something new',
          location: 'unsupported',
          mail: 'authorized',
        },
        events: ['must not leave'],
      },
    })
    const status = deviceStatusOf(await askMacStatus(target, yes, deps), READY_DEVICE_APPS)

    expect(calls).toEqual([
      { t: 'call', v: 1, id: expect.any(String), app: 'calendar', op: 'status', args: {} },
    ])
    expect(status).toEqual({
      state: 'ready',
      apps: { calendar: 'authorized', reminders: 'denied', contacts: 'not_determined' },
    })
  })

  test('offline, too old, silent and ended while asking are not the same, and none is a guess', async () => {
    const away = { bus: createLocalTunnelBus(), presence: createMemoryPresenceStore() }
    const old = await mac({
      ok: false,
      error: { code: 'unsupported', message: 'device apps need macOS 14 or later' },
    })
    const silent = await mac(null)
    const removed = await mac({ ok: true, data: { apps: { calendar: 'authorized' } } })
    const no = () => Promise.resolve(false)
    const read = async (deps: Parameters<typeof askMacStatus>[2], still = yes) =>
      deviceStatusOf(await askMacStatus(target, still, deps), READY_DEVICE_APPS)

    expect(await read(away)).toEqual({ state: 'offline' })
    expect(await read(old.deps)).toEqual({ state: 'unsupported' })
    expect(await read(silent.deps)).toEqual({ state: 'unknown' })
    expect(await read(removed.deps, no)).toEqual({ state: 'unknown' })
    expect(removed.calls).toEqual([])
    expect(
      deviceStatusOf(refusal('unsupported', 'unsupported protocol version'), READY_DEVICE_APPS),
    ).toEqual({ state: 'unknown' })
    expect(deviceStatusOf({ ok: true, data: null }, READY_DEVICE_APPS)).toEqual({
      state: 'unknown',
    })
  })
})

function ask(
  { deviceId = 'office', userId = 'ana', teamId = TEAM } = {},
  over: Partial<DeviceAppsRouteDeps> = {},
  caller: 'session' | 'cliToken' | 'agentRun' | 'none' = 'session',
) {
  const asked: unknown[] = []
  const app = new Hono<{ Variables: AuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('userId', userId)
    if (caller === 'session') c.set('sessionId', 'web')
    if (caller === 'cliToken') c.set('cliToken', { id: 't', kind: 'agent' } as never)
    if (caller === 'agentRun') c.set('agentRun', true)
    await next()
  })
  app.route(
    '/',
    createDeviceAppsRoutes({
      settings: () => ({ enabled: true }),
      member: (id) => Promise.resolve(id !== 'gone'),
      hosts: (id) =>
        Promise.resolve(
          id === 'bia'
            ? [{ deviceId: 'bia-mac', label: 'Bia', platform: 'macos' }]
            : [
                { deviceId: 'office', label: 'Office', platform: 'macos' },
                { deviceId: 'phone', label: 'iPhone', platform: 'ios' },
              ],
        ),
      deviceStatus: (to) => {
        asked.push(to)

        return Promise.resolve({ state: 'ready', apps: { calendar: 'authorized' } })
      },
      ...over,
    }),
  )

  return {
    asked,
    response: app.request(
      `/mexerica-device-apps/device-status?teamId=${teamId}&deviceId=${deviceId}`,
    ),
  }
}

describe('the route only asks the person’s own Mac', () => {
  test('their Mac answers, never cached', async () => {
    const { asked, response } = ask()
    const res = await response

    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({ state: 'ready', apps: { calendar: 'authorized' } })
    expect(asked).toEqual([target])
  })

  test('another person’s Mac, a phone, an unknown device or a removed member never gets asked', async () => {
    for (const [who, status] of [
      [{ deviceId: 'bia-mac' }, 404],
      [{ userId: 'bia' }, 404],
      [{ deviceId: 'phone' }, 404],
      [{ deviceId: '' }, 404],
      [{ userId: 'gone' }, 403],
      [{ teamId: 'nope' }, 400],
    ] as const) {
      const { asked, response } = ask(who)

      expect((await response).status).toBe(status)
      expect(asked).toEqual([])
    }
  })

  test('a token, a bot’s run, no session or the feature off is refused', async () => {
    for (const caller of ['cliToken', 'agentRun', 'none'] as const) {
      const { asked, response } = ask({}, {}, caller)

      expect((await response).status).toBe(403)
      expect(asked).toEqual([])
    }
    expect((await ask({}, { settings: () => ({ enabled: false }) }).response).status).toBe(404)
  })
})

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createBotInk } from './bot-ink.ts'
import { desktopRequest } from './session-link.ts'
import type { createSkybergaRuntime } from './runtime.ts'

const grant = {
  userId: 'owner',
  deviceId: 'mac',
  conversationId: 'chat',
  sessionId: 'ink-session',
  generation: 1,
  mode: 'show',
} as const
const packet = {
  teamId: 'team',
  owner: { userId: grant.userId, deviceId: grant.deviceId, conversationId: grant.conversationId },
  grant,
  turnId: 'turn',
}

test('an outside suggestion cannot displace the person’s annotation', async (t) => {
  let clears = 0
  const ink = createBotInk({
    enabled: () => true,
    surface: () => ({
      identity: 'target',
      appPid: 2,
      windowId: 4,
      displayId: 'screen',
      bounds: { x: 0, y: 0, width: 390, height: 205 },
    }),
    overlay: {
      watchInk: async () => true,
      onInkLoss: () => () => {},
      ink: async () => ({ ok: true, drawnIds: ['text'], erased: 0, cleared: 0 }),
      clearInk: async () => ({ cleared: ++clears }),
    },
  })

  t.after(() => ink.dispose())
  const ticket = await ink.issue(grant, 'manual', 'written')

  assert.ok(ticket)
  const life = ink.signalForFrame(ticket.frameId)

  assert.ok(life)
  assert.equal(life.aborted, false)
  assert.equal(
    (
      await ink.submit(
        { ...ticket, ops: [{ op: 'text', x: 18, y: 50, text: 'Olá' }] },
        grant,
        'manual',
      )
    ).ok,
    true,
  )
  assert.equal(await ink.issue(grant, 'model'), null)
  assert.equal(clears, 0)
  await ink.clear('user')
  assert.equal(clears, 1)
  assert.equal(life.aborted, true)
  const next = await ink.issue(grant, 'model')

  assert.ok(next)
  await ink.clear('session', ticket.frameId)
  assert.equal(clears, 1)
  assert.equal(ink.signalForFrame(next.frameId)?.aborted, false)
})

test('device admits a current draw ticket only on its verified window and clears after user stop', async (t) => {
  let now = 1000
  let enabled = true
  let canWatch = true
  const bounds = { x: 100, y: 80, width: 320, height: 240 }
  const start = { identity: 'window-a', appPid: 42, windowId: 3, displayId: 'display', bounds }
  let surface = start
  const sent: unknown[] = []
  const clears: string[] = []
  const watcher: { lose?: (id?: string) => void } = {}
  let finishDraw: (() => void) | undefined
  let hold = false
  const ink = createBotInk({
    now: () => now,
    enabled: () => enabled,
    surface: (current) => (enabled && current.sessionId === grant.sessionId ? surface : null),
    overlay: {
      watchInk: async () => canWatch,
      onInkLoss: (listener) => {
        watcher.lose = listener

        return () => {
          watcher.lose = undefined
        }
      },
      async ink(ops, display, window) {
        sent.push({ ops, display, window })
        if (hold)
          await new Promise<void>((resolve) => {
            finishDraw = resolve
          })

        return { ok: true, drawnIds: ['mark'], erased: 0, cleared: 0 }
      },
      async clearInk(reason) {
        clears.push(reason)

        return { cleared: 1 }
      },
    },
  })

  t.after(() => ink.clear('stop'))
  const request = desktopRequest({
    ink,
    runtime: { controller: { grant: () => grant } } as unknown as ReturnType<
      typeof createSkybergaRuntime
    >,
    binding: () => ({ ...packet.owner, teamId: packet.teamId }),
    current: () => enabled,
    cloudConsent: () => false,
    browserAllowed: () => false,
  })
  const status = await request({ ...packet, op: 'status' })

  assert.deepEqual(status, { grant, cloudConsent: false, contractVersion: '1.5', inkEnabled: true })
  assert.equal(
    await request({ ...packet, op: 'ink-frame', grant: { ...grant, generation: 2 } }),
    null,
  )
  const ticket = (await request({ ...packet, op: 'ink-frame' })) as Awaited<
    ReturnType<typeof ink.issue>
  >

  assert.ok(ticket)
  const draw = { ...ticket, ops: [{ op: 'box', id: 'mark', x: 10, y: 12, w: 30, h: 20 }] }
  const send = (override: Record<string, unknown> = {}) =>
    request({ ...packet, op: 'ink', request: draw, ...override })

  assert.equal(((await send({ request: { ...draw, windowId: 4 } })) as { ok: boolean }).ok, false)
  assert.equal(
    ((await send({ request: { ...draw, frameId: 'invented' } })) as { ok: boolean }).ok,
    false,
  )
  assert.equal(
    (
      (await send({ request: { ...draw, frameSize: { width: 640, height: 240 } } })) as {
        ok: boolean
      }
    ).ok,
    false,
  )
  assert.equal(((await send({ turnId: 'another-turn' })) as { ok: boolean }).ok, false)
  assert.equal(sent.length, 0)
  assert.equal(((await send()) as { ok: boolean }).ok, true)
  assert.deepEqual((sent[0] as { window: unknown }).window, start)
  await ink.clear('user')
  assert.deepEqual(clears, ['user'])
  assert.equal(((await send()) as { ok: boolean }).ok, false)
  assert.equal(sent.length, 1)

  const next = await ink.issue(grant, packet.turnId)

  assert.ok(next)
  surface = { ...start, bounds: { ...bounds, x: bounds.x + 1 } }
  assert.equal((await ink.submit({ ...draw, ...next }, grant, packet.turnId)).ok, false)
  assert.deepEqual(clears, ['user', 'session'])
  surface = start
  const expiry = await ink.issue(grant, packet.turnId)

  assert.ok(expiry)
  now += 8100
  assert.equal((await ink.submit({ ...draw, ...expiry }, grant, packet.turnId)).ok, false)
  enabled = false
  assert.equal(await ink.issue(grant, packet.turnId), null)

  enabled = true
  const undrawn = await ink.issue(grant, packet.turnId)

  assert.ok(undrawn)
  assert.ok(watcher.lose)
  watcher.lose(undrawn.frameId)
  assert.equal((await ink.submit({ ...draw, ...undrawn }, grant, packet.turnId)).ok, false)
  const refreshed = await ink.issue(grant, packet.turnId)

  assert.ok(refreshed)
  assert.notEqual(refreshed.frameId, undrawn.frameId)
  hold = true
  const pending = ink.submit({ ...draw, ...refreshed }, grant, packet.turnId)

  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.ok(finishDraw)
  await ink.clear('user')
  finishDraw()
  assert.equal((await pending).ok, false)
  assert.equal((await ink.submit({ ...draw, ...refreshed }, grant, packet.turnId)).ok, false)
  hold = false
  const longer = await ink.issue(grant, packet.turnId)

  assert.ok(longer)
  assert.equal((await ink.submit({ ...draw, ...longer }, grant, packet.turnId, 6000)).ok, true)
  assert.equal((sent.at(-1) as { ops: { ttlMs: number }[] }).ops[0]?.ttlMs, 6000)
  canWatch = false
  await ink.clear('user')
  assert.equal(await ink.issue(grant, packet.turnId), null)
})

test('a clear or another window during a look leaves nothing drawn, and slow looks do not pile up', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const surface = {
    identity: 'window-a',
    appPid: 42,
    windowId: 3,
    displayId: 'display',
    bounds: { x: 100, y: 80, width: 320, height: 240 },
  }
  let looks = 0
  let answer: ((seen: typeof surface | null) => void) | undefined
  let slow = false
  let drawn = 0
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve))
  const ink = createBotInk({
    now: () => 1000,
    enabled: () => true,
    surface: () => {
      looks++

      return slow
        ? new Promise((resolve) => {
            answer = resolve
          })
        : surface
    },
    overlay: {
      watchInk: async () => true,
      onInkLoss: () => () => {},
      ink: async () => {
        drawn++

        return { ok: true, drawnIds: ['mark'], erased: 0, cleared: 0 }
      },
      clearInk: async () => ({ cleared: 1 }),
    },
  })
  const seen: boolean[] = []

  ink.subscribe((visible) => seen.push(visible))
  const ops = [{ op: 'box', id: 'mark', x: 10, y: 12, w: 30, h: 20 }]
  const first = await ink.issue(grant, 'turn')

  slow = true
  const asked = ink.submit({ ...first, ops }, grant, 'turn')

  await ink.clear('user')
  answer?.(surface)
  assert.equal((await asked).ok, false)
  assert.equal(drawn, 0)

  slow = false
  const second = await ink.issue(grant, 'turn')

  assert.equal((await ink.submit({ ...second, ops }, grant, 'turn')).ok, true)
  assert.deepEqual(seen, [true])
  slow = true
  looks = 0
  t.mock.timers.tick(1200)
  assert.equal(looks, 1)
  answer?.({ ...surface, identity: 'window-b' })
  await settle()
  assert.deepEqual(seen, [true, false])
})

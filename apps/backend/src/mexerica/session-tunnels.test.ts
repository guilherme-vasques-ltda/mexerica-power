import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { holderChannel } from '@/lib/agent/devices/local-runtime/protocol'
import { useDb } from '@/lib/test/doubles/db'
import { runtimeTunnelEvents } from '@/routes/agent/routes-device-runtime'

import { closeSessionTunnels, guardSessionTunnel, sessionIsLive } from './session-tunnels'

import type { SessionTunnelClock } from './session-tunnels'
import type * as dbActual from '@/lib/db'
import type { WSContext } from 'hono/ws'

type Row = { _id: ObjectId; userId: string; expiresAt: Date }
let rows: Row[] = []
let afterFind = () => {}
let failDelete = 0
let deletes = 0
const matches = (row: Row, filter: Record<string, unknown>) => {
  if (filter.userId !== undefined && row.userId !== filter.userId) return false
  const expires = filter.expiresAt as { $gt: Date } | undefined

  if (expires && row.expiresAt <= expires.$gt) return false
  const id = filter._id as ObjectId | { $ne: ObjectId } | undefined

  if (id instanceof ObjectId) return row._id.equals(id)
  if (id) return !row._id.equals(id.$ne)

  return true
}
const remove = async (filter: Record<string, unknown>) => {
  const before = rows.length

  rows = rows.filter((row) => !matches(row, filter))

  return { deletedCount: before - rows.length }
}

useDb({
  db: (() => ({
    collection: () => ({
      deleteOne: async (filter: Record<string, unknown>) => {
        if (++deletes === failDelete) throw new Error('db down')

        return await remove(filter)
      },
      deleteMany: remove,
      findOneAndDelete: async (filter: Record<string, unknown>) => {
        const doc = rows.find((row) => matches(row, filter)) ?? null

        rows = rows.filter((row) => row !== doc)

        return doc
      },
      findOne: async (filter: Record<string, unknown>) =>
        rows.find((row) => matches(row, filter)) ?? null,
      find: (filter: Record<string, unknown>) => ({
        toArray: async () => {
          const found = rows.filter((row) => matches(row, filter))

          afterFind()

          return found
        },
      }),
    }),
  })) as unknown as typeof dbActual.db,
})

const { revokeAllUserSessions, revokeOtherUserSessions, revokeUserSession } =
  await import('@/lib/identity/sessions')

const [a, b, c, other] = [new ObjectId(), new ObjectId(), new ObjectId(), new ObjectId()]
const owned = (id: ObjectId) => (id === other ? 'someone' : 'owner')
const later = () => new Date(Date.now() + 60_000)
const live = async () => true

beforeEach(() => {
  afterFind = () => {}
  failDelete = 0
  deletes = 0
  rows = [a, b, c, other].map((_id) => ({ _id, userId: owned(_id), expiresAt: later() }))
})

async function guardAll() {
  const heard: string[] = []
  const guards = await Promise.all(
    [a, b, c, other].map((id) =>
      guardSessionTunnel(owned(id), id.toHexString(), () => heard.push(id.toHexString()), {
        isLive: live,
      }),
    ),
  )

  return {
    heard: () => heard.toSorted((x, y) => x.localeCompare(y)),
    stop: () => {
      for (const guard of guards) guard.stop()
    },
  }
}

const hex = (...ids: ObjectId[]) =>
  ids.map((id) => id.toHexString()).toSorted((x, y) => x.localeCompare(y))

test('revoking one session tells only the tunnels that session opened', async () => {
  const watch = await guardAll()

  expect(await revokeUserSession('owner', a.toHexString())).toBe(true)
  expect(watch.heard()).toEqual(hex(a))
  expect(await revokeUserSession('owner', other.toHexString())).toBe(false)
  expect(watch.heard()).toEqual(hex(a))
  watch.stop()
})

test('a session id in another case still reaches the tunnel, as authentication names it', async () => {
  const watch = await guardAll()

  expect(await revokeUserSession('owner', b.toHexString().toUpperCase())).toBe(true)
  expect(watch.heard()).toEqual(hex(b))
  expect(await revokeOtherUserSessions('owner', c.toHexString().toUpperCase())).toBe(1)
  expect(watch.heard()).toEqual(hex(a, b))
  watch.stop()
})

test('signing out the other devices closes their tunnels and keeps this one', async () => {
  const watch = await guardAll()

  expect(await revokeOtherUserSessions('owner', a.toHexString())).toBe(2)
  expect(watch.heard()).toEqual(hex(b, c))
  watch.stop()
})

test('a late collective revocation never closes a sign-in made after it', async () => {
  const bus = createLocalTunnelBus()
  const fresh = new ObjectId()

  expect(await revokeOtherUserSessions('owner', a.toHexString())).toBe(2)
  rows.push({ _id: fresh, userId: 'owner', expiresAt: later() })
  const kept = openTunnel(bus, a.toHexString())
  const signedInAfter = openTunnel(bus, fresh.toHexString())

  await Bun.sleep(5)
  // The same revocation arriving late names only the sessions it ended.
  await closeSessionTunnels('owner', [b.toHexString(), c.toHexString()], bus)
  expect(kept.closed).toEqual([])
  expect(signedInAfter.closed).toEqual([])
  for (const { events } of [kept, signedInAfter]) events.onClose(new CloseEvent('close'))
})

test('signing out everywhere closes every tunnel of that person only', async () => {
  const watch = await guardAll()

  await revokeAllUserSessions('owner')
  expect(watch.heard()).toEqual(hex(a, b, c))
  expect(rows.map((row) => row.userId)).toEqual(['someone'])
  watch.stop()
})

test('a session is live only while it exists, is that person’s, and has not expired', async () => {
  expect(await sessionIsLive('owner', a.toHexString())).toBe(true)
  expect(await sessionIsLive('someone', a.toHexString())).toBe(false)
  expect(await sessionIsLive('owner', 'not-an-id')).toBe(false)
  rows[0]!.expiresAt = new Date(Date.now() - 1)
  expect(await sessionIsLive('owner', a.toHexString())).toBe(false)
})

test('a revocation sent while the session is being checked is not lost', async () => {
  const bus = createLocalTunnelBus()
  let heard = 0
  const guard = await guardSessionTunnel(
    'owner',
    a.toHexString(),
    () => {
      heard++
    },
    {
      bus,
      isLive: async () => {
        await closeSessionTunnels('owner', [a.toHexString()], bus)

        return true
      },
    },
  )

  expect(guard.live).toBe(false)
  expect(heard).toBe(1)
})

test('an open tunnel finds a revocation the bus never delivered on its next check', async () => {
  let alive = true
  const ends: string[] = []
  const guard = await guardSessionTunnel('owner', a.toHexString(), (reason) => ends.push(reason), {
    bus: createLocalTunnelBus(),
    isLive: async () => alive,
    recheckMs: 5,
    maxUnverifiedMs: 50,
  })

  expect(guard.live).toBe(true)
  await Bun.sleep(15)
  expect(ends).toEqual([])
  alive = false
  await Bun.sleep(15)
  expect(ends).toEqual(['revoked'])
  guard.stop()
})

test('a tunnel whose session cannot be confirmed for too long ends as unverified', async () => {
  for (const isLive of [
    async () => {
      throw new Error('db down')
    },
    () => new Promise<boolean>(() => {}),
  ]) {
    let calls = 0
    const rechecked = Promise.withResolvers<void>()
    const ends: string[] = []
    // The limit runs on a fake clock: on a busy machine a real 10 ms wait can pass 20 ms.
    const clock = fakeClock()
    const guard = await guardSessionTunnel(
      'owner',
      a.toHexString(),
      (reason) => ends.push(reason),
      {
        bus: createLocalTunnelBus(),
        isLive: async () => {
          if (calls++ === 0) return true
          rechecked.resolve()

          return await isLive()
        },
        recheckMs: 5,
        maxUnverifiedMs: 20,
        clock,
      },
    )

    expect(guard.live).toBe(true)
    await rechecked.promise
    clock.advanceTo(19)
    expect(ends).toEqual([])
    clock.advanceTo(20)
    expect(ends).toEqual(['unverified'])
    guard.stop()
  }
})

function openTunnel(
  bus: ReturnType<typeof createLocalTunnelBus>,
  sessionId?: string,
  isLive: (userId: string, sessionId: string) => Promise<boolean> = live,
  timing: { recheckMs?: number; maxUnverifiedMs?: number; clock?: SessionTunnelClock } = {},
) {
  const closed: unknown[][] = []
  const presence = createMemoryPresenceStore()
  const events = runtimeTunnelEvents(
    'owner',
    'd1',
    { bus, presence, isMember: async () => true },
    undefined,
    sessionId,
    { isLive, ...timing },
  )

  events.onOpen(new Event('open'), {
    send: () => {},
    close: (...args: unknown[]) => {
      closed.push(args)
    },
  } as unknown as WSContext)

  return { closed, events, presence }
}

test('a runtime tunnel closes the moment the session that opened it is revoked', async () => {
  const bus = createLocalTunnelBus()
  const revoked = openTunnel(bus, a.toHexString())
  const kept = openTunnel(bus, b.toHexString())
  const credential = openTunnel(bus)

  await Bun.sleep(5)
  await closeSessionTunnels('owner', [a.toHexString().toUpperCase()], bus)
  await closeSessionTunnels('someone', [b.toHexString()], bus)
  expect(revoked.closed).toContainEqual([4003, 'This sign-in was revoked'])
  expect(kept.closed).toEqual([])
  expect(credential.closed).toEqual([])
  for (const { events } of [revoked, kept, credential]) events.onClose(new CloseEvent('close'))
})

test('a tunnel whose session is already gone never opens', async () => {
  const bus = createLocalTunnelBus()
  const gone = openTunnel(bus, a.toHexString(), async () => false)

  await Bun.sleep(5)
  expect(gone.closed).toEqual([[4003, 'This sign-in was revoked']])
  gone.events.onClose(new CloseEvent('close'))
})

test('a tunnel closes to reconnect, not as revoked, when its session cannot be confirmed', async () => {
  const bus = createLocalTunnelBus()
  let calls = 0
  const unconfirmed = openTunnel(
    bus,
    a.toHexString(),
    async () => {
      if (calls++ === 0) return true
      throw new Error('db down')
    },
    { recheckMs: 5, maxUnverifiedMs: 20 },
  )

  await Bun.sleep(50)
  expect(unconfirmed.closed).toEqual([[1011, 'Could not confirm this sign-in']])
  unconfirmed.events.onClose(new CloseEvent('close'))
})

test('a sign-in made while signing out everywhere is neither deleted nor closed', async () => {
  const made = new ObjectId()
  const heard: string[] = []

  // Once: the sign-in lands between the read and the deletes, and later reads see it.
  afterFind = () => {
    afterFind = () => {}
    rows.push({ _id: made, userId: 'owner', expiresAt: later() })
  }
  const guard = await guardSessionTunnel('owner', made.toHexString(), () => heard.push('made'), {
    isLive: live,
  })

  await revokeAllUserSessions('owner')
  expect(hex(...rows.map((row) => row._id))).toEqual(hex(made, other))
  expect(heard).toEqual([])
  guard.stop()
})

test('a tunnel runs one session check at a time', async () => {
  let calls = 0
  const guard = await guardSessionTunnel('owner', a.toHexString(), () => {}, {
    bus: createLocalTunnelBus(),
    isLive: () => (calls++ === 0 ? Promise.resolve(true) : new Promise<boolean>(() => {})),
    recheckMs: 5,
    maxUnverifiedMs: 1_000,
  })

  await Bun.sleep(50)
  expect(calls).toBe(2)
  guard.stop()
})

test('a socket closed while its tunnel opens never takes the computer, nor sends what it queued', async () => {
  const bus = createLocalTunnelBus()
  const heard: string[] = []
  let confirm = (_live: boolean) => {}
  const opening = openTunnel(
    bus,
    a.toHexString(),
    () =>
      new Promise<boolean>((resolve) => {
        confirm = resolve
      }),
  )

  await opening.presence.claim('owner', 'd1', 'valid', { conn: 'valid', seenAt: Date.now() })
  await bus.subscribe(holderChannel('owner', 'd1'), (raw) => heard.push(raw))
  await Bun.sleep(5)
  opening.events.onMessage(new MessageEvent('message', { data: JSON.stringify({ t: 'pong' }) }))
  opening.events.onClose(new CloseEvent('close'))
  confirm(true)
  await Bun.sleep(20)
  expect(heard).toEqual([])
  expect((await opening.presence.get('owner', 'd1'))?.conn).toBe('valid')
  expect(opening.closed).toEqual([])
})

test('a sign-out that fails midway still closes the tunnels of the sessions it deleted', async () => {
  const guards = await guardAll()

  failDelete = 2
  await expect(revokeAllUserSessions('owner')).rejects.toThrow('db down')
  await Bun.sleep(5)
  expect(guards.heard()).toEqual(hex(a))
  expect(hex(...rows.map((row) => row._id))).toEqual(hex(b, c, other))
  guards.stop()
})

function fakeClock() {
  let at = 0
  let next = 0
  const due = new Map<number, { at: number; run: () => void }>()

  return {
    now: () => at,
    setTimeout: (run: () => void, ms: number) => {
      due.set(++next, { at: at + ms, run })

      return next
    },
    clearTimeout: (handle: unknown) => {
      due.delete(handle as number)
    },
    advanceTo(to: number) {
      at = to
      for (const [handle, timer] of due)
        if (timer.at <= at) {
          due.delete(handle)
          timer.run()
        }
    },
  }
}

function pendingChecks() {
  const answers: ((live: boolean) => void)[] = []
  let calls = 0

  return {
    answers,
    isLive: () =>
      calls++ === 0
        ? Promise.resolve(true)
        : new Promise<boolean>((resolve) => {
            answers.push(resolve)
          }),
  }
}

test('the unconfirmed deadline runs on its own timer from the last confirmation', async () => {
  const clock = fakeClock()
  const checks = pendingChecks()
  const ends: string[] = []
  const guard = await guardSessionTunnel('owner', a.toHexString(), (reason) => ends.push(reason), {
    bus: createLocalTunnelBus(),
    isLive: checks.isLive,
    recheckMs: 5,
    maxUnverifiedMs: 75_000,
    clock,
  })

  expect(guard.live).toBe(true)
  await Bun.sleep(15)
  expect(checks.answers).toHaveLength(1)
  clock.advanceTo(74_900)
  expect(ends).toEqual([])
  clock.advanceTo(75_000)
  expect(ends).toEqual(['unverified'])
  checks.answers[0]?.(true)
  await Bun.sleep(5)
  clock.advanceTo(200_000)
  expect(ends).toEqual(['unverified'])
})

test('a confirmation renews the deadline from when its check started', async () => {
  const clock = fakeClock()
  const checks = pendingChecks()
  const ends: string[] = []
  const guard = await guardSessionTunnel('owner', a.toHexString(), (reason) => ends.push(reason), {
    bus: createLocalTunnelBus(),
    isLive: checks.isLive,
    recheckMs: 5,
    maxUnverifiedMs: 75_000,
    clock,
  })

  clock.advanceTo(30_000)
  await Bun.sleep(15)
  expect(checks.answers).toHaveLength(1)
  clock.advanceTo(74_000)
  checks.answers[0]?.(true)
  await Bun.sleep(1)
  clock.advanceTo(104_900)
  expect(ends).toEqual([])
  clock.advanceTo(105_000)
  expect(ends).toEqual(['unverified'])
  guard.stop()
})

test('closing the socket releases the guard at once, without waiting for the opening check', async () => {
  const bus = createLocalTunnelBus()
  const closing = new AbortController()
  const ends: string[] = []
  const opening = guardSessionTunnel('owner', a.toHexString(), (reason) => ends.push(reason), {
    bus,
    isLive: () => new Promise<boolean>(() => {}),
    signal: closing.signal,
  })

  await Bun.sleep(5)
  closing.abort()
  expect((await opening).live).toBe(false)
  await closeSessionTunnels('owner', [a.toHexString()], bus)
  expect(ends).toEqual([])
})

test('an opening check that confirms only after the deadline refuses the tunnel', async () => {
  for (const [answeredAt, live] of [
    [74_900, true],
    [75_000, false],
  ] as const) {
    const clock = fakeClock()
    const ends: string[] = []
    let confirm = (_live: boolean) => {}
    const opening = guardSessionTunnel('owner', a.toHexString(), (reason) => ends.push(reason), {
      bus: createLocalTunnelBus(),
      isLive: () =>
        new Promise<boolean>((resolve) => {
          confirm = resolve
        }),
      maxUnverifiedMs: 75_000,
      clock,
    })

    await Bun.sleep(5)
    clock.advanceTo(answeredAt)
    confirm(true)
    const guard = await opening

    expect(guard.live).toBe(live)
    expect(guard.reason).toBe(live ? undefined : 'unverified')
    expect(ends).toEqual([])
    guard.stop()
  }
})

test('a tunnel confirmed only after the deadline never attaches, sends nothing, and closes once with 1011', async () => {
  const bus = createLocalTunnelBus()
  const clock = fakeClock()
  const heard: string[] = []
  let confirm = (_live: boolean) => {}
  const late = openTunnel(
    bus,
    a.toHexString(),
    () =>
      new Promise<boolean>((resolve) => {
        confirm = resolve
      }),
    { maxUnverifiedMs: 75_000, clock },
  )

  await late.presence.claim('owner', 'd1', 'valid', { conn: 'valid', seenAt: Date.now() })
  await bus.subscribe(holderChannel('owner', 'd1'), (raw) => heard.push(raw))
  await Bun.sleep(5)
  late.events.onMessage(new MessageEvent('message', { data: JSON.stringify({ t: 'pong' }) }))
  clock.advanceTo(75_000)
  confirm(true)
  await Bun.sleep(20)
  expect(late.closed).toEqual([[1011, 'Could not confirm this sign-in']])
  expect(heard).toEqual([])
  expect((await late.presence.get('owner', 'd1'))?.conn).toBe('valid')
  late.events.onClose(new CloseEvent('close'))
})

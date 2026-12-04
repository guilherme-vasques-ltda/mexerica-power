import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { useDb } from '@/lib/test/doubles/db'
import { runtimeTunnelEvents } from '@/routes/agent/routes-device-runtime'

import { closeSessionTunnels, guardSessionTunnel, sessionIsLive } from './session-tunnels'

import type * as dbActual from '@/lib/db'
import type { WSContext } from 'hono/ws'

type Row = { _id: ObjectId; userId: string; expiresAt: Date }
let rows: Row[] = []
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
      deleteOne: remove,
      deleteMany: remove,
      findOneAndDelete: async (filter: Record<string, unknown>) => {
        const doc = rows.find((row) => matches(row, filter)) ?? null

        rows = rows.filter((row) => row !== doc)

        return doc
      },
      findOne: async (filter: Record<string, unknown>) =>
        rows.find((row) => matches(row, filter)) ?? null,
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
    heard: () => heard.sort(),
    stop: () => {
      for (const guard of guards) guard.stop()
    },
  }
}

const hex = (...ids: ObjectId[]) => ids.map((id) => id.toHexString()).sort()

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
  let heard = 0
  const guard = await guardSessionTunnel(
    'owner',
    a.toHexString(),
    () => {
      heard++
    },
    { bus: createLocalTunnelBus(), isLive: async () => alive, recheckMs: 5 },
  )

  expect(guard.live).toBe(true)
  await Bun.sleep(15)
  expect(heard).toBe(0)
  alive = false
  await Bun.sleep(15)
  expect(heard).toBe(1)
  guard.stop()
})

function openTunnel(
  bus: ReturnType<typeof createLocalTunnelBus>,
  sessionId?: string,
  isLive = live,
) {
  const closed: unknown[][] = []
  const presence = createMemoryPresenceStore()
  const events = runtimeTunnelEvents(
    'owner',
    'd1',
    { bus, presence, isMember: async () => true },
    undefined,
    sessionId,
    { isLive },
  )

  events.onOpen(new Event('open'), {
    send: () => {},
    close: (...args: unknown[]) => {
      closed.push(args)
    },
  } as unknown as WSContext)

  return { closed, events }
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

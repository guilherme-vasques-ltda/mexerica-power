import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { useDb } from '@/lib/test/doubles/db'
import { runtimeTunnelEvents } from '@/routes/agent/routes-device-runtime'

import { closeSessionTunnels, watchSessionRevocation } from './session-tunnels'

import type * as dbActual from '@/lib/db'
import type { WSContext } from 'hono/ws'

type Row = { _id: ObjectId; userId: string }
let rows: Row[] = []
const matches = (row: Row, filter: Record<string, unknown>) => {
  if (filter.userId !== undefined && row.userId !== filter.userId) return false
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
    collection: () => ({ deleteOne: remove, deleteMany: remove }),
  })) as unknown as typeof dbActual.db,
})

const { revokeAllUserSessions, revokeOtherUserSessions, revokeUserSession } =
  await import('@/lib/identity/sessions')

const [a, b, c, other] = [new ObjectId(), new ObjectId(), new ObjectId(), new ObjectId()]
const owned = (id: ObjectId) => (id === other ? 'someone' : 'owner')

beforeEach(() => {
  rows = [a, b, c, other].map((_id) => ({ _id, userId: owned(_id) }))
})

async function watchAll() {
  const heard: string[] = []
  const stops = await Promise.all(
    [a, b, c, other].map((id) =>
      watchSessionRevocation(owned(id), id.toHexString(), () => heard.push(id.toHexString())),
    ),
  )

  return {
    heard: () => heard.sort(),
    stop: () => {
      for (const stop of stops) stop()
    },
  }
}

const hex = (...ids: ObjectId[]) => ids.map((id) => id.toHexString()).sort()

test('revoking one session tells only the tunnels that session opened', async () => {
  const watch = await watchAll()

  expect(await revokeUserSession('owner', a.toHexString())).toBe(true)
  expect(watch.heard()).toEqual(hex(a))
  expect(await revokeUserSession('owner', other.toHexString())).toBe(false)
  expect(watch.heard()).toEqual(hex(a))
  watch.stop()
})

test('signing out the other devices closes their tunnels and keeps this one', async () => {
  const watch = await watchAll()

  expect(await revokeOtherUserSessions('owner', a.toHexString())).toBe(2)
  expect(watch.heard()).toEqual(hex(b, c))
  watch.stop()
})

test('signing out everywhere closes every tunnel of that person only', async () => {
  const watch = await watchAll()

  await revokeAllUserSessions('owner')
  expect(watch.heard()).toEqual(hex(a, b, c))
  expect(rows.map((row) => row.userId)).toEqual(['someone'])
  watch.stop()
})

test('a runtime tunnel closes the moment the session that opened it is revoked', async () => {
  const bus = createLocalTunnelBus()
  const holder = { bus, presence: createMemoryPresenceStore(), isMember: async () => true }
  const open = (sessionId?: string) => {
    const closed: unknown[][] = []
    const events = runtimeTunnelEvents('owner', 'd1', holder, undefined, sessionId)

    events.onOpen(new Event('open'), {
      send: () => {},
      close: (...args: unknown[]) => {
        closed.push(args)
      },
    } as unknown as WSContext)

    return { closed, events }
  }
  const revoked = open('s1')
  const kept = open('s2')
  const credential = open()

  await Bun.sleep(5)
  await closeSessionTunnels('owner', { sessionId: 's1' }, bus)
  await closeSessionTunnels('someone', {}, bus)
  expect(revoked.closed).toContainEqual([4003, 'This sign-in was revoked'])
  expect(kept.closed).toEqual([])
  expect(credential.closed).toEqual([])
  for (const { events } of [revoked, kept, credential]) events.onClose(new CloseEvent('close'))
})

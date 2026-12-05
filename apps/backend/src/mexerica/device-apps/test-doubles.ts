import {
  credentialMatches,
  hashInstallationCredential,
  newInstallationCredential,
  newInstallationId,
  placeInFreeSlot,
} from './installations'

import type { DeviceAppBodyStore } from './bodies'
import type { DeviceAppCardDoc, DeviceAppCardStore } from './cards'
import type { DeviceAppGrant, DeviceAppGrantKey, DeviceAppGrantStore } from './grants'
import type { DeviceAppInstallation, DeviceAppInstallationStore } from './installations'
import type { PendingCallStore, PendingDeviceAppCall } from './pending'
import type { DeviceAppCall, DeviceAppResult } from './transport'

const same = (a: DeviceAppGrantKey, b: DeviceAppGrantKey) =>
  a.userId === b.userId &&
  a.teamId === b.teamId &&
  a.botId === b.botId &&
  a.deviceId === b.deviceId &&
  a.app === b.app

export function memoryGrantStore(initial: DeviceAppGrant[] = []): DeviceAppGrantStore & {
  rows: DeviceAppGrant[]
} {
  const rows = [...initial]

  return {
    rows,
    access: (key) => Promise.resolve(rows.find((row) => same(row, key))?.access ?? null),
    list: (userId, botId) =>
      Promise.resolve(
        rows.filter((row) => row.userId === userId && (!botId || row.botId === botId)),
      ),
    set: (key, access) => {
      const index = rows.findIndex((row) => same(row, key))

      if (index >= 0) rows.splice(index, 1)
      if (access) rows.push({ ...key, access, updatedAt: new Date(0) })

      return Promise.resolve()
    },
    forgetDevice: (userId, deviceId) => {
      for (let i = rows.length - 1; i >= 0; i -= 1)
        if (rows[i]?.userId === userId && rows[i]?.deviceId === deviceId) rows.splice(i, 1)

      return Promise.resolve()
    },
  }
}

export function memoryCardStore(): DeviceAppCardStore & { docs: DeviceAppCardDoc[] } {
  const docs: DeviceAppCardDoc[] = []
  const find = (id: string) => docs.find((doc) => doc._id === id)

  return {
    docs,
    create: (doc) => {
      docs.push({ ...doc })

      return Promise.resolve()
    },
    status: (id) => Promise.resolve(find(id)?.status ?? null),
    decide: (id, userId, approve, now) => {
      const doc = find(id)

      if (!doc || doc.userId !== userId || doc.status !== 'open' || doc.expiresAt <= now)
        return Promise.resolve(false)
      doc.status = approve ? 'approved' : 'rejected'

      return Promise.resolve(true)
    },
    consume: (id) => {
      const doc = find(id)

      if (doc?.status !== 'approved') return Promise.resolve(false)
      doc.status = 'consumed'

      return Promise.resolve(true)
    },
    expire: (id) => {
      const doc = find(id)

      if (doc?.status === 'open') doc.status = 'expired'

      return Promise.resolve()
    },
  }
}

// Each step yields, so registrations at once interleave the way they do against the database.
const tick = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

export function memoryInstallationStore(
  initial: DeviceAppInstallation[] = [],
): DeviceAppInstallationStore & { rows: DeviceAppInstallation[] } {
  const rows = initial.map((row) => ({ ...row }))
  const find = (userId: string, id: string) =>
    rows.find((row) => row._id === id && row.userId === userId) ?? null

  return {
    rows,
    get: (userId, id) => Promise.resolve(find(userId, id)),
    list: (userId) => Promise.resolve(rows.filter((row) => row.userId === userId)),
    register: async (userId, wanted, fields, now) => {
      const found = wanted ? find(userId, wanted.id) : null

      if (found && credentialMatches(found, wanted?.credential)) {
        Object.assign(found, fields, { lastSeenAt: now })

        return { install: found }
      }
      const credential = newInstallationCredential()
      const base = {
        _id: newInstallationId(),
        userId,
        platform: 'ios' as const,
        ...fields,
        credentialHash: hashInstallationCredential(credential),
        createdAt: now,
        lastSeenAt: now,
      }
      const slot = await placeInFreeSlot(
        async () => {
          await tick()

          return rows.filter((row) => row.userId === userId).map((row) => row.slot)
        },
        async (free) => {
          await tick()
          // The unique index on person and slot.
          if (rows.some((row) => row.userId === userId && row.slot === free)) return false
          rows.push({ ...base, slot: free })

          return true
        },
      )

      return slot === null
        ? null
        : { install: find(userId, base._id) ?? { ...base, slot }, credential }
    },
    touch: (userId, id, now) => {
      const row = find(userId, id)

      if (row) row.lastSeenAt = now

      return Promise.resolve()
    },
    revoke: (userId, id) => {
      const index = rows.findIndex((row) => row._id === id && row.userId === userId)

      if (index >= 0) rows.splice(index, 1)

      return Promise.resolve(index >= 0)
    },
  }
}

/** The pending calls in memory, with the same once-only rules as the collection. */
export function memoryPendingStore(): PendingCallStore & { docs: PendingDeviceAppCall[] } {
  const docs: PendingDeviceAppCall[] = []
  const remove = (doc: PendingDeviceAppCall) => docs.splice(docs.indexOf(doc), 1)

  return {
    docs,
    create: (doc) => {
      docs.push({ ...doc })

      return Promise.resolve()
    },
    get: (id) => {
      const doc = docs.find((d) => d._id === id)

      return Promise.resolve(doc ? { ...doc } : null)
    },
    claim: (userId, installationId, now, leaseMs) => {
      const doc = docs
        .filter(
          (d) =>
            d.userId === userId &&
            d.installationId === installationId &&
            d.status === 'pending' &&
            d.expiresAt > now &&
            d.aliveUntil > now,
        )
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0]

      if (!doc) return Promise.resolve(null)
      doc.status = 'claimed'
      doc.leaseUntil = new Date(now.getTime() + leaseMs)

      return Promise.resolve({ ...doc })
    },
    answer: (userId, installationId, id, now) => {
      const doc = docs.find(
        (d) =>
          d._id === id &&
          d.userId === userId &&
          d.installationId === installationId &&
          d.status === 'claimed' &&
          (d.leaseUntil ?? now) > now,
      )

      if (!doc) return Promise.resolve(false)
      doc.status = 'answered'

      return Promise.resolve(true)
    },
    alive: (id, until) => {
      const doc = docs.find((d) => d._id === id)

      if (doc) doc.aliveUntil = until

      return Promise.resolve()
    },
    drop: (id, status) => {
      const doc = docs.find((d) => d._id === id && d.status === status)

      if (doc) remove(doc)

      return Promise.resolve(Boolean(doc))
    },
    dropInstallation: (userId, installationId) => {
      for (const doc of docs.filter(
        (d) => d.userId === userId && d.installationId === installationId,
      ))
        remove(doc)

      return Promise.resolve()
    },
  }
}

/** Redis in memory: each body kept as the JSON Redis would hold, until it is taken or expires. */
export function memoryBodyStore(
  now: () => Date = () => new Date(),
  available = true,
): DeviceAppBodyStore & { keys: () => string[] } {
  const kept = new Map<string, { raw: string; until: number }>()
  const put = (key: string, value: unknown, ttlMs: number) => {
    kept.set(key, { raw: JSON.stringify(value), until: now().getTime() + ttlMs })

    return Promise.resolve(true)
  }
  const take = <T>(key: string): Promise<T | null> => {
    const entry = kept.get(key)

    kept.delete(key)

    return Promise.resolve(
      entry && entry.until > now().getTime() ? (JSON.parse(entry.raw) as T) : null,
    )
  }

  return {
    keys: () => [...kept.entries()].filter(([, e]) => e.until > now().getTime()).map(([k]) => k),
    available: () => available,
    putCall: (call, ttlMs) => put(`call:${call.id}`, call, ttlMs),
    takeCall: (id) => take<DeviceAppCall>(`call:${id}`),
    putResult: (id, result, ttlMs) => put(`result:${id}`, result, ttlMs),
    takeResult: (id) => take<DeviceAppResult>(`result:${id}`),
    drop: (id) => {
      kept.delete(`call:${id}`)
      kept.delete(`result:${id}`)

      return Promise.resolve()
    },
  }
}

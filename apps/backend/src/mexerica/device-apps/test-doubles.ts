import { newInstallationId } from './installations'

import type { DeviceAppCardDoc, DeviceAppCardStore } from './cards'
import type { DeviceAppGrant, DeviceAppGrantKey, DeviceAppGrantStore } from './grants'
import type { DeviceAppInstallation, DeviceAppInstallationStore } from './installations'
import type { PendingCallStore, PendingDeviceAppCall } from './pending'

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
    register: (userId, wanted, fields, now) => {
      const kept = wanted ? find(userId, wanted) : null

      if (kept) {
        Object.assign(kept, fields, { lastSeenAt: now })

        return Promise.resolve(kept)
      }
      const row: DeviceAppInstallation = {
        _id: newInstallationId(),
        userId,
        platform: 'ios',
        ...fields,
        createdAt: now,
        lastSeenAt: now,
      }

      rows.push(row)

      return Promise.resolve(row)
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
            d.expiresAt > now,
        )
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0]

      if (!doc?.call) return Promise.resolve(null)
      const { call } = doc

      doc.status = 'claimed'
      doc.leaseUntil = new Date(now.getTime() + leaseMs)
      delete doc.call

      return Promise.resolve(call)
    },
    answer: (userId, installationId, id, result, now) => {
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
      doc.result = result

      return Promise.resolve(true)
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

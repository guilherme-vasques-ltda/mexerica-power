import type { DeviceAppCardDoc, DeviceAppCardStore } from './cards'
import type { DeviceAppGrant, DeviceAppGrantKey, DeviceAppGrantStore } from './grants'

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

import type { DeviceAppGrant, DeviceAppGrantKey, DeviceAppGrantStore } from './grants'

const same = (a: DeviceAppGrantKey, b: DeviceAppGrantKey) =>
  a.userId === b.userId && a.botId === b.botId && a.deviceId === b.deviceId && a.app === b.app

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
    set: (key, teamId, access) => {
      const index = rows.findIndex((row) => same(row, key))

      if (index >= 0) rows.splice(index, 1)
      if (access) rows.push({ ...key, teamId, access, updatedAt: new Date(0) })

      return Promise.resolve()
    },
  }
}

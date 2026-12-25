// What choosing one access for several Bots changes, worked out before anything is saved.
import type { DeviceAppAccess, DeviceAppGrant, DeviceAppId } from './contract.ts'
import type { PickerBot } from './picker.ts'

const ORDER: Record<DeviceAppAccess, number> = { none: 0, read: 1, readWrite: 2 }

export type AccessChange = { more: PickerBot[]; less: PickerBot[]; same: PickerBot[] }

export function savedAccess(
  grants: readonly DeviceAppGrant[],
  botId: string,
  deviceId: string | undefined,
  app: DeviceAppId,
): DeviceAppAccess {
  return (
    grants.find((g) => g.botId === botId && g.deviceId === deviceId && g.app === app)?.access ??
    'none'
  )
}

export function accessChange(
  bots: readonly PickerBot[],
  selected: ReadonlySet<string>,
  current: (botId: string) => DeviceAppAccess,
  next: DeviceAppAccess,
): AccessChange {
  const change: AccessChange = { more: [], less: [], same: [] }

  for (const bot of bots) {
    if (!selected.has(bot.sessionId)) continue
    const step = ORDER[next] - ORDER[current(bot.sessionId)]

    change[step > 0 ? 'more' : step < 0 ? 'less' : 'same'].push(bot)
  }

  return change
}

/** Saves one Bot at a time, each checked by the server, and returns the ones it did not save. */
export async function applyAccess(
  bots: readonly PickerBot[],
  save: (botId: string) => Promise<unknown>,
): Promise<PickerBot[]> {
  const failed: PickerBot[] = []

  for (const bot of bots) {
    try {
      await save(bot.sessionId)
    } catch {
      failed.push(bot)
    }
  }

  return failed
}

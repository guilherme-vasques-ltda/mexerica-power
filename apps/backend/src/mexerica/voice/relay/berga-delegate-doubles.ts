import { bergaDriveLive } from './berga-drive'

import type { DelegateStore, DelegateWait } from './berga-delegate-store'
import type { BergaDrive } from './berga-drive'

/** What waits for a call's yes, kept in a test's own map beside the permission, by the same rules. */
export function memoryDelegateStore(kept: Map<string, BergaDrive>): DelegateStore {
  const held = (
    userId: string,
    call: { id: string; teamId: string },
    wait: Pick<DelegateWait, 'botId' | 'event'>,
    max: number,
    now: Date,
  ) => {
    const drive = bergaDriveLive(kept.get(userId) ?? null, now)

    return drive?.callId === call.id &&
      drive.teamId === call.teamId &&
      drive.bots.includes(wait.botId) &&
      (!wait.event || drive.actions.includes('event')) &&
      (drive.confirmed ?? 0) < max
      ? drive
      : null
  }
  const waiting = (userId: string, callId: string, now: Date) => {
    const drive = kept.get(userId)

    return drive?.callId === callId && drive.waiting && drive.waiting.until > now
      ? drive.waiting
      : null
  }

  return {
    ask: (userId, call, wait, max, now) => {
      const drive = held(userId, call, wait, max, now)

      if (!drive || (drive.waiting && drive.waiting.until > now)) return Promise.resolve(false)
      drive.waiting = { ...wait }

      return Promise.resolve(true)
    },
    read: (userId, callId, now) => {
      const wait = waiting(userId, callId, now)

      return Promise.resolve(wait ? { ...wait } : null)
    },
    answer: (userId, callId, waitId, yes, now) => {
      const wait = waiting(userId, callId, now)

      if (wait?.waitId !== waitId || wait.answer !== undefined) return Promise.resolve(false)
      wait.answer = yes

      return Promise.resolve(true)
    },
    use: (userId, call, wait, max, now) => {
      const drive = held(userId, call, wait, max, now)

      if (
        drive?.waiting?.waitId !== wait.waitId ||
        drive.waiting.answer !== true ||
        drive.waiting.until <= now
      )
        return Promise.resolve(false)
      delete drive.waiting
      drive.confirmed = (drive.confirmed ?? 0) + 1

      return Promise.resolve(true)
    },
    drop: (userId, waitId) => {
      const drive = kept.get(userId)

      if (drive?.waiting?.waitId === waitId) delete drive.waiting

      return Promise.resolve()
    },
  }
}

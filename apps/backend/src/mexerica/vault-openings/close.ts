// Takes opened Vault items back from their computer. A row goes only once the computer says so.
import { requestInstances } from '@/lib/agent/devices/local-runtime/instances'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'

import { vaultOpenings } from './store'

import type { VaultOpening } from './store'

export type OpeningHost = {
  /** `old`: an app from before openings, which removes its files only after a while. */
  state: (computer: VaultOpening['computer']) => Promise<'ready' | 'old' | 'unknown' | 'offline'>
  close: (opening: VaultOpening, timeoutMs: number) => Promise<unknown>
  /** Whether it was still there. */
  renew: (opening: VaultOpening) => Promise<boolean>
}

const targetOf = ({ computer, userId, teamId }: VaultOpening) => ({
  ...computer,
  actorId: userId,
  teamId,
})

export const openingHost: OpeningHost = {
  state: async ({ userId, deviceId }) => {
    const presence = await runtimePresenceStore().get(userId, deviceId)

    if (!presence) return 'offline'
    if (!presence.status) return 'unknown'

    return presence.status.vaultOpenings ? 'ready' : 'old'
  },
  close: (opening, timeoutMs) =>
    requestInstances(
      targetOf(opening),
      { method: 'vaultClose', openings: [opening._id] },
      { timeoutMs },
    ),
  renew: async (opening) => {
    const { openings } = await requestInstances(
      targetOf(opening),
      { method: 'vaultRenew', openings: [opening._id] },
      {},
    )

    return openings?.includes(opening._id) === true
  },
}

async function gone(opening: VaultOpening, host: OpeningHost, timeoutMs: number) {
  const state = await host.state(opening.computer)

  if (state === 'offline') return false
  // It cannot be asked, and never will answer: what it opened goes by itself, as before.
  if (state !== 'old') await host.close(opening, timeoutMs)

  return true
}

/** Answers those a computer has not said are gone. */
export async function closeVaultOpenings(
  openings: VaultOpening[],
  host = openingHost,
  timeoutMs = 5_000,
): Promise<VaultOpening[]> {
  if (openings.length === 0) return []
  await vaultOpenings().updateMany(
    { _id: { $in: openings.map(({ _id }) => _id) } },
    { $set: { closing: true } },
  )
  const left = await Promise.all(
    openings.map(async (opening) => {
      if (!(await gone(opening, host, timeoutMs).catch(() => false))) return [opening]
      await vaultOpenings().deleteOne({ _id: opening._id })

      return []
    }),
  )

  return left.flat()
}

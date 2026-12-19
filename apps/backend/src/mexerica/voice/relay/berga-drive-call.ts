import { bergaActsAllowed } from '@/config/mexerica-voice'

import { mongoBergaDriveStore } from './berga-drive'

import type { BergaDrive, BergaDriveStore } from './berga-drive'
import type { CallTicket } from './limits'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'

export type CallDriveDeps = {
  /** Kept in the database unless a test passes its own. */
  store?: BergaDriveStore
  isBerga: (sessionId: string) => Promise<boolean>
  now: () => Date
}

/**
 * The permission given before the drive (berga-drive.ts), for the life of one call. The call takes
 * it once, as it opens, and never again: one given while the call is on is for the next call, and
 * is not picked up by this one. Only a call that can use it takes it: with the server switch on,
 * to the Berga's own conversation, in a team, on a provider that places words in time, since a
 * spoken yes needs that proof. Any other call leaves it free for the one that can.
 *
 * When the call is over, however it ended, the permission ends with it. If the server stops before
 * that, it stays tied to a call that no longer exists: no other call can take it, and it lapses.
 *
 * Taking it allows nothing by itself, and nothing reads it during the call yet.
 */
export function bergaDriveOfCall(
  ticket: CallTicket,
  settings: Pick<MexericaVoiceSettings, 'berga' | 'bergaActs' | 'bergaActsFor'>,
  deps: CallDriveDeps,
) {
  const store = () => deps.store ?? mongoBergaDriveStore()
  let taking: Promise<BergaDrive | null> | undefined
  const take = async () => {
    const { teamId } = ticket

    if (
      !bergaActsAllowed(settings, teamId, ticket.userId) ||
      ticket.provider === 'google' ||
      !teamId
    )
      return null
    if (!(await deps.isBerga(ticket.sessionId))) return null

    return store().take(ticket.userId, { id: ticket.id, teamId }, deps.now())
  }

  return {
    /** Once, as the call opens. A failure to read it is no permission; it never stops the call. */
    take: () => {
      taking ??= take().catch(() => null)

      return taking
    },
    /**
     * The call is over: what it took ends, with any request that waited for its yes, and a take
     * that comes after this gets nothing.
     */
    end: async () => {
      taking ??= Promise.resolve(null)
      const took = await taking

      if (took)
        await store()
          .end(ticket.userId, ticket.id)
          .catch(() => undefined)
    },
  }
}

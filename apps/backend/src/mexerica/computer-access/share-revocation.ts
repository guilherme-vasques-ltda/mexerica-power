import { closeActorStreams, revocationUnconfirmed } from '@/lib/agent/devices/box-access'
import { revokeComputerUse } from '@/lib/agent/devices/revoked-turns'

import { settleRevocation } from './revoking'

import type { PendingRevocation } from './revoking'
import type { AgentDevice } from '@/lib/agent/devices/store'

const defaults = {
  close: closeActorStreams,
  settle: settleRevocation,
}

/**
 * Closes what these people have open on a computer after its use list changed. Whoever lost use,
 * now or in an earlier change still waiting, must be confirmed cut off. Someone who had none may
 * go unheard, since a computer that is off has no one listening; any other failure still rejects.
 * Their running turns there are stopped.
 */
export async function revokeShare(
  device: AgentDevice,
  lost: string[],
  teamId: string,
  /** Noted by the change just written, or by an earlier one (revoking.ts). */
  waiting: PendingRevocation[],
  deps: typeof defaults = defaults,
): Promise<void> {
  const pending = new Map(waiting.map((revocation) => [revocation.userId, revocation]))
  const people = [...new Set([...lost, ...pending.keys()])]

  await revokeComputerUse([device], people, teamId, {
    closeStreams: async () => {
      const results = await Promise.allSettled(
        people.map(async (actorId) => {
          const heard = await deps.close(device, actorId, teamId)
          const required = pending.get(actorId)

          if (!required) return
          if (!heard) throw revocationUnconfirmed()
          await deps.settle(device, required)
        }),
      )
      const failed = results.find((result) => result.status === 'rejected')

      if (failed) throw failed.reason
    },
  })
}

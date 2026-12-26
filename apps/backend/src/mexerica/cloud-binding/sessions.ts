// Closing what is open on a stock computer. A caller confirms its effect only once no tunnel
// remains; processes already running on the host are not reached from here.

import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { holderChannel } from '@/lib/agent/devices/local-runtime/protocol'
import { AppError } from '@/lib/errors'

import type { TunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import type { LocalRuntimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import type { HolderMessage } from '@/lib/agent/devices/local-runtime/protocol'

export type SessionDeps = {
  bus: TunnelBus
  presence: LocalRuntimePresenceStore
  timeoutMs?: number
}

export const liveSessions = (): SessionDeps => ({
  bus: tunnelBus(),
  presence: runtimePresenceStore(),
})

/** `suspend` lets the computer dial again later; `revoke` tells it that it was disconnected. */
export async function closeStockTunnel(
  userId: string,
  deviceId: string,
  kind: 'suspend' | 'revoke',
  { bus, presence, timeoutMs = 3_000 }: SessionDeps = liveSessions(),
): Promise<void> {
  const deadline = Date.now() + timeoutMs

  await bus.publish(
    holderChannel(userId, deviceId),
    JSON.stringify({ t: kind } satisfies HolderMessage),
  )
  while (await presence.get(userId, deviceId)) {
    if (Date.now() >= deadline)
      throw new AppError(
        503,
        'revocation_unconfirmed',
        'Could not confirm the computer was disconnected; try again',
      )
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { allowUnscopedCall } from './session-policy'

export const skybergaEnabled = () => config.mexericaSkyberga.enabled

export function legacyAllowed(
  userId: string,
  deviceId: string,
  ctx: { teamId: string; userId: string },
) {
  return allowUnscopedCall(config.mexericaSkyberga.enabled, async () => {
    const { runtimePresenceStore } = await import('@/lib/agent/devices/local-runtime/presence')
    const presence = await runtimePresenceStore().get(userId, deviceId)

    if (!presence?.status?.skyberga) return false
    const { requestInstances } = await import('@/lib/agent/devices/local-runtime/instances')
    const reply = await requestInstances(
      { userId, deviceId, teamId: ctx.teamId, actorId: ctx.userId },
      { method: 'skyberga', op: 'locked' },
      { timeoutMs: 3000 },
    )

    return reply.skyberga
  })
}

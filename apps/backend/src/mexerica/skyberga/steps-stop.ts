// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { logError } from '@/lib/observability'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type Conversation = { userId: string; sessionId: string; teamId?: string }
/** `turnId`: this turn does nothing more. Without it, only what was asked before `at` is dropped. */
type Stop = { at: number; turnId?: string }
type Deps = {
  devices: (ctx: PreviewToolContext) => Promise<string[]>
  stop: (ctx: PreviewToolContext, deviceId: string, stop: Stop) => Promise<unknown>
}

const live: Deps = {
  devices: async (ctx) => {
    const { config } = await import('@/config')

    if (!config.mexericaSkyberga.enabled) return []
    const { resolveAvailableLocalExecDevices } =
      await import('@/lib/claude-code-preview/preview-tools/local-exec')

    return (await resolveAvailableLocalExecDevices(ctx))
      .filter(({ box, ownerUserId }) => !box && ownerUserId === ctx.userId)
      .map(({ deviceId }) => deviceId)
  },
  stop: async (ctx, deviceId, stop) => {
    const { runtimePresenceStore } = await import('@/lib/agent/devices/local-runtime/presence')
    const presence = await runtimePresenceStore().get(ctx.userId, deviceId)

    if (!presence?.status?.skyberga) return
    const { connect } = await import('./wiring')

    return (await connect(ctx, deviceId))?.request('steps-stop', stop)
  },
}

/**
 * The person stopped the Bot or wrote something new while it works. The steps run on the computer
 * by themselves, so without this one more message could still go out. Never waited on.
 */
export async function stopSkybergaSteps(
  conversation: Conversation,
  deps = live,
  turnId?: string,
): Promise<void> {
  const { userId, sessionId, teamId } = conversation
  const stop = { at: Date.now(), ...(turnId && { turnId }) }

  if (!teamId) return
  const ctx = { userId, sessionId, teamId, locale: 'en' }

  try {
    const devices = await deps.devices(ctx)

    await Promise.all(devices.map((deviceId) => deps.stop(ctx, deviceId, stop)))
  } catch (error) {
    logError('skyberga.steps_stop_failed', error, { session_id: sessionId })
  }
}

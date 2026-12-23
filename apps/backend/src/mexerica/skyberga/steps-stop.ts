// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { logError } from '@/lib/observability'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type Conversation = { userId: string; sessionId: string; teamId?: string }
type Deps = {
  devices: (ctx: PreviewToolContext) => Promise<string[]>
  stop: (ctx: PreviewToolContext, deviceId: string) => Promise<unknown>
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
  stop: async (ctx, deviceId) => {
    const { connect } = await import('./wiring')

    return (await connect(ctx, deviceId))?.request('steps-stop')
  },
}

/**
 * The person stopped the Bot or wrote something new while it works. The steps run on the computer
 * by themselves, so without this one more message could still go out. Never waited on.
 */
export async function stopSkybergaSteps(conversation: Conversation, deps = live): Promise<void> {
  const { userId, sessionId, teamId } = conversation

  if (!teamId) return
  const ctx = { userId, sessionId, teamId, locale: 'en' }

  try {
    const devices = await deps.devices(ctx)

    await Promise.all(devices.map((deviceId) => deps.stop(ctx, deviceId)))
  } catch (error) {
    logError('skyberga.steps_stop_failed', error, { session_id: sessionId })
  }
}

import { InstaboxError } from '@insforge/instabox-sdk'

import { logError } from '@/lib/observability'

import type { Sandbox } from '@insforge/instabox-sdk'

/** Keeps the Box on until paused. The free plan refuses and keeps its idle pause, as expected. */
export async function keepOn(userId: string, deviceId: string, sandbox: Sandbox): Promise<void> {
  await sandbox.setAutoSuspend(0).catch((error: unknown) => {
    const level =
      error instanceof InstaboxError && error.code === 'spec_not_allowed' ? 'warn' : 'error'

    logError('agent.box.idle_pause_kept', error, { user_id: userId, device_id: deviceId }, level)
  })
}

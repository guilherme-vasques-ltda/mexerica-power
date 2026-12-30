// Pauses one computer on a plan without losing what arrives meanwhile. Work is looked for right
// before the pause and again right after it: a message that found the computer still connected
// may have been sent to a machine that was going to sleep, so then it wakes at once. An answer
// instabox never gave is read back from the machine's state, as the pause may have happened.
import { setTimeout as sleep } from 'node:timers/promises'

import { pauseBox, resumeBox } from '@/lib/agent/devices/box-instabox'
import { boxConnection } from '@/lib/agent/devices/box-instabox-account'
import { QUICK_TIMEOUT_MS } from '@/lib/agent/devices/box-instabox-client'
import { resumeAdmitted } from '@/lib/agent/devices/box-start-admission'
import { machineState } from '@/lib/agent/devices/instabox-machines'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { claimRun } from '@/lib/redis'

import { PLAN_IDLE_MS } from './policy'
import { boxWork, heldWork } from './work'

import type { IdleDevice } from './store'
import type { LocalRuntimePresence } from '@/lib/agent/devices/local-runtime/presence'

/** One server at a time pauses a computer; a sweep that overran leaves it to the next minute. */
const PAUSE_CLAIM_MS = 2 * 60_000
/** instabox refuses a start while the pause is still being saved. */
const WAKE_TRIES = 6
const WAKE_WAIT_MS = 5_000

export type PlanPauseDeps = {
  claim: (deviceId: string) => Promise<boolean>
  presence: (device: IdleDevice) => Promise<LocalRuntimePresence | null>
  /** Forgets this connection, so the next message wakes the computer instead of trusting it. */
  forget: (device: IdleDevice, conn: string) => Promise<void>
  work: typeof boxWork
  held: typeof heldWork
  pause: (device: IdleDevice) => Promise<unknown>
  state: (device: IdleDevice) => Promise<string>
  wake: (device: IdleDevice) => Promise<unknown>
  wait: (ms: number) => Promise<unknown>
}

const defaultDeps: PlanPauseDeps = {
  claim: (deviceId) => claimRun(`agent:plan-box-pause:${deviceId}`, PAUSE_CLAIM_MS),
  presence: ({ userId, deviceId }) => runtimePresenceStore().get(userId, deviceId),
  forget: ({ userId, deviceId }, conn) => runtimePresenceStore().clear(userId, deviceId, conn),
  work: boxWork,
  held: heldWork,
  pause: ({ userId, deviceId }) => pauseBox(userId, deviceId),
  state: async ({ box }) => machineState(await boxConnection(box, QUICK_TIMEOUT_MS), box.sandboxId),
  wake: ({ userId, deviceId }) =>
    resumeAdmitted(deviceId, undefined, () => resumeBox(userId, deviceId)),
  wait: (ms) => sleep(ms),
}

async function wakeAgain(device: IdleDevice, reason: string, deps: PlanPauseDeps): Promise<void> {
  logEvent('info', 'agent.box.plan_pause_undone', {
    team_id: device.box.teamId,
    device_id: device.deviceId,
    reason,
  })
  for (let tries = 1; ; tries += 1)
    try {
      await deps.wake(device)

      return
    } catch (error) {
      const pausing = error instanceof AppError && error.code === 'box_busy'

      if (!pausing || tries >= WAKE_TRIES) throw error
      await deps.wait(WAKE_WAIT_MS)
    }
}

/** True once it is paused and nothing needs it; false when it stays on or was woken again. */
export async function pausePlanBox(device: IdleDevice, deps = defaultDeps): Promise<boolean> {
  if (!(await deps.claim(device.deviceId))) return false
  const before = await deps.presence(device)

  if (before?.usedAt !== undefined && Date.now() - before.usedAt < PLAN_IDLE_MS) return false
  if (await deps.work(device, Date.now())) return false
  let lost: unknown

  try {
    await deps.pause(device)
  } catch (error) {
    lost = error
  }
  const stillOn =
    lost !== undefined && (await deps.state(device).catch(() => 'running')) === 'running'
  const after = await deps.presence(device)

  if (after && !stillOn) await deps.forget(device, after.conn)
  const used = (after?.usedAt ?? 0) > (before?.usedAt ?? 0)
  const reason = used ? 'used' : await deps.held(device)

  if (reason) {
    await wakeAgain(device, reason, deps)

    return false
  }
  if (stillOn) throw lost

  return true
}

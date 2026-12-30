// Pauses the computers on a plan, on the deployment's account, that nobody used for 10 minutes
// (MEXERICA_BOX_PLAN_SLEEP, off by default). In use is what sweep.ts counts, plus anything
// waiting on the computer (work.ts), an approval nobody gave yet included. A message, a
// schedule or Resume wakes it, as after any other pause.
import { config } from '@/config'
import { boxesReachable } from '@/lib/agent/devices/box-instabox-client'
import { logError, logEvent } from '@/lib/observability'
import { claimRun } from '@/lib/redis'

import { pausePlanBox } from './plan-pause'
import { PLAN_IDLE_MS } from './policy'
import { noteIdle, planDevices } from './store'
import { checkAccount, idleSweepDeps } from './sweep'
import { boxWork } from './work'

import type { IdleDevice } from './store'
import type { IdleSweepDeps } from './sweep'

const SWEEP_MS = 60_000
const BOXES_AT_ONCE = 5

/** Whether something needs it. Work that ended starts the 10 minutes again, as any use does. */
export async function planBusy(
  device: IdleDevice,
  now = Date.now(),
  work = boxWork,
  note = noteIdle,
): Promise<boolean> {
  const found = await work(device, now)

  if (found)
    logEvent('info', 'agent.box.plan_kept_on', {
      team_id: device.box.teamId,
      device_id: device.deviceId,
      reason: found,
    })
  if (found && found !== 'schedule') await note(device, { servedAt: new Date(now) })

  return found !== undefined
}

export const planSweepDeps: IdleSweepDeps = {
  ...idleSweepDeps,
  devices: planDevices,
  busy: (device) => planBusy(device),
  pause: (device) => pausePlanBox(device),
}

export async function sweepPlanBoxes(now = Date.now(), deps = planSweepDeps): Promise<void> {
  if (!config.box.planSleep || !config.box.instabox) return
  if (!(await claimRun('agent:plan-box-sweep', SWEEP_MS - 5_000))) return
  const devices = await deps.devices()
  const [first] = devices

  if (!first) return
  const running = await deps.running(first.box)
  const listed = { ...deps, running: () => Promise.resolve(running) }

  for (let i = 0; i < devices.length; i += BOXES_AT_ONCE)
    await Promise.all(
      devices
        .slice(i, i + BOXES_AT_ONCE)
        .map((device) => checkAccount([device], now, listed, () => PLAN_IDLE_MS)),
    )
}

export function startPlanBoxSweep(): () => void {
  if (!config.box.planSleep || !boxesReachable()) return () => {}
  let running = false
  const sweep = async () => {
    if (running) return
    running = true
    try {
      await sweepPlanBoxes()
    } catch (error) {
      logError('agent.box.plan_sweep_failed', error)
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => void sweep(), SWEEP_MS)

  timer.unref()

  return () => {
    clearInterval(timer)
  }
}

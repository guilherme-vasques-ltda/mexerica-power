// Every minute, each cloud computer that is on is looked at: one at work gets more time while the
// limits allow it, one nobody uses goes to sleep, and one the provider runs without a record of
// it being on is stopped. It reads the provider's own list, so a computer forgotten by a server
// that stopped is found too.
import { config } from '@/config'
import { logError, logEvent } from '@/lib/observability'
import { claimRun } from '@/lib/redis'

import { ref, sweepExpiredCloudMachines } from '../box-drivers/lifecycle'

import { cloudDriver, sleepCloudComputer } from './computer'
import { cloudWorkDeps } from './deps'
import { closeSpan, openSpans, renewSpan } from './spans'

import type { CloudMachine } from '../box-drivers/machines'
import type { ListedCloudMachine } from '../box-drivers/types'
import type { CloudWorkDeps } from './deps'
import type { CloudWorkSpan } from './spans'

const SWEEP_MS = 60_000

/** Without use or work for this long, it goes to sleep. */
export const IDLE_MS = 10 * 60_000
const RENEW_BEFORE_MS = 15 * 60_000
/** With no more time to give, it stops this long before the provider would cut it off. */
const STOP_BEFORE_MS = 2 * 60_000
/** Installing and joining take less; one not ready by then was left by a server that stopped. */
const START_MS = 15 * 60_000

type Seen = { row: CloudMachine; span: CloudWorkSpan; listed?: ListedCloudMachine }

async function sleepFor(reason: string, row: CloudMachine, deps: CloudWorkDeps) {
  await sleepCloudComputer(row, deps)
  logEvent('info', 'mexerica.cloud_work.slept', {
    team_id: row.teamId,
    cloud_machine_id: row._id,
    reason,
  })
}

async function renew({ row, span }: Seen, now: Date, deps: CloudWorkDeps): Promise<boolean> {
  const limits = await deps.limits(row.teamId, now)
  const answer = limits && (await renewSpan(span, limits, now))

  if (!answer || 'refused' in answer) return false
  await cloudDriver(deps).extend?.(ref(row), answer.until)

  return true
}

async function check(seen: Seen, now: Date, deps: CloudWorkDeps): Promise<void> {
  const { row, span, listed } = seen

  if (!span.readyAt) {
    if (now.getTime() - span.from.getTime() < START_MS) return
    if (!row.deviceId) await deps.lifecycle.machines.markEnding(row._id, now)
    else await sleepFor('start_abandoned', row, deps)

    return
  }
  // It stopped by itself, at its deadline or because the provider lost it: the count ends here.
  if (listed?.state !== 'running') {
    await closeSpan(row._id, now)

    return
  }
  if (!(await deps.limits(row.teamId, now))) return sleepFor('switched_off', row, deps)
  const { userId, deviceId } = row

  if (!deviceId) return
  const busy = await deps.busy(userId, deviceId)
  const used = Math.max((await deps.usedAt(userId, deviceId)) ?? 0, span.readyAt.getTime())

  if (!busy && now.getTime() - used >= IDLE_MS) return sleepFor('idle', row, deps)
  const left = span.until.getTime() - now.getTime()

  if (left >= RENEW_BEFORE_MS || (await renew(seen, now, deps))) return
  if (left < STOP_BEFORE_MS) await sleepFor('no_time_left', row, deps)
}

/** One the provider runs that nothing here counts; its disk is kept, whoever it is from. */
async function stopForgotten(
  listed: ListedCloudMachine[],
  counted: ReadonlySet<string>,
  deps: CloudWorkDeps,
) {
  for (const { machineId, requestId, state } of listed) {
    if (state !== 'running' || (requestId && counted.has(requestId))) continue
    try {
      await cloudDriver(deps).pause?.({ machineId })
      if (requestId) await closeSpan(requestId, deps.now())
      logEvent('warn', 'mexerica.cloud_work.forgotten_stopped', { machine_id: machineId })
    } catch (error) {
      logError('mexerica.cloud_work.forgotten_failed', error, { machine_id: machineId })
    }
  }
}

export async function sweepCloudWork(deps: CloudWorkDeps): Promise<void> {
  const now = deps.now()
  // Listed first: one started after this has its span open by the time the spans are read.
  const listed = (await cloudDriver(deps).listOwn?.()) ?? []
  const spans = await openSpans()
  const rows = new Map((await deps.lifecycle.machines.listWork()).map((row) => [row._id, row]))

  for (const span of spans) {
    const row = rows.get(span.cloudMachineId)

    try {
      if (!row) await closeSpan(span.cloudMachineId, now)
      else if (!row.endingAt)
        await check(
          { row, span, listed: listed.find((one) => one.requestId === row._id) },
          now,
          deps,
        )
    } catch (error) {
      // Not known to be stopped, so it still counts; the next minute looks again.
      logError('mexerica.cloud_work.check_failed', error, {
        team_id: span.teamId,
        cloud_machine_id: span.cloudMachineId,
      })
    }
  }
  await stopForgotten(listed, new Set(spans.map((span) => span.cloudMachineId)), deps)
  await sweepExpiredCloudMachines(deps.lifecycle, now)
}

/** Runs while the provider is configured, also switched off, so nothing is left on. */
export function startCloudWorkSweep(): () => void {
  if (!config.mexericaCloudWork.provider) return () => undefined
  let running = false
  const sweep = async () => {
    if (running || !(await claimRun('mexerica:cloud-work-sweep', SWEEP_MS - 5_000))) return
    running = true
    try {
      await sweepCloudWork(cloudWorkDeps())
    } finally {
      running = false
    }
  }
  const timer = setInterval(
    () =>
      void sweep().catch((error: unknown) => {
        logError('mexerica.cloud_work.sweep_failed', error)
      }),
    SWEEP_MS,
  )

  timer.unref()

  return () => {
    clearInterval(timer)
  }
}

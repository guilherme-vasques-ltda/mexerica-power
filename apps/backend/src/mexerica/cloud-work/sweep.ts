// Every minute, each cloud computer that is on is looked at: one at work gets more time while the
// limits allow it, one nobody uses goes to sleep, and one the provider runs without a record of
// it being on is stopped. It reads the provider's own list, so a computer forgotten by a server
// that stopped is found too.
import { config } from '@/config'
import { logError, logEvent } from '@/lib/observability'
import { claimRun } from '@/lib/redis'

import { ref, sweepExpiredCloudMachines } from '../box-drivers/lifecycle'
import { waitsForKeys } from '../box-drivers/machines'

import { onlyRenewed, renewBases } from './base'
import { isBase } from './base-work'
import { abandonStart, cloudDriver, restartIfNeeded, sleepCloudComputer } from './computer'
import { copyFiles, deliverWork, saveAndSleep } from './deliver'
import { cloudWorkDeps } from './deps'
import { takeBackKeys } from './keys'
import { checkLeftBehind, dropLeftKept } from './left-behind'
import { closeSpan, markSpanReady, markSpanTold, openSpanOf, openSpans, renewSpan } from './spans'
import { checkUndelivered } from './undelivered'

import type { CloudMachine } from '../box-drivers/machines'
import type { ListedCloudMachine } from '../box-drivers/types'
import type { CloudWorkDeps } from './deps'
import type { CloudWorkSpan } from './spans'

const SWEEP_MS = 60_000
const KEPT_SWEEP_MS = 60 * 60_000

/** Without use or work for this long, it goes to sleep. */
export const IDLE_MS = 10 * 60_000
const RENEW_BEFORE_MS = 15 * 60_000
/** With no more time to give, its work stops this long before the provider would cut it off, and its
 * files are kept in that time. */
const STOP_BEFORE_MS = 5 * 60_000
/** Installing (9), starting (5) and joining (3) take less; one not ready by then was left behind. */
const START_MS = 25 * 60_000

type Seen = { row: CloudMachine; span: CloudWorkSpan; listed?: ListedCloudMachine }

async function sleepFor(reason: string, { row, span }: Seen, deps: CloudWorkDeps) {
  // A base keeps its files on its own disk, which only its person lets go.
  if (isBase(row)) await sleepCloudComputer(row, deps, span)
  else if (!(await saveAndSleep(row, span, deps))) return
  logEvent('info', 'mexerica.cloud_work.slept', {
    team_id: row.teamId,
    cloud_machine_id: row._id,
    reason,
  })
}

/** Our deadline moves first, so a provider that did not hear of it is told again next minute. */
async function tell({ row, span }: Seen, until: Date, deps: CloudWorkDeps) {
  await cloudDriver(deps).extend?.(ref(row), until)
  await markSpanTold(span._id, until)
}

async function renew(seen: Seen, now: Date, deps: CloudWorkDeps): Promise<boolean> {
  const { row, span } = seen
  const limits = await deps.limits(row.teamId, now)
  const answer = limits && (await renewSpan(span, limits, now))

  if (!answer || 'refused' in answer) return false
  await tell(seen, answer.until, deps)

  return true
}

async function check(seen: Seen, now: Date, deps: CloudWorkDeps): Promise<void> {
  const { row, span, listed } = seen
  const { userId, deviceId } = row

  if (!span.readyAt) {
    if (now.getTime() - span.from.getTime() < START_MS) return
    if (!deviceId) await deps.lifecycle.machines.markUnjoinedEnding(row._id, now)
    // It joined, and only the server that started it is gone.
    else if ((await deps.usedAt(userId, deviceId)) !== undefined) await markSpanReady(span._id, now)
    else await abandonStart(row, span, deps)

    return
  }
  // It stopped by itself, at its deadline or because the provider lost it: the count ends here.
  // Asked again, since the list may be from before it was started.
  if (listed?.state !== 'running') {
    if ((await cloudDriver(deps).state(ref(row))) === 'running') return
    await closeSpan(span._id, now)
    await restartIfNeeded(row, deps)

    return
  }
  if (!(await deps.limits(row.teamId, now))) return sleepFor('switched_off', seen, deps)
  // Whoever left the team stops using its hours, even with work going on.
  if (!(await deps.isMember(userId, row.teamId))) return sleepFor('left_team', seen, deps)
  if (!deviceId) return
  const busy =
    (row.delivering?.until.getTime() ?? 0) > Date.now() ||
    (!waitsForKeys(row) && (await deps.busy(userId, deviceId)))

  if (!busy && !isBase(row) && (await deliverWork(row, span, deps))) return
  const lastUse = (await deps.usedAt(userId, deviceId)) ?? 0
  const used = Math.max(lastUse, span.readyAt.getTime())

  if (!busy && onlyRenewed(row, span.from, lastUse)) return sleepFor('renewed', seen, deps)

  if (!busy && now.getTime() - used >= IDLE_MS) return sleepFor('idle', seen, deps)
  if (span.untold) await tell(seen, span.until, deps)
  const left = span.until.getTime() - now.getTime()

  const lasts = left >= RENEW_BEFORE_MS || (await renew(seen, now, deps))

  if (!lasts && left < STOP_BEFORE_MS) return sleepFor('no_time_left', seen, deps)
  if (!busy && !isBase(row) && lastUse > (row.copiedAt?.getTime() ?? 0)) await copyFiles(row, deps)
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
      // It may have been started since the list was read.
      if (requestId && (await openSpanOf(requestId))) continue
      // It ran unseen, so what was kept of it may be old.
      if (requestId) await deps.lifecycle.machines.clearSaved(requestId)
      await cloudDriver(deps).pause?.({ machineId })
      logEvent('warn', 'mexerica.cloud_work.forgotten_stopped', { machine_id: machineId })
    } catch (error) {
      logError('mexerica.cloud_work.forgotten_failed', error, { machine_id: machineId })
    }
  }
}

export async function sweepCloudWork(deps: CloudWorkDeps): Promise<void> {
  const now = deps.now()

  try {
    await reconcileManaged(deps, now)
  } finally {
    await sweepExpiredCloudMachines(deps.lifecycle, now)
  }
}

async function reconcileManaged(deps: CloudWorkDeps, now: Date) {
  // Listed first: one started after this has its span open by the time the spans are read.
  const listed = (await cloudDriver(deps).listOwn?.()) ?? []
  const spans = await openSpans()
  const rows = new Map((await deps.lifecycle.machines.listWork()).map((row) => [row._id, row]))

  // Together, so one with much to keep never leaves another past its time.
  await Promise.all(
    spans.map(async (span) => {
      const row = rows.get(span.cloudMachineId)

      try {
        if (!row) await closeSpan(span._id, now)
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
    }),
  )
  await stopForgotten(listed, new Set(spans.map((span) => span.cloudMachineId)), deps)
  await takeBackKeys({}, deps)
  await checkLeftBehind([...rows.values()], deps)
  await checkUndelivered([...rows.values()], deps)
  await renewBases([...rows.values()], deps)
}

/** Keep expiry independent of the managed cloud switch. */
export function startCloudWorkSweep(): () => void {
  let running = false
  const sweep = async () => {
    if (running || !(await claimRun('mexerica:cloud-work-sweep', SWEEP_MS - 5_000))) return
    running = true
    try {
      const deps = cloudWorkDeps()

      // Team-owned SDK machines expire even without a managed Boat account.
      if (!config.mexericaCloudWork.provider) {
        await sweepExpiredCloudMachines(deps.lifecycle, deps.now())

        return
      }
      await sweepCloudWork(deps)
      if (await claimRun('mexerica:cloud-kept-sweep', KEPT_SWEEP_MS))
        await dropLeftKept(cloudWorkDeps())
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

// The cloud computer of one piece of work: ordered the first time, started again after it slept,
// and put to sleep with its disk kept. The team's hours are taken before the provider is asked,
// and one open span per computer is what keeps two servers from starting it at once.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import { BOAT_PROVIDER } from '../box-drivers/boat/driver'
import { hostStartFor } from '../box-drivers/host-start'
import { endCloudMachine, ref } from '../box-drivers/lifecycle'
import { goes, waitsForKeys } from '../box-drivers/machines'

import { markCloudStart, readyCloudDevice, removeCloudDevice } from './device'
import { dropKept, keptFiles } from './kept'
import { prepared } from './package'
import { closeSpan, markSpanReady, openSpan, openSpanOf } from './spans'

import type { CloudMachine } from '../box-drivers/machines'
import type { BoxDriver } from '../box-drivers/types'
import type { CloudWorkDeps } from './deps'
import type { CloudWorkSpan, SpanRefusal } from './spans'

export type CloudWorkOwner = { workId: string; teamId: string; userId: string }

export type CloudStart =
  /** `done` settles once it joined, or failed to; true when it is there. */
  { cloudMachineId: string; done: Promise<boolean> } | { refused: SpanRefusal | 'off' }

const JOIN_TRIES = 90
const JOIN_WAIT_MS = 2_000
/** A record without a computer this old was left by a server that stopped halfway. */
const LEFTOVER_MS = 60_000

export function cloudDriver(deps: CloudWorkDeps): BoxDriver {
  const driver = deps.lifecycle.drivers.boxDriver(BOAT_PROVIDER)

  if (!driver)
    throw new AppError(503, 'box_unavailable', 'Cloud computers are not available on this server.')

  return driver
}

const isDuplicate = (error: unknown) => (error as { code?: unknown }).code === 11_000

/** The work's record as this person may use it; none while it is ending. */
function usable(row: CloudMachine | null, { teamId, userId }: CloudWorkOwner): CloudMachine | null {
  if (row && (row.teamId !== teamId || row.userId !== userId))
    throw new AppError(403, 'forbidden', 'This cloud computer belongs to someone else.')

  return row?.endingAt ? null : row
}

/** Ends a machine no computer joined; false when one just did, which keeps it. */
async function endUnjoined(row: CloudMachine, deps: CloudWorkDeps): Promise<boolean> {
  if (!(await deps.lifecycle.machines.markUnjoinedEnding(row._id, deps.now()))) return false
  await endCloudMachine(deps.lifecycle, row)

  return true
}

/** The work's record, made when it has none; what a stopped server left half-made goes first. */
async function recordOf(owner: CloudWorkOwner, deps: CloudWorkDeps): Promise<CloudMachine | null> {
  const { workId, teamId, userId } = owner
  const { machines } = deps.lifecycle
  const now = deps.now()
  const found = await machines.findByWork(workId)
  const row = usable(found, owner)

  if (found && !row) return null
  if (row?.deviceId) return row
  if (row) {
    const fresh = now.getTime() - row.createdAt.getTime() < LEFTOVER_MS

    if (fresh || (await openSpanOf(row._id))) return row
    const kept = (await endUnjoined(row, deps)) ? null : await machines.findByWork(workId)

    if (kept) return usable(kept, owner)
  }
  const made: CloudMachine = {
    _id: randomUUID(),
    workId,
    teamId,
    userId,
    createdBy: userId,
    provider: BOAT_PROVIDER,
    size: deps.size(),
    ephemeral: false,
    createdAt: now,
  }

  try {
    await machines.insert(made)
  } catch (error) {
    if (!isDuplicate(error)) throw error

    return usable(await machines.findByWork(workId), owner)
  }
  await readyCloudDevice(owner, now)

  return made
}

async function joined(row: CloudMachine, deps: CloudWorkDeps): Promise<boolean> {
  for (let tries = 0; tries < JOIN_TRIES; tries += 1) {
    const now = await deps.lifecycle.machines.find(row._id)

    if (!now || now.endingAt) return false
    if (now.deviceId && (await deps.usedAt(now.userId, now.deviceId)) !== undefined) return true
    await deps.wait(JOIN_WAIT_MS)
  }

  return false
}

async function order(row: CloudMachine, stopAfterSeconds: number, deps: CloudWorkDeps) {
  const driver = cloudDriver(deps)
  const { machines, hostEnv } = deps.lifecycle
  const { token, ref: joinTokenRef } = await deps.issueToken(row.userId, row._id)
  const gone = () => new AppError(409, 'box_gone', 'The computer was deleted while being created.')

  if (!(await machines.setJoinToken(row._id, joinTokenRef))) {
    await deps.lifecycle.revokeJoinToken(joinTokenRef)
    throw gone()
  }
  const kept = row.workId
    ? await keptFiles({ workId: row.workId, teamId: row.teamId, userId: row.userId })
    : null
  const stage = kept && (await deps.openStage(row.teamId, kept.size))

  try {
    if (kept && stage) await stage.fill(await kept.read())
    await driver.create({
      label: 'Mexerica Cloud',
      requestId: row._id,
      size: row.size,
      stopAfterSeconds,
      setup: prepared(
        deps.setup(),
        kept && stage ? { url: stage.downloadUrl, sha256: kept.sha256 } : undefined,
      ),
      host: hostStartFor(driver, { ...hostEnv(), NUPHOS_JOIN_TOKEN: token }),
      ordered: async (machineId) => {
        if (!(await machines.setMachine(row._id, machineId))) throw gone()
      },
    })
  } finally {
    await stage?.drop().catch(() => undefined)
  }
}

/**
 * Stops the machine, keeping its disk, and ends the count of `span`. False, with nothing touched,
 * when it was started again since that one was read.
 */
async function stop(
  row: CloudMachine,
  span: CloudWorkSpan | null,
  deps: CloudWorkDeps,
): Promise<boolean> {
  const open = await openSpanOf(row._id)

  if (open && open._id !== span?._id) return false
  await cloudDriver(deps).pause?.(ref(row))
  // Before the count ends, since from then on another start may bring a new connection.
  if (row.deviceId) await deps.forget(row.userId, row.deviceId)
  if (span) await closeSpan(span._id, deps.now())

  return true
}

/**
 * Nothing is left running after a start that failed; a computer that holds work keeps its disk.
 * It is not started again here, whatever waits for it, or one that cannot join would never stop.
 */
async function undo(row: CloudMachine, span: CloudWorkSpan, deps: CloudWorkDeps): Promise<void> {
  if (await endUnjoined(row, deps)) return
  const now = await deps.lifecycle.machines.find(row._id)

  if (now?.deviceId) await stop(now, span, deps)
}

async function bringUp(
  owner: CloudWorkOwner,
  row: CloudMachine,
  span: CloudWorkSpan,
  deps: CloudWorkDeps,
): Promise<boolean> {
  const seconds = Math.floor((span.until.getTime() - deps.now().getTime()) / 1_000)
  const fields = { team_id: row.teamId, user_id: row.userId, cloud_machine_id: row._id }

  try {
    const driver = cloudDriver(deps)

    if (row.machineId)
      await driver.resume?.(ref(row), hostStartFor(driver, deps.lifecycle.hostEnv()), seconds)
    else await order(row, seconds, deps)
    if (!(await joined(row, deps))) throw new Error('The cloud computer did not join in time')
    await markSpanReady(span._id, deps.now())
    deps.arrived(owner)
    logEvent('info', 'mexerica.cloud_work.started', fields)

    return true
  } catch (error) {
    logError('mexerica.cloud_work.start_failed', error, fields)
    // Before its count ends, which is when what waits could start it again (wakeCloudComputer).
    await markCloudStart(owner, deps.now())
    // What cannot be undone now stays recorded, and the sweep undoes it.
    await undo(row, span, deps).catch((failed: unknown) => {
      logError('mexerica.cloud_work.undo_failed', failed, fields)
    })

    return false
  }
}

/** Starts the work's computer, or says why not; one already on or starting is left to it. */
export async function startCloudComputer(
  owner: CloudWorkOwner,
  deps: CloudWorkDeps,
  /** Only so a base keeps its disk: nothing was asked of it. */
  renewing = false,
): Promise<CloudStart> {
  const limits = await deps.limits(owner.teamId, deps.now())

  if (!limits) return { refused: 'off' }
  if (!(await deps.isMember(owner.userId, owner.teamId)))
    throw new AppError(403, 'forbidden', 'Only a member of this team can use its cloud computers.')
  const row = await recordOf(owner, deps)

  if (!row) return { refused: 'busy' }
  const cloudMachineId = row._id
  const { teamId, userId } = owner
  const span = await openSpan({ cloudMachineId, teamId, userId }, limits, deps.now())

  if (!span) return { cloudMachineId, done: joined(row, deps) }
  if ('refused' in span) {
    if (!row.machineId) await endUnjoined(row, deps)

    return span
  }

  // Its disk may have begun to go since the record was read.
  if (goes(await deps.lifecycle.machines.find(cloudMachineId))) {
    await closeSpan(span._id, deps.now())

    return { refused: 'busy' }
  }
  if (renewing) await deps.lifecycle.machines.setRenewed(cloudMachineId, span.from)
  await markCloudStart(owner)

  return { cloudMachineId, done: bringUp(owner, row, span, deps) }
}

/** Stops one whose start was left halfway. What waits is told, or it would start over each time. */
export async function abandonStart(
  row: CloudMachine,
  span: CloudWorkSpan,
  deps: CloudWorkDeps,
): Promise<void> {
  const { workId, teamId, userId } = row

  if (workId) await markCloudStart({ workId, teamId, userId }, deps.now())
  await stop(row, span, deps)
}

/** Ends the computer of this person's work, with its disk and the files kept of it: they deleted it, or the work. */
export async function endCloudWork(owner: CloudWorkOwner, deps: CloudWorkDeps): Promise<void> {
  const row = await deps.lifecycle.machines.findByWork(owner.workId)

  // The same id may name someone else's work by now.
  if (row?.teamId === owner.teamId && row.userId === owner.userId)
    await endCloudMachine(deps.lifecycle, row)
  await removeCloudDevice(owner)
  // Last, so a server still keeping its files sees the computer gone, or has them dropped here.
  await dropKept(owner)
}

/** Starts it again when something has needed it since. */
export async function restartIfNeeded(
  row: CloudMachine,
  deps: CloudWorkDeps,
  since?: Date,
): Promise<void> {
  const { workId, teamId, userId, deviceId } = row

  if (waitsForKeys(row) || !workId || !deviceId || !(await deps.isMember(userId, teamId))) return
  if (await deps.busy(userId, deviceId, since))
    await startCloudComputer({ workId, teamId, userId }, deps)
}

/** Stops the computer. What arrived meanwhile starts it again, so no message waits on one asleep. */
export async function sleepCloudComputer(
  row: CloudMachine,
  deps: CloudWorkDeps,
  /** The time on that the caller decided to end; the current one when not said. */
  decided?: CloudWorkSpan,
): Promise<void> {
  const since = deps.now()
  const span = decided ?? (await openSpanOf(row._id))

  if (await stop(row, span, deps)) await restartIfNeeded(row, deps, since)
}

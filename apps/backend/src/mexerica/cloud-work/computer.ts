// The cloud computer of one piece of work: ordered the first time, started again after it slept,
// and put to sleep with its disk kept. The team's hours are taken before the provider is asked,
// and one open span per computer is what keeps two servers from starting it at once.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import { BOAT_PROVIDER } from '../box-drivers/boat/driver'
import { hostStartFor } from '../box-drivers/host-start'
import { endCloudMachine, ref } from '../box-drivers/lifecycle'

import { closeSpan, markSpanReady, openSpan, openSpanOf } from './spans'

import type { CloudMachine } from '../box-drivers/machines'
import type { BoxDriver } from '../box-drivers/types'
import type { CloudWorkDeps } from './deps'
import type { SpanRefusal } from './spans'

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

/** The work's record, made when it has none; what a stopped server left half-made goes first. */
async function recordOf(
  { workId, teamId, userId }: CloudWorkOwner,
  deps: CloudWorkDeps,
): Promise<CloudMachine | null> {
  const { machines } = deps.lifecycle
  const now = deps.now()
  const row = await machines.findByWork(workId)

  if (row && (row.teamId !== teamId || row.userId !== userId))
    throw new AppError(403, 'forbidden', 'This cloud computer belongs to someone else.')
  if (row?.endingAt) return null
  if (row?.deviceId) return row
  if (row) {
    const fresh = now.getTime() - row.createdAt.getTime() < LEFTOVER_MS

    if (fresh || (await openSpanOf(row._id))) return row
    await endCloudMachine(deps.lifecycle, row)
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

    return machines.findByWork(workId)
  }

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
  await driver.create({
    label: 'Mexerica Cloud',
    requestId: row._id,
    size: row.size,
    stopAfterSeconds,
    setup: deps.setup(),
    host: hostStartFor(driver, { ...hostEnv(), NUPHOS_JOIN_TOKEN: token }),
    ordered: async (machineId) => {
      if (!(await machines.setMachine(row._id, machineId))) throw gone()
    },
  })
}

/** Nothing is left running after a start that failed; a computer that holds work keeps its disk. */
async function undo(row: CloudMachine, deps: CloudWorkDeps): Promise<void> {
  const now = await deps.lifecycle.machines.find(row._id)

  if (!now) return
  if (now.deviceId) await sleepCloudComputer(now, deps)
  else await endCloudMachine(deps.lifecycle, now)
}

async function bringUp(row: CloudMachine, until: Date, deps: CloudWorkDeps): Promise<boolean> {
  const seconds = Math.floor((until.getTime() - deps.now().getTime()) / 1_000)
  const fields = { team_id: row.teamId, user_id: row.userId, cloud_machine_id: row._id }

  try {
    const driver = cloudDriver(deps)

    if (row.machineId)
      await driver.resume?.(ref(row), hostStartFor(driver, deps.lifecycle.hostEnv()), seconds)
    else await order(row, seconds, deps)
    if (!(await joined(row, deps))) throw new Error('The cloud computer did not join in time')
    await markSpanReady(row._id, deps.now())
    logEvent('info', 'mexerica.cloud_work.started', fields)

    return true
  } catch (error) {
    logError('mexerica.cloud_work.start_failed', error, fields)
    // What cannot be undone now stays recorded, and the sweep undoes it.
    await undo(row, deps).catch((failed: unknown) => {
      logError('mexerica.cloud_work.undo_failed', failed, fields)
    })

    return false
  }
}

/** Starts the work's computer, or says why not; one already on or starting is left to it. */
export async function startCloudComputer(
  owner: CloudWorkOwner,
  deps: CloudWorkDeps,
): Promise<CloudStart> {
  const limits = await deps.limits(owner.teamId, deps.now())

  if (!limits) return { refused: 'off' }
  const row = await recordOf(owner, deps)

  if (!row) return { refused: 'busy' }
  const cloudMachineId = row._id
  const { teamId, userId } = owner
  const span = await openSpan({ cloudMachineId, teamId, userId }, limits, deps.now())

  if (!span) return { cloudMachineId, done: joined(row, deps) }
  if ('refused' in span) {
    if (!row.machineId) await endCloudMachine(deps.lifecycle, row)

    return span
  }

  return { cloudMachineId, done: bringUp(row, span.until, deps) }
}

/**
 * Stops the machine, keeping its disk, and ends its count. What arrived while it was stopping
 * starts it again, so no message waits on a computer that sleeps.
 */
export async function sleepCloudComputer(row: CloudMachine, deps: CloudWorkDeps): Promise<void> {
  const since = deps.now()

  await cloudDriver(deps).pause?.(ref(row))
  await closeSpan(row._id, deps.now())
  const { workId, teamId, userId, deviceId } = row

  if (!deviceId) return
  await deps.forget(userId, deviceId)
  if (workId && (await deps.busy(userId, deviceId, since)))
    await startCloudComputer({ workId, teamId, userId }, deps)
}

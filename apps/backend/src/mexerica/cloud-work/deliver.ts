// The end of a cloud computer whose work was delivered: its files are kept and checked first, and
// only then does the machine go, with its disk. Anything that does not work out keeps the machine,
// asleep, with everything on it.
import { logError, logEvent } from '@/lib/observability'

import { endCloudMachine, ref } from '../box-drivers/lifecycle'

import { cloudDriver, sleepCloudComputer } from './computer'
import { keepFiles } from './kept'
import { PACK_COMMAND, readPacked, sendPackage } from './package'

import type { CloudMachine } from '../box-drivers/machines'
import type { CloudWorkDeps } from './deps'
import type { CloudWorkSpan } from './spans'

async function keepFilesOf(row: CloudMachine, workId: string, deps: CloudWorkDeps) {
  const { teamId, userId } = row
  const run = cloudDriver(deps).run

  if (!run) throw new Error('This provider runs no command on its machines')
  const packed = readPacked(await run(ref(row), { command: PACK_COMMAND, envs: {} }))
  const stage = await deps.openStage(teamId, packed.size)

  try {
    await run(ref(row), sendPackage(stage.uploadUrl))
    await keepFiles({ workId, teamId, userId }, packed, await stage.read(), deps.now())
  } finally {
    await stage.drop().catch(() => undefined)
  }
}

/** The machine and its disk go for good; the work stays, and a new message orders the next one. */
export async function endMachineAlone(row: CloudMachine, deps: CloudWorkDeps): Promise<boolean> {
  if (!(await deps.lifecycle.machines.markDelivered(row._id))) return false
  if (row.deviceId) await deps.endSessions(row.userId, row.deviceId)
  await endCloudMachine(deps.lifecycle, row)

  return true
}

/** False, with nothing touched, while its work is not done and handed over. */
export async function deliverWork(
  row: CloudMachine,
  span: CloudWorkSpan,
  deps: CloudWorkDeps,
): Promise<boolean> {
  const { workId, teamId, userId, deviceId } = row
  const since = deps.now()

  if (!workId || !deviceId || !(await deps.delivered(userId, deviceId))) return false
  const fields = { team_id: teamId, cloud_machine_id: row._id }

  try {
    await keepFilesOf(row, workId, deps)
  } catch (error) {
    logError('mexerica.cloud_work.keep_failed', error, fields)
    await deps.lifecycle.machines.setUnkept(row._id, { at: deps.now() })
    await sleepCloudComputer(row, deps, span)

    return true
  }
  // Packing ended the host: nothing is sent there any more. What was asked of it meanwhile was cut
  // short or still waits, so it goes on here, where what it may have begun is.
  await deps.forget(userId, deviceId)
  if (await deps.busy(userId, deviceId, since)) await sleepCloudComputer(row, deps, span)
  else if (await endMachineAlone(row, deps))
    logEvent('info', 'mexerica.cloud_work.delivered', fields)

  return true
}

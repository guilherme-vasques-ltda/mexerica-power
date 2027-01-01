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

export async function deliverWork(
  row: CloudMachine,
  span: CloudWorkSpan,
  deps: CloudWorkDeps,
): Promise<void> {
  const { workId, teamId, userId, deviceId } = row

  if (!workId || !deviceId) return
  const fields = { team_id: teamId, cloud_machine_id: row._id }

  try {
    await keepFilesOf(row, workId, deps)
  } catch (error) {
    logError('mexerica.cloud_work.keep_failed', error, fields)

    return sleepCloudComputer(row, deps, span)
  }
  // Packing ended the host: nothing is sent there any more.
  await deps.forget(userId, deviceId)
  // A reply begun meanwhile was cut short, and that is not delivered work.
  if (!(await deps.delivered(userId, deviceId))) return sleepCloudComputer(row, deps, span)
  await deps.endSessions(userId, deviceId)
  if (!(await deps.lifecycle.machines.markDelivered(row._id))) return
  await endCloudMachine(deps.lifecycle, row)
  logEvent('info', 'mexerica.cloud_work.delivered', fields)
}

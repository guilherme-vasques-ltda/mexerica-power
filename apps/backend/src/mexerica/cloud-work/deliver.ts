// The end of a cloud computer whose work was delivered: its files are kept and checked first, and
// only then does the machine go, with its disk. Anything that does not work out keeps the machine,
// asleep, with everything on it.
import { getAgentDevice } from '@/lib/agent/devices/store'
import { logError, logEvent } from '@/lib/observability'

import { endCloudMachine, ref } from '../box-drivers/lifecycle'

import { cloudDriver, sleepCloudComputer } from './computer'
import { cloudDeviceId } from './device'
import { dropKept, isKept, keepFiles } from './kept'
import { tasksOn } from './left-behind'
import { PACK_COMMAND, readPacked, sendPackage } from './package'
import { openSpanOf } from './spans'

import type { CloudMachine } from '../box-drivers/machines'
import type { CloudWorkOwner } from './computer'
import type { CloudWorkDeps } from './deps'
import type { CloudWorkSpan } from './spans'

/** How often the claim is held, well within the time it lasts. */
const HOLD_MS = 20_000

async function keepFilesOf(row: CloudMachine, owner: CloudWorkOwner, deps: CloudWorkDeps) {
  const run = cloudDriver(deps).run

  if (!run) throw new Error('This provider runs no command on its machines')
  const packed = readPacked(await run(ref(row), { command: PACK_COMMAND, envs: {} }))
  const stage = await deps.openStage(owner.teamId, packed.size)

  try {
    await run(ref(row), sendPackage(stage.uploadUrl))
    const here = await tasksOn(row, cloudDeviceId(owner), [])
    const tasks = [...(row.tasks ?? []), ...here.map(({ sessionId }) => sessionId)]

    await keepFiles(owner, packed, await stage.read(), deps.now(), tasks)
  } finally {
    await stage.drop().catch(() => undefined)
  }

  return packed.sha256
}

/** The machine and its disk go for good; the work stays, and a new message orders the next one. */
async function endAlone(row: CloudMachine, by: string, deps: CloudWorkDeps): Promise<boolean> {
  // Before the machine is said to be going: failing here leaves it as it was, to be asked again.
  if (row.deviceId) await deps.endSessions(row.userId, row.deviceId)
  if (!(await deps.lifecycle.machines.markDelivered(row._id, by))) return false
  await endCloudMachine(deps.lifecycle, row)

  return true
}

/** The same with nothing kept: its person said so, or was told and let the time pass. */
export async function endUnkept(row: CloudMachine, deps: CloudWorkDeps): Promise<boolean> {
  const { machines } = deps.lifecycle
  const by = await machines.claimDelivery(row._id, true)

  if (!by) return false
  try {
    // Looked at with the claim held, as a start looks for the claim once its span is open: whichever
    // comes second sees the other.
    return !(await openSpanOf(row._id)) && (await endAlone(row, by, deps))
  } finally {
    await machines.releaseDelivery(row._id, by)
  }
}

/** With the claim held: no other server packs, keeps or deletes anything of this machine. */
async function handOver(
  row: CloudMachine,
  owner: CloudWorkOwner,
  deviceId: string,
  span: CloudWorkSpan,
  by: string,
  deps: CloudWorkDeps,
): Promise<void> {
  const { machines } = deps.lifecycle
  const { userId, teamId } = owner
  const fields = { team_id: teamId, cloud_machine_id: row._id }
  const since = deps.now()

  try {
    const sha256 = await keepFilesOf(row, owner, deps)

    if (!(await machines.holdDelivery(row._id, by))) {
      // The work was deleted meanwhile, and nothing of it stays. Its computer outlives a machine that
      // another server took over, so that one's package is never mistaken for it.
      if (!(await getAgentDevice(userId, deviceId))) await dropKept(owner)

      return
    }
    // Packing ended the host: nothing is sent there any more. What was asked of it meanwhile was
    // cut short or still waits, so it goes on here, where what it may have begun is.
    await deps.forget(userId, deviceId)
    if (await deps.busy(userId, deviceId, since)) return await sleepCloudComputer(row, deps, span)
    if (!(await isKept(owner, sha256))) throw new Error('The files kept are gone')
  } catch (error) {
    logError('mexerica.cloud_work.keep_failed', error, fields)
    if (!(await machines.holdDelivery(row._id, by))) return
    await machines.setUnkept(row._id, { at: deps.now() })
    await sleepCloudComputer(row, deps, span)

    return
  }
  if (await endAlone(row, by, deps)) logEvent('info', 'mexerica.cloud_work.delivered', fields)
}

/** False, with nothing touched, while its work is not done and handed over. */
export async function deliverWork(
  row: CloudMachine,
  span: CloudWorkSpan,
  deps: CloudWorkDeps,
): Promise<boolean> {
  const { workId, teamId, userId, deviceId } = row
  const { machines } = deps.lifecycle

  if (!workId || !deviceId || !(await deps.delivered(userId, deviceId))) return false
  const by = await machines.claimDelivery(row._id)

  if (!by) return true
  const holding = setInterval(() => {
    void machines.holdDelivery(row._id, by).catch(() => undefined)
  }, HOLD_MS)

  try {
    await handOver(row, { workId, teamId, userId }, deviceId, span, by, deps)
  } finally {
    clearInterval(holding)
    await machines.releaseDelivery(row._id, by)
  }

  return true
}

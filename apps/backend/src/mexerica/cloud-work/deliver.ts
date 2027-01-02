// The files of a cloud computer are kept while it is still on: when its work was delivered, and then
// the machine goes with its disk; before it sleeps, so it may go later without being turned on; and
// as a request ends, in case the machine is lost. What could not be kept and checked keeps the
// machine, with everything on it.
import { getAgentDevice } from '@/lib/agent/devices/store'
import { logError, logEvent } from '@/lib/observability'

import { endCloudMachine, ref } from '../box-drivers/lifecycle'

import { cloudDriver, sleepCloudComputer } from './computer'
import { cloudDeviceId } from './device'
import { dropKept, isKept, keepFiles } from './kept'
import { tasksOn } from './left-behind'
import { CHANGED_COMMAND, COPY_COMMAND, PACK_COMMAND, readPacked, sendPackage } from './package'
import { openSpanOf } from './spans'

import type { CloudMachine } from '../box-drivers/machines'
import type { HostStart } from '../box-drivers/types'
import type { CloudWorkOwner } from './computer'
import type { CloudWorkDeps } from './deps'
import type { CloudWorkSpan } from './spans'

/** How often the claim is held, well within the time it lasts. */
const HOLD_MS = 20_000

function runner(row: CloudMachine, deps: CloudWorkDeps) {
  const run = cloudDriver(deps).run

  if (!run) throw new Error('This provider runs no command on its machines')

  return (host: HostStart) => run(ref(row), host)
}

async function keepFilesOf(
  row: CloudMachine,
  owner: CloudWorkOwner,
  deps: CloudWorkDeps,
  command: string,
) {
  const run = runner(row, deps)
  const packed = readPacked(await run({ command, envs: {} }))
  const stage = await deps.openStage(owner.teamId, packed.size)

  try {
    await run(sendPackage(stage.uploadUrl))
    const here = await tasksOn(row, cloudDeviceId(owner), [])
    const tasks = [...(row.tasks ?? []), ...here.map(({ sessionId }) => sessionId)]

    await keepFiles(owner, packed, await stage.read(), deps.now(), tasks)
  } finally {
    await stage.drop().catch(() => undefined)
  }

  return packed.sha256
}

/** With its host ended, all that is there: what changed since by a program left running is packed again. */
async function keepLast(row: CloudMachine, owner: CloudWorkOwner, deps: CloudWorkDeps) {
  for (let tries = 0; tries < 2; tries += 1) {
    const sha256 = await keepFilesOf(row, owner, deps, PACK_COMMAND)

    if (!(await runner(row, deps)({ command: CHANGED_COMMAND, envs: {} })).trim()) return sha256
  }
  throw new Error('Its files keep changing')
}

/** Runs with the claim on the machine's files, held until it is through; false when another has it. */
async function claimed(
  row: CloudMachine,
  deps: CloudWorkDeps,
  work: (by: string) => Promise<unknown>,
): Promise<boolean> {
  const { machines } = deps.lifecycle
  const by = await machines.claimDelivery(row._id)

  if (!by) return false
  const holding = setInterval(() => {
    void machines.holdDelivery(row._id, by).catch(() => undefined)
  }, HOLD_MS)

  try {
    await work(by)
  } finally {
    clearInterval(holding)
    await machines.releaseDelivery(row._id, by)
  }

  return true
}

/** False once the work was deleted as its files were kept, and then nothing of it stays. Its computer
 * outlives a machine another server took over, so that one's package is never mistaken for it. */
async function stillThere(
  row: CloudMachine,
  owner: CloudWorkOwner,
  by: string,
  deps: CloudWorkDeps,
): Promise<boolean> {
  if (await deps.lifecycle.machines.holdDelivery(row._id, by)) return true
  if (!(await getAgentDevice(owner.userId, cloudDeviceId(owner)))) await dropKept(owner)

  return false
}

/** The machine and its disk go for good; the work stays, and a new message orders the next one. */
async function endAlone(row: CloudMachine, by: string, deps: CloudWorkDeps): Promise<boolean> {
  // Before the machine is said to be going: failing here leaves it as it was, to be asked again.
  if (row.deviceId) await deps.endSessions(row.userId, row.deviceId)
  if (!(await deps.lifecycle.machines.markDelivered(row._id, by))) return false
  await endCloudMachine(deps.lifecycle, row)

  return true
}

/** The same for one asleep: its person said so, or `may` finds that all of it is kept. */
export async function endAsleep(
  row: CloudMachine,
  deps: CloudWorkDeps,
  may: () => Promise<boolean> = async () => true,
): Promise<boolean> {
  const { machines } = deps.lifecycle
  const by = await machines.claimDelivery(row._id, true)

  if (!by) return false
  try {
    // Looked at with the claim held, as a start looks for the claim once its span is open: whichever
    // comes second sees the other.
    return !(await openSpanOf(row._id)) && (await may()) && (await endAlone(row, by, deps))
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
    const sha256 = await keepLast(row, owner, deps)

    if (!(await stillThere(row, owner, by, deps))) return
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

  if (!workId || !deviceId || !(await deps.delivered(userId, deviceId))) return false

  await claimed(row, deps, (by) =>
    handOver(row, { workId, teamId, userId }, deviceId, span, by, deps),
  )

  return true
}

/** Puts it to sleep with its files kept, or known not to be; false while another server has them. */
export async function saveAndSleep(
  row: CloudMachine,
  span: CloudWorkSpan,
  deps: CloudWorkDeps,
): Promise<boolean> {
  const { workId, teamId, userId } = row
  const { machines } = deps.lifecycle

  return claimed(row, deps, async (by) => {
    let sha256: string | undefined

    try {
      if (!workId || !row.deviceId) throw new Error('No computer joined')
      sha256 = await keepLast(row, { workId, teamId, userId }, deps)
    } catch (error) {
      logError('mexerica.cloud_work.save_failed', error, {
        team_id: teamId,
        cloud_machine_id: row._id,
      })
    }
    if (!workId || !(await stillThere(row, { workId, teamId, userId }, by, deps))) return
    if (!sha256) await machines.setUnkept(row._id, { at: deps.now() })
    await sleepCloudComputer(row, deps, span)
    // Only once it is off: on a little longer, it could still have changed something.
    if (sha256) await machines.setSaved(row._id, { span: span._id, sha256 })
  })
}

/** A copy as a request ends, in case the machine is lost before it sleeps. It never lets one go. */
export async function copyFiles(row: CloudMachine, deps: CloudWorkDeps): Promise<void> {
  const { workId, teamId, userId } = row

  if (!workId) return
  const owner = { workId, teamId, userId }

  await deps.lifecycle.machines.setCopied(row._id, deps.now())
  await claimed(row, deps, async (by) => {
    await keepFilesOf(row, owner, deps, COPY_COMMAND).catch((error: unknown) => {
      logError('mexerica.cloud_work.copy_failed', error, {
        team_id: teamId,
        cloud_machine_id: row._id,
      })
    })
    await stillThere(row, owner, by, deps)
  })
}

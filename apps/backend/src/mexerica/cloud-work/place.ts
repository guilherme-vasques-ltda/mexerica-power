// A new piece of work sent to the cloud. Its computer is registered here, offline and without a
// credential, so the conversation has a place at once; the send then waits in the session queue, as
// for any computer that is asleep, and the queue starts the machine (wakeCloudComputer).
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'

import { goes } from '../box-drivers/machines'

import { cloudAvailability, cloudReason } from './availability'
import { startCloudComputer } from './computer'
import { awaitKeys } from './keys'
import { waitsForKeys } from './keys-state'
import { openSpanOf } from './spans'
import { plantCloudDevice } from './device'

import type { AgentDevice } from '@/lib/agent/devices/store'
import type { CloudRefusal } from './availability'
import type { CloudWorkOwner } from './computer'
import type { CloudWorkDeps } from './deps'

const MESSAGES: Record<CloudRefusal, string> = {
  off: 'Cloud computers are not available here.',
  no_plan: 'This team’s plan has no cloud computer hours.',
  no_hours: 'This team has used its cloud computer hours for this month.',
  busy: 'All the cloud computers this team can use are busy. Try again later.',
}

/** The code the session queue reports to whoever sent the message, with the reason for the app. */
const unavailable = (reason: CloudRefusal) =>
  new AppError(409, 'box_unavailable', MESSAGES[reason], { place: 'cloud', reason })

/** The agent a new piece of work runs on in the cloud: Pi, through Mexerica AI. */
export async function placeInCloud(
  owner: CloudWorkOwner,
  deps: CloudWorkDeps,
): Promise<{ agentRuntime: 'pi'; runtimeId: string }> {
  const { available, reason } = await cloudAvailability(owner, deps)

  if (!available) throw unavailable(reason ?? 'off')
  const deviceId = await plantCloudDevice(owner, deps.now())

  return {
    agentRuntime: 'pi',
    runtimeId: localRuntimeId({ userId: owner.userId, deviceId, provider: 'pi' }),
  }
}

/**
 * True while what waits for this computer is to wait on; refused, the queue says why. A start that
 * failed stands for every message sent before it did, so each one starts the computer once at most.
 */
export async function wakeCloudComputer(
  { userId, deviceId, cloudWork }: Pick<AgentDevice, 'userId' | 'deviceId' | 'cloudWork'>,
  deps: CloudWorkDeps,
  /** When the newest message waiting was sent; none when nobody's message asks for it. */
  askedAt?: Date,
): Promise<boolean> {
  if (!cloudWork) return false
  const { workId, teamId } = cloudWork
  const row = await deps.lifecycle.machines.findByWork(workId)

  if ((await deps.usedAt(userId, deviceId)) !== undefined)
    return row !== null && !row.endingAt && (await awaitKeys(row, deps))

  // Its files are safe and only its machine is going: the message waits for the next one.
  if (row?.endingAt) return true
  // Asleep while its person has not answered: a yes, or going without, starts it.
  if (row && waitsForKeys(row) && (await awaitKeys(row, deps))) return true
  const starting = row !== null && (await openSpanOf(row._id)) !== null
  // Read after the count, which a failed start ends only once its failure is kept.
  const failedAt = (await getAgentDevice(userId, deviceId))?.cloudWork?.failedAt

  if (failedAt && !askedAt) return false
  if (failedAt && askedAt && askedAt <= failedAt)
    throw new AppError(503, 'box_unavailable', 'The cloud computer could not start. Try again.')
  // Also while it connects again after a drop.
  if (starting) return true
  if (!(await deps.isMember(userId, teamId))) throw unavailable('off')
  const start = await startCloudComputer({ workId, teamId, userId }, deps)

  if ('refused' in start) {
    // Its disk began to go just now: the message waits for the next machine here too.
    if (row?.machineId && goes(await deps.lifecycle.machines.find(row._id))) return true
    throw unavailable(cloudReason(start.refused))
  }

  return true
}

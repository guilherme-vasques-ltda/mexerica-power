// A new piece of work sent to the cloud. Its computer is registered here, offline and without a
// credential, so the conversation has a place at once; the send then waits in the session queue, as
// for any computer that is asleep, and the queue starts the machine (wakeCloudComputer).
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { AppError } from '@/lib/errors'

import { cloudAvailability, cloudReason } from './availability'
import { startCloudComputer } from './computer'
import { openSpanOf } from './spans'
import { plantCloudDevice } from './device'

import type { AgentDevice } from '@/lib/agent/devices/store'
import type { CloudRefusal } from './availability'
import type { CloudWorkOwner } from './computer'
import type { CloudWorkDeps } from './deps'

/** What waits for a computer that just failed to start is told so, instead of starting it again. */
const FAILED_FOR_MS = 60_000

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

/** True while what waits for this computer is to wait on; refused, the queue says why. */
export async function wakeCloudComputer(
  { userId, deviceId, cloudWork }: Pick<AgentDevice, 'userId' | 'deviceId' | 'cloudWork'>,
  deps: CloudWorkDeps,
): Promise<boolean> {
  if (!cloudWork || (await deps.usedAt(userId, deviceId)) !== undefined) return false
  const { workId, teamId, failedAt } = cloudWork
  const row = await deps.lifecycle.machines.findByWork(workId)

  // Starting, or connecting again after a drop.
  if (row && (await openSpanOf(row._id))) return true
  if (failedAt && deps.now().getTime() - failedAt.getTime() < FAILED_FOR_MS)
    throw new AppError(503, 'box_unavailable', 'The cloud computer could not start. Try again.')
  const start = await startCloudComputer({ workId, teamId, userId }, deps)

  if ('refused' in start) throw unavailable(cloudReason(start.refused))

  return true
}

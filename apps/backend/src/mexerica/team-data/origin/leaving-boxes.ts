// The Boxes of someone who asked to delete their account pause at once, and are deleted only with
// their team's own erasure. Nothing on them is lost: until the account is due the person can still
// sign in and start one again, and it is not paused a second time for the same request.
import { ObjectId } from 'mongodb'

import { pauseBox } from '@/lib/agent/devices/box-instabox'
import { boxConnection } from '@/lib/agent/devices/box-instabox-account'
import { QUICK_TIMEOUT_MS } from '@/lib/agent/devices/box-instabox-client'
import { isRunning } from '@/lib/agent/devices/box-vcpu'
import { machineState } from '@/lib/agent/devices/instabox-machines'
import { agentDevices } from '@/lib/agent/devices/store'
import { teams } from '@/lib/identity/shared'
import { logError } from '@/lib/observability'

import { deletionRequests, othersActive } from './account-teams'

import type { AgentDevice, AgentDeviceBox } from '@/lib/agent/devices/store'

type Box = Pick<AgentDevice, 'userId' | 'deviceId'> & { box: AgentDeviceBox }

const provider = {
  running: async ({ box }: Box) =>
    isRunning(await machineState(await boxConnection(box, QUICK_TIMEOUT_MS), box.sandboxId!)),
  pause: ({ userId, deviceId }: Box): Promise<unknown> => pauseBox(userId, deviceId),
}

const gone = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'not_found'

/** Answers with the Boxes not known to be off: a pause that failed, or one still being created. */
async function pauseTeamBoxes(
  teamIds: string[],
  deps: typeof provider,
  only?: string[],
): Promise<string[]> {
  const boxes = (await agentDevices()
    .find({
      'box.teamId': { $in: teamIds },
      'box.provider': 'instabox',
      ...(only ? { deviceId: { $in: only } } : {}),
    })
    .toArray()) as Box[]
  const left: string[] = []

  for (const box of boxes)
    try {
      if (!box.box.sandboxId) left.push(box.deviceId)
      else if (await deps.running(box)) await deps.pause(box)
    } catch (error) {
      if (gone(error)) continue
      left.push(box.deviceId)
      logError('mexerica.leaving_box.pause_failed', error, {
        team_id: box.box.teamId,
        device_id: box.deviceId,
      })
    }

  return left
}

/**
 * Pauses the Boxes in the teams the person owns alone, once for each request to delete the account.
 * A team someone joined since then goes on, and so do its Boxes.
 */
export async function pauseLeaverBoxes(userId: string, deps = provider): Promise<void> {
  const pending = (await deletionRequests().findOne({ _id: userId }))?.boxesPending

  if (!pending) return
  const oid = new ObjectId(userId)
  const owned = await teams()
    .find({ ownerID: oid, $nor: [othersActive(oid)] }, { projection: { _id: 1 } })
    .toArray()
  const left = await pauseTeamBoxes(
    owned.map((team) => team._id.toHexString()),
    deps,
    pending === true ? undefined : pending,
  )

  await deletionRequests().updateOne(
    { _id: userId },
    left.length ? { $set: { boxesPending: left } } : { $unset: { boxesPending: '' } },
  )
}

/** What a request could not pause, and any Box that runs in a team already deleted. */
export async function pauseLeftBoxes(deps = provider): Promise<void> {
  const waiting = await deletionRequests()
    .find({ boxesPending: { $exists: true } }, { projection: { _id: 1 } })
    .toArray()

  for (const { _id } of waiting) await pauseLeaverBoxes(_id, deps)
  const withBoxes = (await agentDevices().distinct('box.teamId', {
    'box.provider': 'instabox',
  })) as string[]
  const deleted = await teams()
    .find(
      {
        _id: { $in: withBoxes.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id)) },
        deletedAt: { $exists: true },
      },
      { projection: { _id: 1 } },
    )
    .toArray()

  await pauseTeamBoxes(
    deleted.map((team) => team._id.toHexString()),
    deps,
  )
}

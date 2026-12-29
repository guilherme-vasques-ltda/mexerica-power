// Who lost use of a computer through sharing and is not yet confirmed cut off. Noted in the write
// that takes the use away, so asking again still waits for them.
import { randomUUID } from 'node:crypto'

import { agentDevices } from '@/lib/agent/devices/store'

import type { AgentDevice } from '@/lib/agent/devices/store'

/** `write` names the change that noted it: confirming an earlier one never clears a later one. */
export type PendingRevocation = { teamId: string; userId: string; write: string }

const orEmpty = (field: string) => ({ $ifNull: [field, []] })

/**
 * The noted people after a change to this team's use list: those already waiting and those who
 * had use until this write, less whoever may use the computer after it.
 */
export function revokingAfter(
  teamId: string,
  use: { everyone: boolean; userIds: string[] },
  managerIds: string[] | undefined,
  members: string[],
) {
  const ofTeam = (list: string, op: '$eq' | '$ne') => ({
    $filter: { input: orEmpty(list), cond: { [op]: ['$$this.teamId', { $literal: teamId }] } },
  })
  const waiting = { $map: { input: ofTeam('$revoking', '$eq'), in: '$$this.userId' } }
  const managers = managerIds ? { $literal: managerIds } : orEmpty('$$grant.managerIds')
  const owner = { $ifNull: ['$box.createdBy', '$userId'] }
  const cutOff = {
    $setDifference: [
      {
        $setUnion: [
          waiting,
          orEmpty('$$grant.userIds'),
          orEmpty('$$grant.managerIds'),
          { $cond: [{ $eq: ['$$grant.everyone', true] }, { $literal: members }, []] },
        ],
      },
      { $setUnion: [{ $literal: use.userIds }, managers, [owner]] },
    ],
  }

  return {
    $concatArrays: [
      ofTeam('$revoking', '$ne'),
      use.everyone
        ? []
        : {
            $let: {
              vars: { grant: { $arrayElemAt: [ofTeam('$access', '$eq'), 0] } },
              in: {
                $map: {
                  input: cutOff,
                  in: {
                    teamId: { $literal: teamId },
                    userId: '$$this',
                    write: { $literal: randomUUID() },
                  },
                },
              },
            },
          },
    ],
  }
}

export async function pendingRevocations(
  { userId, deviceId }: Pick<AgentDevice, 'userId' | 'deviceId'>,
  teamId: string,
): Promise<PendingRevocation[]> {
  const device = await agentDevices().findOne({ userId, deviceId }, { projection: { revoking: 1 } })

  return (device?.revoking ?? []).filter((pending) => pending.teamId === teamId)
}

export async function settleRevocation(
  { userId, deviceId }: Pick<AgentDevice, 'userId' | 'deviceId'>,
  confirmed: PendingRevocation,
): Promise<void> {
  await agentDevices().updateOne({ userId, deviceId }, { $pull: { revoking: confirmed } })
}

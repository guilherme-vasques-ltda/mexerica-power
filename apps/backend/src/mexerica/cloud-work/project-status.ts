import { agentConversations } from '@/lib/agent/db'
import { readableConversationScope } from '@/lib/agent/db/access'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { isDevicePresent } from '@/lib/agent/devices/presence'
import { agentDevices } from '@/lib/agent/devices/store'

import { mongoCloudMachineStore } from '../box-drivers/machines'

import { openSpanOf } from './spans'

import type { AreaOwner } from '../projects/area-refs'
import type { AgentConversation } from '@/lib/agent/db'
import type { AgentDevice } from '@/lib/agent/devices/store'

type StatusDependencies = {
  devices: (
    teamId: string,
    userId: string,
  ) => Promise<Pick<AgentDevice, 'deviceId' | 'cloudWork'>[]>
  works: (
    owner: AreaOwner,
    sessionIds: string[],
  ) => Promise<Pick<AgentConversation, 'sessionId' | 'runtimeId' | 'title'>[]>
  isPresent: typeof isDevicePresent
  state: typeof cloudWorkState
}

export const projectCloudWorks: StatusDependencies['works'] = (
  { teamId, userId, projectId },
  sessionIds,
) =>
  agentConversations()
    .find(
      readableConversationScope(
        { $and: [{ userId, mexericaProjectId: projectId, sessionId: { $in: sessionIds } }] },
        userId,
        teamId,
      ),
      { projection: { sessionId: 1, runtimeId: 1, title: 1 } },
    )
    .toArray()

async function cloudWorkState(
  teamId: string,
  userId: string,
  work: NonNullable<AgentDevice['cloudWork']>,
  online: boolean,
) {
  const row = await mongoCloudMachineStore().findByWork(work.workId)

  if (row && (row.teamId !== teamId || row.userId !== userId || row.endingAt)) return 'unknown'
  const span = row ? await openSpanOf(row._id) : null

  if (span && span.until.getTime() <= Date.now()) return 'unknown'
  if (span && !span.readyAt) return 'starting'
  if (span) return online ? 'online' : 'unknown'
  if (online) return 'unknown'

  return work.failedAt ? 'failed' : 'offline'
}

const store: StatusDependencies = {
  devices: (teamId: string, userId: string) =>
    agentDevices()
      .find({ userId, 'cloudWork.teamId': teamId }, { projection: { deviceId: 1, cloudWork: 1 } })
      .toArray(),
  works: projectCloudWorks,
  isPresent: isDevicePresent,
  state: cloudWorkState,
}

/** A planted device only counts while an accessible work still uses it. Presence never wakes it. */
export async function projectCloudWork(owner: AreaOwner, deps = store) {
  const devices = (await deps.devices(owner.teamId, owner.userId)).filter(
    ({ cloudWork }) => cloudWork?.teamId === owner.teamId,
  )
  const sessions = devices.flatMap(({ cloudWork }) => (cloudWork ? [cloudWork.workId] : []))

  if (!sessions.length) return []
  const works = new Map((await deps.works(owner, sessions)).map((work) => [work.sessionId, work]))

  return Promise.all(
    devices.flatMap(({ deviceId, cloudWork }) => {
      const runtimeId = localRuntimeId({ userId: owner.userId, deviceId, provider: 'pi' })
      const work = cloudWork && works.get(cloudWork.workId)

      if (work?.runtimeId !== runtimeId || !cloudWork) return []

      return [
        deps.isPresent(owner.userId, deviceId).then(async (online) => ({
          sessionId: work.sessionId,
          title: work.title,
          online,
          state: await deps.state(owner.teamId, owner.userId, cloudWork, online),
        })),
      ]
    }),
  )
}

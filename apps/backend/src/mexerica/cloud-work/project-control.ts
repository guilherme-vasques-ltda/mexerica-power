import { isDevicePresent } from '@/lib/agent/devices/presence'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { boxWork } from '../box-idle/work'
import { mongoCloudMachineStore } from '../box-drivers/machines'

import { cloudAvailability } from './availability'
import { sleepCloudComputer, startCloudComputer } from './computer'
import { cloudWorkAvailabilityDeps, cloudWorkDeps } from './deps'
import { cloudDeviceId } from './device'
import { cloudWorkRuntime } from './place'
import { projectCloudWorks } from './project-status'
import { openSpanOf } from './spans'

import type { AreaOwner } from '../projects/area-refs'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { CloudMachine } from '../box-drivers/machines'
import type { CloudWorkOwner } from './computer'
import type { CloudWorkSpan } from './spans'

const live = {
  works: projectCloudWorks,
  device: getAgentDevice,
  machine: (workId: string) => mongoCloudMachineStore().findByWork(workId),
  span: openSpanOf,
  present: isDevicePresent,
  available: (owner: CloudWorkOwner) => cloudAvailability(owner, cloudWorkAvailabilityDeps),
  busy: async (device: AgentDevice) => (await boxWork(device, Date.now())) !== undefined,
  sleep: (row: CloudMachine, span: CloudWorkSpan) => sleepCloudComputer(row, cloudWorkDeps(), span),
  start: (owner: CloudWorkOwner) => startCloudComputer(owner, cloudWorkDeps()),
}

export async function controlProjectCloudWork(
  project: AreaOwner,
  workId: string,
  action: 'sleep' | 'resume',
  deps = live,
): Promise<void> {
  const { userId, teamId } = project
  const owner = { userId, teamId, workId }
  const deviceId = cloudDeviceId(owner)
  const [works, device, row] = await Promise.all([
    deps.works(project, [workId]),
    deps.device(userId, deviceId),
    deps.machine(workId),
  ])

  if (
    works[0]?.runtimeId !== cloudWorkRuntime(owner) ||
    device?.cloudWork?.workId !== workId ||
    device.cloudWork.teamId !== teamId ||
    (row && (row.teamId !== teamId || row.userId !== userId || row.endingAt))
  )
    throw new AppError(404, 'not_found', 'This work has no computer in Mexerica Cloud')
  const span = row ? await deps.span(row._id) : null

  if (action === 'resume') {
    if (span) return
    const unavailable = () =>
      new AppError(409, 'box_unavailable', 'Mexerica Cloud is unavailable now. Try again later.')

    if (!(await deps.available(owner)).available) throw unavailable()
    const start = await deps.start(owner)

    if ('refused' in start) throw unavailable()
    void start.done.catch((error: unknown) => logError('mexerica.cloud_work.resume_failed', error))

    return
  }

  if (!row || !span) return
  if (!span.readyAt || !(await deps.present(userId, deviceId)) || (await deps.busy(device)))
    throw new AppError(409, 'box_busy', 'The computer cannot be paused while working or starting.')
  await deps.sleep(row, span)
}

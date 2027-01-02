import { createHash } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { BOAT_PROVIDER } from '../box-drivers/boat/driver'
import { mongoCloudMachineStore } from '../box-drivers/machines'
import { cloudWorkAvailabilityDeps } from '../cloud-work/deps'
import { cloudDeviceId } from '../cloud-work/device'
import { openSpanOf } from '../cloud-work/spans'

import type { AgentDevice } from '@/lib/agent/devices/store'
import type { CloudMachine } from '../box-drivers/machines'
import type { CloudWorkSpan } from '../cloud-work/spans'

const live = () => ({
  machine: (workId: string) => mongoCloudMachineStore().findByWork(workId),
  span: openSpanOf,
  member: cloudWorkAvailabilityDeps.isMember,
  limits: cloudWorkAvailabilityDeps.limits,
  now: cloudWorkAvailabilityDeps.now,
})

const unavailable = () => new AppError(404, 'device_not_found', 'Device is not available')

function joinedWork(device: AgentDevice, teamId: string): string {
  const { cloudWork, userId, deviceId } = device

  if (
    !teamId ||
    !userId ||
    device.box ||
    !device.credentialHash ||
    !cloudWork?.workId ||
    cloudWork.failedAt ||
    cloudWork.teamId !== teamId ||
    deviceId !== cloudDeviceId({ teamId, userId, workId: cloudWork.workId })
  )
    throw unavailable()

  return cloudWork.workId
}

// Admission already reserved the time and cost. Checking room for another start could
// reject the very machine that took the team's last slot.
function activeSpan(span: CloudWorkSpan | null, row: CloudMachine, now: Date): string {
  if (
    !span?.open ||
    !span._id ||
    span.to ||
    !span.readyAt ||
    span.cloudMachineId !== row._id ||
    span.userId !== row.userId ||
    span.teamId !== row.teamId ||
    !(span.from <= now && span.readyAt <= now && now < span.until) ||
    (row.expiresAt && row.expiresAt <= now)
  )
    throw unavailable()

  return span._id
}

/** Called after shell access. A work keeps its device id even when its machine is replaced. */
export async function boatBinding(
  device: AgentDevice,
  teamId: string,
  deps = live(),
): Promise<string> {
  const { userId, deviceId } = device
  const workId = joinedWork(device, teamId)
  const [row, member, limits] = await Promise.all([
    deps.machine(workId),
    deps.member(userId, teamId),
    deps.limits(teamId),
  ])

  if (
    !member ||
    !limits ||
    limits.teamSeconds <= 0 ||
    !row?._id ||
    !row.machineId ||
    row.provider !== BOAT_PROVIDER ||
    row.accountId !== undefined ||
    row.workId !== workId ||
    row.teamId !== teamId ||
    row.userId !== userId ||
    row.deviceId !== deviceId ||
    row.endingAt ||
    row.delivered
  )
    throw unavailable()

  const span = await deps.span(row._id)
  const now = deps.now()

  if (row.delivering && row.delivering.until > now) throw unavailable()
  const spanId = activeSpan(span, row, now)

  // A renewal keeps the span. A fresh start requires a new session, even on the same disk.
  return createHash('sha256')
    .update(JSON.stringify([deviceId, row._id, row.machineId, spanId]))
    .digest('hex')
}

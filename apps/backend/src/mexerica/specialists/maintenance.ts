// The Maintenance Agent: asleep and out of every list until the person, from the full-disk notice, or
// their Berga calls it. It has no conversation, no AI and no tool. The Mac's own app measures the
// disk and this keeps the answer, so nothing here or there can remove a file.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logEvent } from '@/lib/observability'

import { deviceAppHosts } from '../device-apps/devices'
import { askMacDisk } from '../device-apps/mac-transport'

import { diskReport, isMeasured } from './report'
import { specialistStore } from './store'

import type { DeviceAppHost } from '../device-apps/devices'
import type { SpecialistRun, SpecialistScope, SpecialistStore } from './store'

export type MaintenanceDeps = {
  enabled: () => boolean
  store: SpecialistStore
  hosts: (userId: string) => Promise<DeviceAppHost[]>
  member: (scope: SpecialistScope) => Promise<boolean>
  ask: typeof askMacDisk
  now: () => Date
}

export const maintenanceDeps: MaintenanceDeps = {
  enabled: () => config.mexericaSpecialists.maintenance,
  store: specialistStore,
  hosts: (userId) => deviceAppHosts(userId),
  member: async ({ userId, teamId }) => Boolean(await getTeamMembership(userId, teamId)),
  ask: askMacDisk,
  now: () => new Date(),
}

/** The person's own Macs; nobody else's computer is ever analyzed. */
export const ownMacs = async (userId: string, deps: MaintenanceDeps = maintenanceDeps) =>
  (await deps.hosts(userId)).filter((host) => host.platform === 'macos')

/**
 * One step of the analysis: what the Mac measured so far. Pass its `scan` to go on with it; it is
 * kept as something the Bot did only once every place is measured.
 */
export async function analyzeSpace(
  scope: SpecialistScope,
  deviceId: string,
  askedBy: SpecialistRun['askedBy'],
  scan?: number,
  deps: MaintenanceDeps = maintenanceDeps,
): Promise<SpecialistRun> {
  if (!deps.enabled())
    throw new AppError(404, 'mexerica_maintenance_disabled', 'This server does not support this')
  const isOn = () => deps.store.isOn(scope.userId, 'maintenance')

  if (!(await isOn()))
    throw new AppError(409, 'maintenance_off', 'The person turned the Maintenance Agent off.')
  const mac = async () => (await ownMacs(scope.userId, deps)).find((m) => m.deviceId === deviceId)
  const host = await mac()

  if (!host) throw new AppError(404, 'device_not_found', 'This is not one of the person’s Macs.')
  const answer = await deps.ask({ ...scope, deviceId }, scan, async () =>
    Boolean((await isOn()) && (await mac()) && (await deps.member(scope))),
  )

  if (!answer || (!answer.ok && answer.error.code === 'device_offline'))
    throw new AppError(409, 'maintenance_offline', 'This Mac is not connected now.')
  if (!answer.ok && answer.error.code === 'unsupported')
    throw new AppError(409, 'maintenance_update', 'Mexerica on this Mac needs an update for this.')
  const report = answer.ok ? diskReport.safeParse(answer.data) : null

  if (!report?.success)
    throw new AppError(502, 'maintenance_failed', 'This Mac could not finish the analysis.')
  const run: SpecialistRun = {
    _id: new ObjectId(),
    ...scope,
    specialist: 'maintenance',
    askedBy,
    device: { id: host.deviceId, label: host.label },
    report: report.data,
    at: deps.now(),
  }

  if (!isMeasured(run.report)) return run
  await deps.store.add(run)

  logEvent('info', 'mexerica.specialist.run', {
    specialist: 'maintenance',
    asked_by: askedBy,
    items: report.data.items.length,
  })

  return run
}

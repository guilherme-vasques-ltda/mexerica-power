// update_box on a machine of a provider with a driver: the machine must be this team's and the
// caller's to act on, and the driver must declare the action.
import { AppError } from '@/lib/errors'

import { DRIVER_METHOD, declaredActions, driverActionOf, isDestructiveBoxAction } from './actions'
import { endCloudMachine, ref, resumeCloudMachine } from './lifecycle'

import type { BoxToolCtx, BoxToolDeps, UpdateBoxInput } from './tool-types'
import type { BoxDriver } from './types'

export function requireBoxDriver(deps: BoxToolDeps, provider: string): BoxDriver {
  const driver = deps.lifecycle.drivers.boxDriver(provider)

  if (!driver) throw new Error(`This server has no computers from ${provider}.`)

  return driver
}

function need<T>(value: T | undefined, field: string, action: string): T {
  if (value === undefined) throw new Error(`Pass ${field} for ${action}.`)

  return value
}

export async function updateDriverBox(
  ctx: BoxToolCtx,
  input: UpdateBoxInput & { provider: string },
  deps: BoxToolDeps,
) {
  const { provider, deviceId, action } = input
  const driver = requireBoxDriver(deps, provider)
  const device = await deps.access(
    ctx,
    deviceId,
    isDestructiveBoxAction(action) ? 'owner' : 'manage',
  )
  const row = await deps.lifecycle.machines.findByDevice(device.userId, deviceId)

  if (row?.teamId !== ctx.teamId || row.provider !== provider || row.endingAt)
    throw new AppError(404, 'not_found', `${deviceId} is not a computer from ${provider} here.`)
  const done = { deviceId, provider, action, done: true }

  if (action === 'delete') return await endCloudMachine(deps.lifecycle, row).then(() => done)
  const driverAction = driverActionOf(action)

  if (!driverAction || !driver[DRIVER_METHOD[driverAction]])
    throw new Error(
      `A computer from ${provider} cannot ${action}. It can: ${['delete', ...declaredActions(driver)].join(', ')}.`,
    )
  const machine = ref(row)

  switch (action) {
    case 'start':
      await resumeCloudMachine(deps.lifecycle, row, deps.now())

      return done
    case 'stop':
      await driver.pause?.(machine)

      return done
    case 'snapshot':
      return { ...done, ...(await driver.snapshot?.(machine, input.name)) }
    case 'list_snapshots':
      return { ...done, snapshots: (await driver.listSnapshots?.(machine)) ?? [] }
    case 'delete_snapshot':
      await driver.deleteSnapshot?.(machine, need(input.snapshotId, 'snapshotId', action))

      return done
    case 'restore': {
      const snapshotId = need(input.snapshotId, 'snapshotId', action)

      if (row.deviceId) await deps.lifecycle.protect(row.userId, row.deviceId)
      await driver.restore?.(machine, snapshotId)

      return done
    }
    case 'resize':
      await driver.resize?.(machine, need(input.size, 'size', action))

      return done
    case 'extend': {
      const until = new Date(deps.now().getTime() + need(input.hours, 'hours', action) * 3_600_000)

      await driver.extend?.(machine, until)
      if (row.ephemeral) await deps.lifecycle.machines.setExpiresAt(row._id, until)

      return { ...done, expiresAt: until.toISOString() }
    }
    case 'expose_port':
      return { ...done, ...(await driver.exposePort?.(machine, need(input.port, 'port', action))) }
    case 'fork':
      throw new Error(`A computer from ${provider} cannot be copied from a conversation yet.`)
  }
}

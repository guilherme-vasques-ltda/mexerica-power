// update_box on a machine of a provider with a driver: the machine must be this team's and the
// caller's to act on, and the driver must declare the action.
import { AppError } from '@/lib/errors'

import { DRIVER_METHOD, declaredActions, driverActionOf, isDestructiveBoxAction } from './actions'
import { endCloudMachine, ref, resumeCloudMachine } from './lifecycle'

import type { BoxConfirm, BoxToolCtx, BoxToolDeps, UpdateBoxInput } from './tool-types'
import type { BoxDriver, CloudMachineRef } from './types'

export function requireBoxDriver(deps: BoxToolDeps, provider: string): BoxDriver {
  const driver = deps.lifecycle.drivers.boxDriver(provider)

  if (!driver || driver.serverOnly)
    throw new Error(`This server has no computers from ${provider}.`)

  return driver
}

function need<T>(value: T | undefined, field: string, action: string): T {
  if (value === undefined) throw new Error(`Pass ${field} for ${action}.`)

  return value
}

/** A snapshot of this machine, checked where the driver can list them, before anything changes. */
async function ownSnapshot(driver: BoxDriver, machine: CloudMachineRef, snapshotId: string) {
  const own = await driver.listSnapshots?.(machine)

  if (own && !own.some((snapshot) => snapshot.snapshotId === snapshotId))
    throw new AppError(404, 'not_found', 'This computer has no such snapshot. See list_snapshots.')

  return snapshotId
}

export async function updateDriverBox(
  ctx: BoxToolCtx,
  input: UpdateBoxInput & { provider: string },
  deps: BoxToolDeps,
  confirm: BoxConfirm,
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
  const ask = (more: Omit<Parameters<BoxConfirm>[0], 'deviceId' | 'box'> = {}) =>
    confirm({ deviceId, box: device.label, ...more })

  if (action === 'delete') {
    await ask()

    return await endCloudMachine(deps.lifecycle, row).then(() => done)
  }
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
    case 'delete_snapshot': {
      const snapshotId = await ownSnapshot(
        driver,
        machine,
        need(input.snapshotId, 'snapshotId', action),
      )

      await ask({ snapshot: snapshotId })
      await driver.deleteSnapshot?.(machine, snapshotId)

      return done
    }
    case 'restore': {
      const snapshotId = await ownSnapshot(
        driver,
        machine,
        need(input.snapshotId, 'snapshotId', action),
      )

      await ask({ snapshot: snapshotId })
      // The approval can wait while this device changes hands or gets replaced.
      const owner = await deps.access(ctx, deviceId, 'owner')
      const current = await deps.lifecycle.machines.findByDevice(owner.userId, deviceId)

      if (
        !current ||
        current.endingAt ||
        current._id !== row._id ||
        current.teamId !== ctx.teamId ||
        current.userId !== row.userId ||
        current.provider !== provider ||
        current.machineId !== machine.machineId ||
        current.accountId !== machine.accountId ||
        current.deviceId !== deviceId
      )
        throw new AppError(409, 'box_state', 'The computer changed. Check it before restoring.')
      await ownSnapshot(driver, machine, snapshotId)
      await deps.lifecycle.protect(current.userId, deviceId)
      await driver.restore?.(machine, snapshotId)

      return done
    }
    case 'resize': {
      const size = need(input.size, 'size', action)

      await ask({ detail: size, spend: { accountId: row.accountId, size } })
      await driver.resize?.(machine, size)
      await deps.lifecycle.machines.setSize(row._id, size)

      return done
    }
    case 'extend': {
      const hours = need(input.hours, 'hours', action)
      const until = new Date(deps.now().getTime() + hours * 3_600_000)

      await ask({
        detail: `${String(hours)} h`,
        spend: { accountId: row.accountId, size: row.size, hours },
      })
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

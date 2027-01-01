// update_box's new actions on a Box on instabox. The Box is found the origin's way, on an account
// this conversation may use; restoring or deleting a snapshot needs its owner, like deleting it.
import { unavailable } from '@/lib/agent/devices/box-instabox-client'
import { AppError } from '@/lib/errors'

import { isDestructiveBoxAction } from './actions'
import {
  deleteMachineSnapshot,
  listMachineSnapshots,
  machineVcpus,
  resizeMachine,
  requireOwnSnapshot,
  restoreMachine,
  shutDownMachine,
  snapshotMachine,
} from './instabox-actions'

import type { BoxConfirm, BoxToolDeps, UpdateBoxInput } from './tool-types'
import type { AgentDevice } from '@/lib/agent/devices/store'

const CAN = 'stop, start, delete, snapshot, list_snapshots, delete_snapshot, restore, resize'

function required<T>(value: T | undefined, field: string, action: string): T {
  if (value === undefined) throw new Error(`Pass ${field} for ${action}.`)

  return value
}

export async function updateInstaboxBox(
  input: UpdateBoxInput,
  originBox: (level: 'manage' | 'owner') => Promise<AgentDevice>,
  deps: Pick<BoxToolDeps, 'instaboxConnection' | 'instaboxSize' | 'lifecycle'>,
  confirm: BoxConfirm,
) {
  const { action, deviceId } = input

  if (action === 'extend' || action === 'fork' || action === 'expose_port')
    throw new Error(`A Box on instabox cannot ${action} here. It can: ${CAN}.`)
  const snapshotId =
    action === 'restore' || action === 'delete_snapshot'
      ? required(input.snapshotId, 'snapshotId', action)
      : ''
  const vcpus = action === 'resize' ? required(input.vcpus, 'vcpus', action) : 0
  const device = await originBox(isDestructiveBoxAction(action) ? 'owner' : 'manage')
  const box = device.box
  const sandboxId = box?.sandboxId

  if (!box || !sandboxId)
    throw new AppError(409, 'box_state', 'The computer is still being created')
  const done = { deviceId, action, done: true }
  const ask = (more: Omit<Parameters<BoxConfirm>[0], 'deviceId' | 'box'> = {}) =>
    confirm({ deviceId, box: device.label, ...more })

  try {
    const conn = await deps.instaboxConnection(box)

    switch (action) {
      case 'snapshot': {
        const name = input.name ?? `box-${Date.now().toString(36)}`

        return { ...done, snapshot: await snapshotMachine(conn, sandboxId, name) }
      }
      case 'list_snapshots':
        return { ...done, snapshots: await listMachineSnapshots(conn, sandboxId) }
      case 'delete_snapshot':
        await requireOwnSnapshot(conn, sandboxId, snapshotId)
        await ask({ snapshot: snapshotId })
        await deleteMachineSnapshot(conn, sandboxId, snapshotId)

        return done
      case 'restore': {
        await requireOwnSnapshot(conn, sandboxId, snapshotId)
        await ask({ snapshot: snapshotId })
        const current = await originBox('owner')
        const target = current.box

        if (
          !target ||
          current.userId !== device.userId ||
          current.deviceId !== deviceId ||
          target.provider !== box.provider ||
          target.sandboxId !== sandboxId ||
          target.teamId !== box.teamId ||
          target.accountId !== box.accountId
        )
          throw new AppError(409, 'box_state', 'The computer changed. Check it before restoring.')
        const fresh = await deps.instaboxConnection(target)

        await requireOwnSnapshot(fresh, sandboxId, snapshotId)
        await deps.lifecycle.protect(current.userId, deviceId)
        await restoreMachine(fresh, sandboxId, snapshotId)

        return done
      }
      case 'resize': {
        const size = await deps.instaboxSize(vcpus, box)

        const vcpusMore = Math.max(0, size.vcpus - ((await machineVcpus(conn, sandboxId)) ?? 0))

        await ask({
          detail: `${String(size.vcpus)} vCPU`,
          spend: { vcpus: vcpusMore, ...(box.accountId ? { accountId: box.accountId } : {}) },
        })
        await shutDownMachine(conn, sandboxId)
        await resizeMachine(conn, sandboxId, size)

        return { ...done, vcpus }
      }
      case 'stop':
      case 'start':
      case 'delete':
        throw new AppError(409, 'box_action_unsupported', `update_box ${action} runs elsewhere.`)
    }
  } catch (error) {
    throw unavailable(`Could not ${action.replace('_', ' ')} on the computer`, error)
  }
}

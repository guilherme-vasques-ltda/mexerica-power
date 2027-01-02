// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { deviceOwner } from '@/lib/agent/devices/box-access'
import { boxUpdatingSince } from '@/lib/agent/devices/box-updating'
import { teamUse } from '@/lib/agent/devices/device-grants'
import { idleView } from '@/mexerica/box-idle/policy'
import { stockDenial } from '@/mexerica/cloud-binding/gate'
import { isBase } from '@/mexerica/cloud-work/base-work'

import type { AgentDeviceRouteDependencies } from './routes-devices'
import type { DeviceAccessLevel } from '@/lib/agent/devices/box-access'
import type { AgentDevice } from '@/lib/agent/devices/store'

/** A device as a client sees it, never its credential hash; null once its Box's machine is gone. */
export async function deviceView(
  deps: AgentDeviceRouteDependencies,
  device: AgentDevice,
  /** What the viewer may do with it; a manager also sees who may use it. */
  level: DeviceAccessLevel,
  /** Right after a pause the frozen tunnel still looks alive; the caller knows better. */
  online?: boolean,
) {
  online ??= await deps.isOnline(device.userId, device.deviceId)
  // Mexerica (MEP-1145): a phone offers "Stop bots" only when the computer says whether it is paused.
  const computerPaused =
    level !== 'use' && online
      ? await deps.computerPaused?.(device.userId, device.deviceId)
      : undefined
  const updating = boxUpdatingSince(device)
  const state = device.box && deps.box ? await deps.box.state(device, online) : undefined
  const pausedBy = state === 'paused' ? await deps.box?.pausedBy(device) : undefined

  if (state === 'gone') {
    await deps.deleteDevice(device.userId, device.deviceId)

    return null
  }

  return {
    deviceId: device.deviceId,
    label: device.label,
    platform: device.platform,
    // Mexerica: one in the cloud is a Task's own, or its person's base.
    ...(device.cloudWork ? { cloud: isBase(device.cloudWork) ? 'base' : 'task' } : {}),
    ...(device.model ? { model: device.model } : {}),
    allowLocalExec: device.allowLocalExec,
    online,
    access: level,
    ownerUserId: deviceOwner(device),
    // Standing agent access (MEP-393): only who manages the computer sees the switches.
    ...(level !== 'use'
      ? {
          computerAccess: {
            screen: device.computerAccess?.screen === true,
            apps: device.computerAccess?.apps === true,
            terminal: device.computerAccess?.terminal === true,
          },
        }
      : {}),
    ...(typeof computerPaused === 'boolean' ? { computerPaused } : {}),
    createdAt: device.createdAt.toISOString(),
    // The IP is personal data: only for those who manage the machine.
    ...(level !== 'use' && device.lastSeenAt
      ? { lastSeenAt: device.lastSeenAt.toISOString(), lastSeen: device.lastSeen ?? null }
      : {}),
    ...(device.box && state
      ? {
          box: {
            provider: device.box.provider,
            ...(level !== 'use'
              ? { access: teamUse(device, device.box.teamId), idle: idleView(device.box) }
              : {}),
            ...(device.box.sandboxId ? { sandboxId: device.box.sandboxId } : {}),
            ...(device.box.accountId ? { instaboxAccountId: device.box.accountId } : {}),
            state,
            ...((await stockDenial(device)) === 'suspended' ? { suspended: true } : {}),
            ...(pausedBy ? { pausedBy } : {}),
            // Its host restarting for an update: offline on purpose, and back on its own.
            ...(updating ? { updateStartedAt: updating.toISOString() } : {}),
          },
        }
      : {}),
  }
}

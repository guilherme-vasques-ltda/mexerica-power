import { deviceAccessDeps } from '@/lib/agent/devices/box-access'
import { dispatchNestedExec } from '@/lib/agent/devices/dispatch'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { requireCommandManager } from '@/lib/agent/devices/manage-access'

import { stockBinding } from '../sandbox/stock'
import { nestedAllowed } from './command'

import type { LocalExecDispatchOutcome } from '@/lib/agent/devices/dispatch'

type Computer = { userId: string; teamId: string; deviceId: string }
type Request = Computer & { command: string; timeoutMs: number; expectedStockBinding: string }

const receipt = 'mexerica-sandbox-v1'
const live = {
  member: deviceAccessDeps.role,
  manage: requireCommandManager,
  binding: stockBinding,
  online: async (owner: string, id: string) =>
    (await runtimePresenceStore().get(owner, id))?.status?.localExec === true,
  dispatch: dispatchNestedExec,
}

/** No wake: only an already connected, opted-in installation can offer a container. */
export async function nestedBinding(
  { userId, teamId, deviceId }: Computer,
  deps = live,
): Promise<string | null> {
  try {
    if (!(await deps.member(userId, teamId))) return null
    const device = await deps.manage(userId, teamId, deviceId, 'exec')

    if (!nestedAllowed(device)) return null
    const binding = await deps.binding(device, teamId)

    if (!(await deps.online(device.userId, deviceId))) return null
    const probe = await deps.dispatch(
      userId,
      deviceId,
      { action: 'probe' },
      {
        teamId,
        expectedStockBinding: binding,
      },
    )

    return probe.status === 'ok' && probe.result.exitCode === 0 && probe.result.stdout === receipt
      ? binding
      : null
  } catch {
    return null
  }
}

export async function nestedAvailable(computer: Computer): Promise<boolean> {
  return (await nestedBinding(computer)) !== null
}

/** The client receives data, never executable host shell text. A missing broker cannot
 * fall back to local execution. dispatchNestedExec rechecks the approved installation. */
export async function runNested(
  { userId, teamId, deviceId, command, timeoutMs, expectedStockBinding }: Request,
  dispatch = dispatchNestedExec,
): Promise<LocalExecDispatchOutcome> {
  const outcome = await dispatch(
    userId,
    deviceId,
    { action: 'run', script: command, timeoutMs },
    {
      teamId,
      expectedStockBinding,
    },
  )

  if (outcome.status !== 'ok') return outcome
  const { stderr } = outcome.result

  if (stderr === receipt + ' timeout') return { status: 'timeout' }
  const prefix = receipt + ' result\n'

  if (!stderr.startsWith(prefix)) return { status: 'unsupported' }

  return { status: 'ok', result: { ...outcome.result, stderr: stderr.slice(prefix.length) } }
}

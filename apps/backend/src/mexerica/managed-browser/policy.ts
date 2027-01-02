// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  hasLocalRuntimePrefix,
  parseLocalRuntimeId,
} from '@/lib/agent/devices/local-runtime/address'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'

import type { TunnelPurpose } from '@/lib/agent/devices/local-runtime/tunnel-purpose'
import type { AgentDevice } from '@/lib/agent/devices/store'

/** Marked as it is made. A cloud computer without the mark is an earlier one: its people keep its controls. */
export function agentOnlyComputer(device: Pick<AgentDevice, 'box' | 'cloudWork'>): boolean {
  return Boolean(device.cloudWork?.agentOnly || device.box?.agentOnly)
}

export async function managedBrowserBinding(
  runtimeId: string | undefined,
  teamId: string,
  load = getAgentDevice,
) {
  if (!runtimeId || !hasLocalRuntimePrefix(runtimeId)) return { mode: 'local' as const }
  const ref = parseLocalRuntimeId(runtimeId)
  const device = ref && (await load(ref.userId, ref.deviceId))

  if (ref && device && agentOnlyComputer(device)) {
    return (device.cloudWork?.teamId ?? device.box?.teamId) === teamId
      ? { mode: 'managed' as const, ref }
      : { mode: 'unknown' as const }
  }

  return { mode: device ? ('local' as const) : ('unknown' as const) }
}

export function managedControlError() {
  return new AppError(403, 'managed_computer_agent_only', 'Only the Agent can use this computer.')
}

const internal = new Set<TunnelPurpose>([
  'transport',
  'control',
  'instances',
  'attachments',
  'storage',
  'botData',
])

/** Enforced at the service tunnel holder, even when an older host still offers these streams. */
export function permitsManagedBrowserStream(
  device: Pick<AgentDevice, 'box' | 'cloudWork'>,
  teamId: string,
  purpose: TunnelPurpose,
  internalExec?: true,
): boolean {
  if (!agentOnlyComputer(device)) return purpose !== 'managedBrowser'

  return (
    (device.cloudWork?.teamId ?? device.box?.teamId) === teamId &&
    (purpose === 'managedBrowser' ||
      internal.has(purpose) ||
      (purpose === 'exec' && internalExec === true))
  )
}

export async function rejectManagedControl(runtimeId: string | undefined) {
  const ref = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined

  if (!ref) return
  const device = await getAgentDevice(ref.userId, ref.deviceId)

  if (!device || agentOnlyComputer(device)) throw managedControlError()
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useSyncExternalStore } from 'react'

import { useRuntimeQuotasQuery } from '../../../lib/query/runtime'
import { computerNotice } from './computerNotice'
import { freeCredit } from './creditNotice'
import { creditSnoozeRevision, subscribeCreditSnooze } from './creditSnooze'
import { diskSnoozeRevision, subscribeDiskSnooze } from './diskSnooze'
import { pausedBoxLabel } from './runtimeControlSignOut'

import type { ComputerNotice as DeviceNotice } from './computerNotice'
import type { RuntimeControl } from './RuntimeSelector'
import type { AgentDevice } from '../../../api'

/** A paused Box, which the send resumes, and what the device list says about the computer. */
export type ComputerNotice = DeviceNotice | { kind: 'paused'; label: string }

/**
 * The selected agent's computer and what the composer says about it while it still takes the
 * message: a paused Box, which the send resumes; then whatever `computerNotice` reads from the
 * device and, on a Box's free model, from its free credit.
 */
export function useComputerNotice(
  { teamId, value, options, model }: Pick<RuntimeControl, 'teamId' | 'value' | 'options' | 'model'>,
  device: AgentDevice | undefined,
  diskCovered: boolean,
): ComputerNotice | null {
  const selected = options?.find((instance) => instance.id === value?.id)
  const local = selected?.local
  // A paused Box is offline: asking its host to sample metrics would only time out.
  const paused = pausedBoxLabel(local)

  // Dismissing a warning quiets it in every open chat at once, not only the one dismissed.
  useSyncExternalStore(subscribeDiskSnooze, diskSnoozeRevision, diskSnoozeRevision)
  useSyncExternalStore(subscribeCreditSnooze, creditSnoozeRevision, creditSnoozeRevision)
  // The chat's own model decides, not the agent's default, so this reads usage ungated.
  const { data: quotas } = useRuntimeQuotasQuery(teamId)
  const credit = freeCredit(selected, value?.id ? quotas?.get(value.id) : undefined, model)

  // The runtime list already carries the Box's state, so this is said without the device read.
  return paused !== null
    ? { kind: 'paused', label: paused }
    : computerNotice(device, credit, diskCovered)
}

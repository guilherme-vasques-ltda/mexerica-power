import { AppError } from '@/lib/errors'
import { isPausing } from '@/mexerica/box-idle/pausing'

import type {
  LocalAgentStatus,
  LocalRuntimeStatus,
} from '@/lib/agent/devices/local-runtime/protocol'
import type { AgentDeviceBox } from '@/lib/agent/devices/store'

/** A missing report cannot tell us whether a particular tool is available. */
export function localAgentReachability(
  status: LocalRuntimeStatus | undefined,
  agent: LocalAgentStatus | undefined,
  box?: AgentDeviceBox,
) {
  if (agent) return { online: true }
  if (!status || status.computerPaused || isPausing(box)) return { online: false }

  return { online: false, agentUnavailable: true }
}

export const missingToolMessage = 'The computer is connected, but the tool is unavailable.'

export function isMissingTool(error: unknown): boolean {
  return (
    error instanceof AppError &&
    error.code === 'runtime_offline' &&
    (error.details as { cause?: unknown } | undefined)?.cause === 'agent_unreported'
  )
}

/** Queue admission needs the authorized placement even when the tool is missing. */
export function localOfflineError(
  placement: { runtimeId: string; deviceId: string; runtimeLabel: string },
  missingTool = false,
) {
  return new AppError(
    409,
    'runtime_offline',
    missingTool
      ? missingToolMessage
      : 'The computer running this agent is offline. Open Nuphos on it with the local agent turned on.',
    { ...placement, cause: missingTool ? 'agent_unreported' : 'no_presence' },
  )
}

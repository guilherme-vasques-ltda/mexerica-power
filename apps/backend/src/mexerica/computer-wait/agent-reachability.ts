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

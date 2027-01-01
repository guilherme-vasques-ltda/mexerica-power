import { useAgentRuntimeStates } from '../../../lib/agentRuntimeStates'
import { useSessionTerminalProcesses } from '../../../lib/sessionTerminalProcesses'
import { shellsFromRuntimeState } from '../panel/shells'

import { backgroundLabel } from './backgroundLabel'

/** The runtime's background tasks and busy dock terminals of a chat. */
export function useSummaryBackground(sessionId?: string) {
  const runtimeStates = useAgentRuntimeStates()
  const taskCount = sessionId ? shellsFromRuntimeState(runtimeStates.get(sessionId)).length : 0
  const terminalCount = useSessionTerminalProcesses(sessionId ?? '').length

  return { count: taskCount + terminalCount, label: backgroundLabel(taskCount, terminalCount) }
}

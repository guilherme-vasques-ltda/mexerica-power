import { useEffect } from 'react'

import { readAgentCommands, rememberAgentCommands } from '../../components/agent/panel/slashUsage'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'

import type { AgentCommand } from '../../lib/runtimeExecution'

/** Keeps the commands a Bot's AI lists while its chat is open, for its composer and its editor. */
export function useRememberBotCommands(
  runtimeId: string | undefined,
  commands: AgentCommand[] | undefined,
) {
  useEffect(() => {
    if (runtimeId && commands) rememberAgentCommands(runtimeId, commands)
  }, [runtimeId, commands])
}

/** What the Bot's AI lists now, or else the last ones it listed on this computer. */
export function useBotCommands(bot: string, runtimeId: string | undefined): AgentCommand[] {
  return useAgentRuntimeStates().get(bot)?.commands ?? readAgentCommands(runtimeId)
}

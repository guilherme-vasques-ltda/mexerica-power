import { useEffect } from 'react'

import { readAgentCommands, rememberAgentCommands } from '../../components/agent/panel/slashUsage'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import { withPackageCommands } from '../bot-packages/contract'
import { usePackageCommands } from '../bot-packages/use-bot-packages'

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

/**
 * What `/` offers in the Bot's chat: its package's commands, then what its AI lists now, or else the
 * last ones that AI listed on this computer.
 */
export function useBotCommands(teamId: string, bot: string, runtimeId: string | undefined) {
  const listed = useAgentRuntimeStates().get(bot)?.commands

  return withPackageCommands(
    listed ?? readAgentCommands(runtimeId),
    usePackageCommands(teamId, bot),
  )
}

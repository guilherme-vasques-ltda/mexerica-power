import { useState } from 'react'

import {
  chooseAgent,
  newChatChoiceKey,
  readNewChatChoice,
  saveNewChatChoice,
} from '../../components/agent/panel/newChatChoice'
import { newAgentAction } from '../../views/settings/agentPresentation'
import { BoxAgentSetup } from '../../views/settings/BoxAgentSetup'
import { RuntimeLoginDialog } from '../../views/settings/RuntimeLoginDialog'

import type { AgentDevice, LocalAgentProvider } from '../../api/device-types'
import type { RuntimeInstance } from '../../types/runtime'

type Opening = { device: AgentDevice; agents: RuntimeInstance[] } & (
  { provider: LocalAgentProvider } | { signIn: RuntimeInstance }
)

/**
 * Adding an AI to a computer, or signing in one it already has. The dialog keeps the computer it
 * opened on, so it stays to its last step when the list around it changes. The next new Agent
 * starts on the AI that was connected.
 */
export function useAgentSetup(teamId: string, onDone: (runtimeId: string | null) => void) {
  const [opening, setOpening] = useState<Opening | null>(null)
  const close = (runtimeId: string | null) => {
    setOpening(null)
    if (runtimeId) {
      const key = newChatChoiceKey(teamId, 'bot')

      saveNewChatChoice(key, chooseAgent(readNewChatChoice(key), runtimeId))
    }
    onDone(runtimeId)
  }
  const add = (device: AgentDevice, agents: RuntimeInstance[], provider: LocalAgentProvider) => {
    const action = newAgentAction(agents, provider)
    const signIn = 'signIn' in action && agents.find((agent) => agent.id === action.signIn)

    setOpening({ device, agents, ...(signIn ? { signIn } : { provider }) })
  }

  return {
    add,
    dialog:
      opening &&
      ('signIn' in opening ? (
        <RuntimeLoginDialog
          teamId={teamId}
          instance={opening.signIn}
          onClose={(connected) => close(connected ? opening.signIn.id : null)}
        />
      ) : (
        <BoxAgentSetup
          teamId={teamId}
          device={opening.device}
          provider={opening.provider}
          agents={opening.agents}
          onDone={close}
        />
      )),
  }
}

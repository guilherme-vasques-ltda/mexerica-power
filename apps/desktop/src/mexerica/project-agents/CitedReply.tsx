// A cited Agent's reply in the project's conversation, signed with its face and name (MEP-2961).
import { MessageResponse } from '../../components/agent/MessageResponse'
import { SpeakerFace } from '../chat/speaker'

import { useProjectCast } from './cast'

import type { AgentMessageMetadata } from '../../api/agent-types'
import type { AgentProvider } from '../../types/runtime'

export function CitedReply({ metadata, text }: { metadata: AgentMessageMetadata; text: string }) {
  const cast = useProjectCast()
  const { id, displayName, agentRuntime } = metadata.sender
  const agent = cast?.agents.find((one) => one.sessionId === id)

  return (
    <div data-cited-reply="" className="flex w-full items-start gap-3">
      <div className="w-7 shrink-0">
        <SpeakerFace
          speaker={{
            id,
            name: displayName,
            avatar: agent?.avatar,
            avatarBackground: agent?.avatarBackground,
            provider: agentRuntime as AgentProvider | undefined,
          }}
          size={28}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-[14px] font-semibold text-primary">{displayName}</span>
        <MessageResponse>{text}</MessageResponse>
      </div>
    </div>
  )
}

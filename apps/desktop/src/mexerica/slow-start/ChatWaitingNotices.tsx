// The one place under a Bot chat's waiting line: the slow-start notice, or else the tip.
// A channel post cannot be taken back, so there is no stop here, only the choice to wait.
import { parseMessageMetadata } from '../../components/agent/panel/messageMetadata'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import { runtimeTypingIn } from '../../lib/runtimeExecution'
import { useWaitedFor } from '../waiting/waitClock'
import { chatTipContext } from '../waiting-tip/context'
import { WaitingTipLine } from '../waiting-tip/WaitingTipLine'

import { noteSigns, silentChat } from './chat'
import { keepWaiting, useKeptWaiting } from './exits'
import { SLOW_START_MS } from './rule'
import { SlowStartNotice } from './SlowStartNotice'

import type { AgentPersistedMessage, ChannelAgent } from '../../api'

export function ChatWaitingNotices({
  channelId,
  agents,
  messages,
  waiting,
  canReply,
}: {
  channelId: string
  agents: ChannelAgent[]
  messages: readonly AgentPersistedMessage[]
  /** The waiting line is up and nothing on it asks for the person. */
  waiting: boolean
  canReply: boolean
}) {
  const states = useAgentRuntimeStates()
  const tip = chatTipContext(channelId, messages, canReply)
  const asked = messages.findLast(
    (message) => parseMessageMetadata(message.metadata)?.sender.type === 'user',
  )
  const sentAt = parseMessageMetadata(asked?.metadata)?.sentAt ?? asked?.createdAt
  const since = Date.parse(sentAt ?? '') || undefined
  const due = useWaitedFor(tip.turnKey, waiting, SLOW_START_MS, since)
  const kept = useKeptWaiting(tip.turnKey)
  const answering = agents.flatMap((agent) => {
    const state = states.get(agent.sessionId)

    return state && runtimeTypingIn(state, channelId) ? [[agent.sessionId, state] as const] : []
  })

  // The states on screen, for a sign that was there before this module loaded.
  noteSigns(states)
  // It keeps the tip's place even once closed: one thing under the line per wait.
  const silent =
    due && waiting && silentChat(asked !== undefined && asked === messages.at(-1), answering)

  return (
    <div className="-mt-3 ps-[43px]">
      <SlowStartNotice
        open={silent && !kept}
        onKeepWaiting={canReply ? () => keepWaiting(tip.turnKey) : undefined}
      />
      <WaitingTipLine {...tip} {...{ waiting, since }} replaced={silent} />
    </div>
  )
}

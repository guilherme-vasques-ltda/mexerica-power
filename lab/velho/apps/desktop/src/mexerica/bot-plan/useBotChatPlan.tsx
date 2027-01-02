import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { api } from '../../api.ts'
import { parseMessageMetadata } from '../../components/agent/panel/messageMetadata.ts'
import { queryKeys } from '../../lib/query/keys.ts'

import { readBotChatPlan } from './chatPlan.ts'
import { PlannedLine } from './PlannedLine.tsx'
import { PlanStrip } from './PlanStrip.tsx'

import type { BotChatPlan } from './chatPlan.ts'
import type { AgentPersistedMessage } from '../../api'
import type { TimelineRow } from '../../components/channels/ChannelMessages.tsx'
import type { ReactNode } from 'react'

type EndedPlan = Extract<BotChatPlan, { state: 'ended' }>

const POLL_MS = 3_000
const NO_ROWS: TimelineRow[] = []

const postedAt = (message: AgentPersistedMessage) =>
  Date.parse(parseMessageMetadata(message.metadata)?.sentAt ?? message.createdAt ?? '') || 0

/**
 * The Bot's checklist in its owner's private 1:1 chat: the strip above the composer while a
 * turn runs, and under the Bot's own reply once it ended. The server decides whether the turn
 * is this chat's and which reply is its, so a group, an outside chat, a Task or a reply nobody
 * can vouch for never gets a plan here. What was read for one turn, one chat or before a
 * refused read is dropped at once: it is never shown for another.
 */
export function useBotChatPlan(
  {
    teamId,
    channelId,
    enabled,
    turnActive,
  }: {
    teamId: string
    channelId: string
    enabled: boolean
    turnActive: boolean
  },
  messages: readonly AgentPersistedMessage[],
): { strip: ReactNode; rows: TimelineRow[]; ended: EndedPlan | null } {
  // A turn starting or ending is another key: what was read before it is never read again.
  const { data, isError } = useQuery({
    queryKey: [...queryKeys.botChatPlan(teamId, channelId), turnActive ? 'running' : 'resting'],
    queryFn: async () => readBotChatPlan(await api.agentGetBotChatPlan(channelId, teamId)),
    enabled,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: (query) => (turnActive && query.state.status !== 'error' ? POLL_MS : false),
  })
  const plan = enabled && !isError ? data : null
  const ended = !turnActive && plan?.state === 'ended' ? plan : null
  const anchor = ended && messages.find((message) => message.id === ended.after)
  const rows = useMemo(
    () =>
      ended && anchor
        ? [
            {
              at: postedAt(anchor) + 1,
              key: `bot-plan-${ended.after}`,
              node: (
                <div className="ps-[43px]">
                  <PlannedLine items={ended.items} partial={ended.partial} />
                </div>
              ),
            },
          ]
        : NO_ROWS,
    [ended, anchor],
  )

  return {
    ended,
    strip:
      turnActive && plan?.state === 'live' ? (
        <PlanStrip items={plan.items} partial={plan.partial} />
      ) : null,
    rows,
  }
}

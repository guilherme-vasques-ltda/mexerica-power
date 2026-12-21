import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'

import { api } from '../../api.ts'
import { parseMessageMetadata } from '../../components/agent/panel/messageMetadata.ts'
import { queryKeys } from '../../lib/query/keys.ts'

import { readBotChatPlan } from './chatPlan.ts'
import { PlannedLine } from './PlannedLine.tsx'
import { PlanStrip } from './PlanStrip.tsx'

import type { AgentPersistedMessage } from '../../api'
import type { TimelineRow } from '../../components/channels/ChannelMessages.tsx'
import type { ReactNode } from 'react'

const POLL_MS = 3_000
const NO_ROWS: TimelineRow[] = []

const postedAt = (message: AgentPersistedMessage) =>
  Date.parse(parseMessageMetadata(message.metadata)?.sentAt ?? message.createdAt ?? '') || 0

/**
 * The Bot's checklist in its owner's private 1:1 chat: the strip above the composer while a
 * turn runs, and under the Bot's post once it ended. The server decides whether the turn is
 * this chat's, so a group, an outside chat or a Task never gets here a plan of its own.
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
): { strip: ReactNode; rows: TimelineRow[] } {
  const { data, refetch } = useQuery({
    queryKey: queryKeys.botChatPlan(teamId, channelId),
    queryFn: async () => readBotChatPlan(await api.agentGetBotChatPlan(channelId, teamId)),
    enabled,
    retry: false,
    staleTime: 0,
    refetchInterval: (query) => (turnActive && query.state.status !== 'error' ? POLL_MS : false),
  })

  useEffect(() => {
    if (enabled) void refetch()
  }, [enabled, turnActive, refetch])
  const plan = enabled ? data : null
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
                  <PlannedLine items={ended.items} />
                </div>
              ),
            },
          ]
        : NO_ROWS,
    [ended, anchor],
  )

  return {
    strip: turnActive && plan?.state === 'live' ? <PlanStrip items={plan.items} /> : null,
    rows,
  }
}

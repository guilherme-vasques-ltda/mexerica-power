import { config } from '@/config'
import { isBotChat } from '@/lib/agent/db/archive'

import { groupBotPause } from './state'

import type { AgentConversation } from '@/lib/agent/db/shared'

type Group = Parameters<typeof isBotChat>[0] &
  Pick<AgentConversation, 'external' | 'externalBotDirectLink' | 'archivedAt' | 'groupBotPauses'>

export function canPauseGroupBotIn(room: Group) {
  return (
    room.kind === 'channel' && !room.external && !room.externalBotDirectLink && !isBotChat(room)
  )
}

export function groupBotPauseView(room: Group, botId: string) {
  if (!canPauseGroupBotIn(room)) return {}
  const paused = Boolean(groupBotPause(room, botId)?.paused)

  return paused || (config.mexericaGroupBotPauseEnabled && !room.archivedAt)
    ? { groupPause: { paused, canPause: config.mexericaGroupBotPauseEnabled && !room.archivedAt } }
    : {}
}
